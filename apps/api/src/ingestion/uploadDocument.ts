import { chunkDocument } from "./chunker.js";
import {
    extractText,
    getSupportedExtension,
    EmptyDocumentError,
    SUPPORTED_EXTENSIONS,
    UnsupportedFileError,
} from "./extractText.js";
import { buildVersionCandidate, UploadValidationError } from "./uploadMetadata.js";
import type { UploadFields } from "./uploadMetadata.js";
import { validateNewVersion } from "./versionValidator.js";
import type { DocumentChunk } from "./types.js";
import {
    deleteDocumentVersion,
    findVersionByFileHash,
    getDocumentInfo,
    getVersionChunkIds,
    getVersionIntervals,
    saveDocumentVersion,
    VersionNotOpenError,
} from "../repositories/documentRepository.js";
import type { StoredVersionInterval } from "../repositories/documentRepository.js";
import {
    deleteChunkVectors,
    saveChunkVectors,
    updateChunkValidUntil,
} from "../repositories/vectorRepository.js";
import { removeStoredFile, sha256, storeFile } from "../storage/fileStore.js";

/** Uploaded documents use larger chunks than the 40-word sample default. */
const UPLOAD_CHUNK_WORDS = 200;
const UPLOAD_CHUNK_OVERLAP = 30;

export const MISSING_MIGRATION_MESSAGE =
    "The database is missing the upload columns. Apply migrations/003_uploaded_files.sql and migrations/004_ended_version.sql.";

export function isMissingColumnError(error: unknown): boolean {
    return typeof error === "object" && error !== null && "code" in error && error.code === "42703";
}

/** An error with an HTTP status and a message that is safe to show to the user. */
export class UploadError extends Error {
    constructor(public readonly status: number, message: string) {
        super(message);
    }
}

export interface UploadedFile {
    originalname: string;
    mimetype: string;
    size: number;
    buffer: Buffer;
}

export interface UploadResult {
    documentId: string;
    versionId: string;
    title: string;
    source: string;
    validFrom: string;
    validUntil: string | null;
    chunks: number;
    characters: number;
    originalFilename: string;
    /** The previously open-ended version that this upload ended, if any. */
    endedVersion?: { versionId: string; validUntil: string };
}

function postgresErrorCode(error: unknown): string | undefined {
    if (typeof error === "object" && error !== null && "code" in error && typeof error.code === "string") {
        return error.code;
    }
    return undefined;
}

function toUploadError(error: unknown): UploadError | undefined {
    if (error instanceof UploadError) return error;
    if (error instanceof UploadValidationError) return new UploadError(400, error.message);
    if (error instanceof UnsupportedFileError) return new UploadError(415, error.message);
    if (error instanceof EmptyDocumentError) return new UploadError(422, error.message);
    if (error instanceof VersionNotOpenError) return new UploadError(409, error.message);
    if (error instanceof Error && /overlapping versions/.test(error.message)) {
        return new UploadError(409, error.message.replace(/\s+/g, " "));
    }
    switch (postgresErrorCode(error)) {
        case "23P01": // exclusion constraint: overlapping validity periods
            return new UploadError(409, "This version's validity period overlaps an existing version of the document.");
        case "23505": // unique violation
            return new UploadError(409, "A version with this document ID and version ID already exists.");
        case "42703": // undefined column
            return new UploadError(500, MISSING_MIGRATION_MESSAGE);
    }
    return undefined;
}

async function rollBackUpload(
    documentId: string,
    versionId: string,
    chunks: DocumentChunk[],
    storagePath: string,
): Promise<void> {
    const steps: Array<[string, () => Promise<unknown>]> = [
        ["delete vectors", () => deleteChunkVectors(chunks.map((chunk) => chunk.chunkId))],
        // Also reopens the version this upload ended, if any.
        ["delete version", () => deleteDocumentVersion(documentId, versionId)],
        ["remove file", () => removeStoredFile(storagePath)],
    ];
    for (const [name, step] of steps) {
        try {
            await step();
        } catch (error: unknown) {
            console.error(`Upload rollback step "${name}" failed:`, error);
        }
    }
}

/**
 * Stores an uploaded file and ingests it as a new document version:
 * extract text -> validate metadata and validity period -> chunk ->
 * save the file -> PostgreSQL -> embeddings in Qdrant.
 * Later steps undo earlier ones on failure, because PostgreSQL and Qdrant
 * writes do not share a transaction.
 */
export async function uploadDocument(file: UploadedFile, fields: UploadFields): Promise<UploadResult> {
    try {
        const extension = getSupportedExtension(file.originalname);
        if (!extension) {
            throw new UnsupportedFileError(
                `Unsupported file type. Upload one of: ${SUPPORTED_EXTENSIONS.join(", ")}.`,
            );
        }

        const hash = sha256(file.buffer);
        const duplicate = await findVersionByFileHash(hash);
        if (duplicate) {
            throw new UploadError(
                409,
                `This file was already uploaded as ${duplicate.documentId} ${duplicate.versionId}.`,
            );
        }

        const extracted = await extractText(file.originalname, file.buffer);

        const intervalCache = new Map<string, StoredVersionInterval[]>();
        const intervalsFor = async (documentId: string) => {
            let intervals = intervalCache.get(documentId);
            if (!intervals) {
                intervals = await getVersionIntervals(documentId);
                intervalCache.set(documentId, intervals);
            }
            return intervals;
        };

        const document = await buildVersionCandidate(fields, {
            filename: file.originalname,
            text: extracted.text,
            metadata: extracted.metadata,
            existingVersionIds: async (documentId) =>
                (await intervalsFor(documentId)).map((interval) => interval.versionId),
            existingDocument: getDocumentInfo,
        });

        let existingIntervals = await intervalsFor(document.documentId);

        // Optionally end the document's open-ended version where this one starts.
        let endedVersion: { versionId: string; validUntil: string } | undefined;
        if (fields.closePrevious === "true") {
            const open = existingIntervals.find((interval) => interval.validUntil === null);
            if (open) {
                if (open.validFrom >= document.validFrom) {
                    throw new UploadError(
                        400,
                        `The new version must start after ${open.versionId} (valid from ${open.validFrom}) to end it.`,
                    );
                }
                endedVersion = { versionId: open.versionId, validUntil: document.validFrom };
                existingIntervals = existingIntervals.map((interval) =>
                    interval === open ? { ...interval, validUntil: document.validFrom } : interval,
                );
            }
        }

        validateNewVersion(document, existingIntervals);

        const chunks = chunkDocument(document, UPLOAD_CHUNK_WORDS, UPLOAD_CHUNK_OVERLAP);

        const storagePath = await storeFile(file.buffer, hash, extension);
        try {
            await saveDocumentVersion(
                document,
                chunks,
                {
                    originalFilename: file.originalname,
                    mimeType: file.mimetype || "application/octet-stream",
                    sizeBytes: file.size,
                    sha256: hash,
                    storagePath,
                },
                endedVersion?.versionId,
            );
        } catch (error: unknown) {
            await removeStoredFile(storagePath).catch((cleanupError: unknown) =>
                console.error("Failed to remove stored file after a database error:", cleanupError),
            );
            throw error;
        }

        try {
            await saveChunkVectors(chunks, {
                validFrom: document.validFrom,
                validUntil: document.validUntil,
            });
        } catch (error: unknown) {
            console.error("Embedding or Qdrant write failed; rolling back the upload:", error);
            await rollBackUpload(document.documentId, document.versionId, chunks, storagePath);
            throw new UploadError(502, "The document could not be indexed for search. Please try again.");
        }

        if (endedVersion) {
            // Best effort: PostgreSQL is authoritative for dates, so a stale payload is harmless.
            await getVersionChunkIds(document.documentId, endedVersion.versionId)
                .then((chunkIds) => updateChunkValidUntil(chunkIds, endedVersion.validUntil))
                .catch((error: unknown) =>
                    console.error("Failed to update the ended version's Qdrant payload:", error),
                );
        }

        return {
            endedVersion,
            documentId: document.documentId,
            versionId: document.versionId,
            title: document.title,
            source: document.source,
            validFrom: document.validFrom,
            validUntil: document.validUntil,
            chunks: chunks.length,
            characters: document.content.length,
            originalFilename: file.originalname,
        };
    } catch (error: unknown) {
        const uploadError = toUploadError(error);
        if (uploadError) {
            throw uploadError;
        }
        throw error;
    }
}
