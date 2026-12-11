import { pool } from "../config/db.js";
import type { ValidatedDocumentVersion } from "../ingestion/schema.js";
import type { DocumentChunk } from "../ingestion/types.js";

/** Metadata for an uploaded original file (requires migration 003). */
export interface StoredFileInfo {
    originalFilename: string;
    mimeType: string;
    sizeBytes: number;
    sha256: string;
    storagePath: string;
}

export class VersionNotOpenError extends Error {}

/**
 * Saves a version and its chunks in one transaction. When endOpenVersionId is
 * given, that open-ended version is first ended on the new version's validFrom,
 * so a new version can supersede it without overlapping.
 */
export async function saveDocumentVersion(
    document: ValidatedDocumentVersion,
    chunks: DocumentChunk[],
    file?: StoredFileInfo,
    endOpenVersionId?: string,
): Promise<void> {
    const client = await pool.connect();
    try {
        await client.query("BEGIN;");
        if (endOpenVersionId) {
            const ended = await client.query(
                `
                    UPDATE document_versions
                    SET valid_until = $3::date
                    WHERE document_id = $1
                        AND version_id = $2
                        AND valid_until IS NULL
                        AND valid_from < $3::date;
                `,
                [document.documentId, endOpenVersionId, document.validFrom],
            );
            if (ended.rowCount !== 1) {
                throw new VersionNotOpenError(
                    `Version ${endOpenVersionId} is no longer open-ended or starts on or after ${document.validFrom}.`,
                );
            }
        }
        await client.query(
            `
                INSERT INTO documents (document_id, title, source)
                VALUES ($1, $2, $3)
                ON CONFLICT (document_id)
                DO UPDATE SET title=EXCLUDED.title, source=EXCLUDED.source;`,
            [document.documentId, document.title, document.source],
        );

        const versionValues = [
            document.documentId,
            document.versionId,
            document.title,
            document.source,
            document.publishedAt,
            document.validFrom,
            document.validUntil,
            document.content,
        ];

        // The file columns are only written for uploads, so the sample
        // ingestion scripts keep working on databases without migrations 003 and 004.
        if (file) {
            await client.query(
                `INSERT INTO document_versions (
                    document_id, version_id, title, source,
                    published_at, valid_from, valid_until, content,
                    original_filename, mime_type, size_bytes,
                    file_sha256, storage_path, uploaded_at, ended_version_id
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, now(), $14);`,
                [
                    ...versionValues,
                    file.originalFilename,
                    file.mimeType,
                    file.sizeBytes,
                    file.sha256,
                    file.storagePath,
                    endOpenVersionId ?? null,
                ],
            );
        } else {
            if (endOpenVersionId) {
                throw new Error("Ending an open version is only supported for uploads.");
            }
            await client.query(
                `INSERT INTO document_versions (
                    document_id, version_id, title, source,
                    published_at, valid_from, valid_until, content
                )
                VALUES ($1, $2, $3, $4, $5, $6, $7, $8);`,
                versionValues,
            );
        }

        for (const chunk of chunks) {
            await client.query(
                `INSERT INTO document_chunks (
                    chunk_id, document_id, version_id, chunk_index, text
                )
                VALUES ($1, $2, $3, $4, $5)`,
                [
                    chunk.chunkId,
                    chunk.documentId,
                    chunk.versionId,
                    chunk.chunkIndex,
                    chunk.text,
                ],
            );
        }
        await client.query("COMMIT");
    } catch (error: unknown) {
        try {
            await client.query("ROLLBACK");
        } catch (rollbackError: unknown) {
            console.error("Transaction rollback failed:", rollbackError);
        }
        throw error;
    } finally {
        client.release();
    }
}

export interface ValidatedChunk {
    chunkId: string;
    documentId: string;
    versionId: string;
    chunkIndex: number;
    text: string;
    validFrom: string;
    validUntil: string | null;
    title: string;
    source: string;
}

// What this function does
// - Accepts candidate chunk IDs retrieved from Qdrant.
// - Checks each candidate's validity against PostgreSQL.
// - Uses your existing half-open interval: validFrom <= targetDate < validUntil.
// - Returns only temporally valid chunks, including their text and document metadata.
// - Returns an empty array immediately if Qdrant finds no candidates.

export async function getTemporalValidChunks(
    candidateChunkIds: string[],
    targetDate: string,
): Promise<ValidatedChunk[]> {
    if (candidateChunkIds.length === 0) {
        return [];
    }
    const result = await pool.query<ValidatedChunk>(
        `
            SELECT
                c.chunk_id AS "chunkId",
                c.document_id AS "documentId",
                c.version_id AS "versionId",
                c.chunk_index AS "chunkIndex",
                c.text,
                v.valid_from::text AS "validFrom",
                v.valid_until::text AS "validUntil",
                v.title,
                v.source
            FROM document_chunks c
            JOIN document_versions v
                ON c.document_id = v.document_id
                AND c.version_id = v.version_id
            WHERE c.chunk_id = ANY($1::text[])
                AND v.valid_from <= $2::date
                AND (
                    v.valid_until IS NULL
                    OR v.valid_until > $2::date
                );
        `,
        [candidateChunkIds, targetDate],
    );
    return result.rows;
}
// ---------------------------------------------------------------------------
// Document management (used by the /api/documents routes)
// ---------------------------------------------------------------------------

export interface VersionSummary {
    versionId: string;
    title: string;
    publishedAt: string | null;
    validFrom: string;
    validUntil: string | null;
    chunkCount: number;
    originalFilename: string | null;
    mimeType: string | null;
    sizeBytes: number | null;
    uploadedAt: string | null;
}

export interface DocumentSummary {
    documentId: string;
    title: string;
    source: string;
    versions: VersionSummary[];
}

interface DocumentListRow extends Omit<VersionSummary, "versionId" | "title"> {
    documentId: string;
    documentTitle: string;
    source: string;
    versionId: string | null;
    versionTitle: string | null;
}

/** Lists every document with its versions, oldest validity first. Requires migration 003. */
export async function listDocuments(): Promise<DocumentSummary[]> {
    const result = await pool.query<DocumentListRow>(
        `
            SELECT
                d.document_id AS "documentId",
                d.title AS "documentTitle",
                d.source,
                v.version_id AS "versionId",
                v.title AS "versionTitle",
                v.published_at::text AS "publishedAt",
                v.valid_from::text AS "validFrom",
                v.valid_until::text AS "validUntil",
                (
                    SELECT count(*)::int
                    FROM document_chunks c
                    WHERE c.document_id = v.document_id
                        AND c.version_id = v.version_id
                ) AS "chunkCount",
                v.original_filename AS "originalFilename",
                v.mime_type AS "mimeType",
                v.size_bytes AS "sizeBytes",
                to_char(v.uploaded_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS "uploadedAt"
            FROM documents d
            LEFT JOIN document_versions v
                ON v.document_id = d.document_id
            ORDER BY d.title, d.document_id, v.valid_from;
        `,
    );

    const documents = new Map<string, DocumentSummary>();
    for (const row of result.rows) {
        let document = documents.get(row.documentId);
        if (!document) {
            document = {
                documentId: row.documentId,
                title: row.documentTitle,
                source: row.source,
                versions: [],
            };
            documents.set(row.documentId, document);
        }
        if (row.versionId !== null) {
            document.versions.push({
                versionId: row.versionId,
                title: row.versionTitle ?? row.documentTitle,
                publishedAt: row.publishedAt,
                validFrom: row.validFrom,
                validUntil: row.validUntil,
                chunkCount: row.chunkCount,
                originalFilename: row.originalFilename,
                mimeType: row.mimeType,
                sizeBytes: row.sizeBytes,
                uploadedAt: row.uploadedAt,
            });
        }
    }
    return [...documents.values()];
}

export interface StoredVersionInterval {
    documentId: string;
    versionId: string;
    validFrom: string;
    validUntil: string | null;
}

/** Existing validity intervals for one document, for overlap checks before an upload. */
export async function getVersionIntervals(documentId: string): Promise<StoredVersionInterval[]> {
    const result = await pool.query<StoredVersionInterval>(
        `
            SELECT
                document_id AS "documentId",
                version_id AS "versionId",
                valid_from::text AS "validFrom",
                valid_until::text AS "validUntil"
            FROM document_versions
            WHERE document_id = $1;
        `,
        [documentId],
    );
    return result.rows;
}

export async function getDocumentInfo(documentId: string): Promise<{ title: string; source: string } | null> {
    const result = await pool.query<{ title: string; source: string }>(
        `SELECT title, source FROM documents WHERE document_id = $1;`,
        [documentId],
    );
    return result.rows[0] ?? null;
}

/** Finds a version that was created from a file with the same SHA-256 hash. */
export async function findVersionByFileHash(
    sha256: string,
): Promise<{ documentId: string; versionId: string } | null> {
    const result = await pool.query<{ documentId: string; versionId: string }>(
        `
            SELECT document_id AS "documentId", version_id AS "versionId"
            FROM document_versions
            WHERE file_sha256 = $1
            LIMIT 1;
        `,
        [sha256],
    );
    return result.rows[0] ?? null;
}

export async function getVersionChunkIds(documentId: string, versionId: string): Promise<string[]> {
    const result = await pool.query<{ chunkId: string }>(
        `
            SELECT chunk_id AS "chunkId"
            FROM document_chunks
            WHERE document_id = $1 AND version_id = $2;
        `,
        [documentId, versionId],
    );
    return result.rows.map((row) => row.chunkId);
}

export interface VersionFile {
    originalFilename: string;
    mimeType: string;
    storagePath: string;
}

export async function getVersionFile(documentId: string, versionId: string): Promise<VersionFile | null> {
    const result = await pool.query<VersionFile>(
        `
            SELECT
                original_filename AS "originalFilename",
                mime_type AS "mimeType",
                storage_path AS "storagePath"
            FROM document_versions
            WHERE document_id = $1
                AND version_id = $2
                AND storage_path IS NOT NULL;
        `,
        [documentId, versionId],
    );
    return result.rows[0] ?? null;
}

export interface DeletedVersion {
    storagePath: string | null;
    /** The version whose validity was extended again because this one was deleted. */
    reopenedVersion?: { versionId: string; validUntil: string | null };
}

/**
 * Deletes one version and its chunks (via ON DELETE CASCADE). The parent document
 * row is removed when it has no versions left. Returns null when the version does
 * not exist, otherwise the stored file path (if any) so the caller can remove it.
 *
 * If the deleted version was uploaded with closePrevious and the version it ended
 * still ends where the deleted one started, that version gets the deleted one's
 * end date back (open-ended if the deleted version was). Later versions that
 * pointed at the deleted one now point at the reopened version, so deleting them
 * keeps undoing correctly.
 */
export async function deleteDocumentVersion(
    documentId: string,
    versionId: string,
): Promise<DeletedVersion | null> {
    const client = await pool.connect();
    try {
        await client.query("BEGIN;");
        const deleted = await client.query<{
            storagePath: string | null;
            endedVersionId: string | null;
            validFrom: string;
            validUntil: string | null;
        }>(
            `
                DELETE FROM document_versions
                WHERE document_id = $1 AND version_id = $2
                RETURNING
                    storage_path AS "storagePath",
                    ended_version_id AS "endedVersionId",
                    valid_from::text AS "validFrom",
                    valid_until::text AS "validUntil";
            `,
            [documentId, versionId],
        );
        if (deleted.rowCount === 0) {
            await client.query("ROLLBACK;");
            return null;
        }
        const row = deleted.rows[0];
        const result: DeletedVersion = { storagePath: row.storagePath };

        if (row.endedVersionId) {
            const reopened = await client.query(
                `
                    UPDATE document_versions
                    SET valid_until = $4::date
                    WHERE document_id = $1
                        AND version_id = $2
                        AND valid_until = $3::date;
                `,
                [documentId, row.endedVersionId, row.validFrom, row.validUntil],
            );
            if (reopened.rowCount === 1) {
                result.reopenedVersion = { versionId: row.endedVersionId, validUntil: row.validUntil };
                await client.query(
                    `
                        UPDATE document_versions
                        SET ended_version_id = $3
                        WHERE document_id = $1 AND ended_version_id = $2;
                    `,
                    [documentId, versionId, row.endedVersionId],
                );
            }
        }

        await client.query(
            `
                DELETE FROM documents d
                WHERE d.document_id = $1
                    AND NOT EXISTS (
                        SELECT 1 FROM document_versions v
                        WHERE v.document_id = d.document_id
                    );
            `,
            [documentId],
        );
        await client.query("COMMIT;");
        return result;
    } catch (error: unknown) {
        try {
            await client.query("ROLLBACK;");
        } catch (rollbackError: unknown) {
            console.error("Transaction rollback failed:", rollbackError);
        }
        throw error;
    } finally {
        client.release();
    }
}
