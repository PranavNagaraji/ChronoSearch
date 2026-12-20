import { basename, extname } from "node:path";
import { DocumentVersionSchema } from "./schema.js";
import type { ValidatedDocumentVersion } from "./schema.js";

/**
 * Upload IDs are restricted so chunk IDs (`${documentId}-${versionId}-${index}`)
 * stay unambiguous: version IDs may not contain "-", so the last two hyphen
 * segments of a chunk ID are always the version and index.
 */
export const DOCUMENT_ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const VERSION_ID_PATTERN = /^[A-Za-z0-9_.]+$/;
const MAX_ID_LENGTH = 80;

export class UploadValidationError extends Error {}

export interface UploadFields {
    documentId?: unknown;
    versionId?: unknown;
    title?: unknown;
    source?: unknown;
    publishedAt?: unknown;
    validFrom?: unknown;
    validUntil?: unknown;
    /** "true" to end the document's open-ended version on this version's validFrom. */
    closePrevious?: unknown;
}

export function slugify(value: string): string {
    const slug = value
        .normalize("NFKD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 60)
        .replace(/-+$/g, "");
    return slug || "document";
}

/** Returns a trimmed non-empty string, or undefined for missing/blank values. */
function optionalString(value: unknown): string | undefined {
    if (typeof value !== "string") {
        return undefined;
    }
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : undefined;
}

/** Form fields win over metadata embedded in an uploaded JSON file. */
function pick(fields: UploadFields, metadata: Record<string, unknown>, key: keyof UploadFields): string | undefined {
    return optionalString(fields[key]) ?? optionalString(metadata[key]);
}

export interface CandidateContext {
    filename: string;
    text: string;
    /** Metadata embedded in the uploaded file, if any. */
    metadata?: Record<string, unknown>;
    /** Returns the version IDs already stored for a document ID (empty if new). */
    existingVersionIds: (documentId: string) => Promise<string[]>;
    /** Returns the stored title and source of an existing document, or null. */
    existingDocument?: (documentId: string) => Promise<{ title: string; source: string } | null>;
}

/**
 * Builds and validates the document version for an upload.
 * - documentId: given, or a slug of the title made unique against stored documents.
 * - versionId: given, or the next free "vN" for the document.
 * - title and source default to the existing document's values when adding a
 *   version, otherwise to the file name and "Uploaded file".
 */
export async function buildVersionCandidate(
    fields: UploadFields,
    context: CandidateContext,
): Promise<ValidatedDocumentVersion> {
    const metadata = context.metadata ?? {};
    const filenameTitle = basename(context.filename, extname(context.filename)).trim() || "Untitled document";

    const explicitTitle = pick(fields, metadata, "title");
    const explicitSource = pick(fields, metadata, "source");

    let documentId = pick(fields, metadata, "documentId");
    let existingVersions: string[];
    let existing: { title: string; source: string } | null = null;
    if (documentId) {
        if (documentId.length > MAX_ID_LENGTH || !DOCUMENT_ID_PATTERN.test(documentId)) {
            throw new UploadValidationError(
                "documentId may only contain lowercase letters, digits and single hyphens (max 80 characters).",
            );
        }
        existingVersions = await context.existingVersionIds(documentId);
        if (existingVersions.length > 0 && context.existingDocument) {
            existing = await context.existingDocument(documentId);
        }
    } else {
        // New document: derive an ID from the title that is not already in use.
        const base = slugify(explicitTitle ?? filenameTitle);
        documentId = base;
        existingVersions = await context.existingVersionIds(documentId);
        for (let suffix = 2; existingVersions.length > 0; suffix++) {
            documentId = `${base}-${suffix}`;
            existingVersions = await context.existingVersionIds(documentId);
        }
    }

    let versionId = pick(fields, metadata, "versionId");
    if (versionId) {
        if (versionId.length > MAX_ID_LENGTH || !VERSION_ID_PATTERN.test(versionId)) {
            throw new UploadValidationError(
                "versionId may only contain letters, digits, \"_\" and \".\" (max 80 characters).",
            );
        }
        if (existingVersions.includes(versionId)) {
            throw new UploadValidationError(
                `Document ${documentId} already has a version named ${versionId}.`,
            );
        }
    } else {
        let next = existingVersions.length + 1;
        while (existingVersions.includes(`v${next}`)) {
            next++;
        }
        versionId = `v${next}`;
    }

    // Adding a version must not rename the document unless asked to.
    const title = explicitTitle ?? existing?.title ?? filenameTitle;
    const source = explicitSource ?? existing?.source ?? "Uploaded file";

    const validFrom = pick(fields, metadata, "validFrom");
    if (!validFrom) {
        throw new UploadValidationError("validFrom is required (YYYY-MM-DD).");
    }

    const parsed = DocumentVersionSchema.safeParse({
        documentId,
        versionId,
        title,
        source,
        publishedAt: pick(fields, metadata, "publishedAt") ?? null,
        validFrom,
        validUntil: pick(fields, metadata, "validUntil") ?? null,
        content: context.text,
    });
    if (!parsed.success) {
        const issue = parsed.error.issues[0];
        const field = issue?.path.join(".") || "document";
        throw new UploadValidationError(`Invalid ${field}: ${issue?.message ?? "validation failed"}.`);
    }
    return parsed.data;
}
