import { Router } from "express";
import type { ErrorRequestHandler } from "express";
import multer from "multer";
import {
    isMissingColumnError,
    MISSING_MIGRATION_MESSAGE,
    uploadDocument,
    UploadError,
} from "../ingestion/uploadDocument.js";
import {
    deleteDocumentVersion,
    getVersionChunkIds,
    getVersionFile,
    listDocuments,
} from "../repositories/documentRepository.js";
import { deleteChunkVectors, updateChunkValidUntil } from "../repositories/vectorRepository.js";
import { removeStoredFile, resolveStoredFile } from "../storage/fileStore.js";

export const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;

const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_UPLOAD_BYTES, files: 1, fields: 20 },
});

export const documentsRouter = Router();

// GET /api/documents: every document with its versions.
documentsRouter.get("/", async (_req, res) => {
    try {
        res.json({ documents: await listDocuments() });
    } catch (error: unknown) {
        console.error("Error listing documents:", error);
        res.status(500).json({
            error: isMissingColumnError(error) ? MISSING_MIGRATION_MESSAGE : "Failed to list documents.",
        });
    }
});

// POST /api/documents: multipart upload with a "file" field plus metadata fields.
documentsRouter.post("/", upload.single("file"), async (req, res) => {
    if (!req.file) {
        res.status(400).json({ error: "Attach a file in the \"file\" field." });
        return;
    }
    try {
        const result = await uploadDocument(req.file, req.body ?? {});
        res.status(201).json(result);
    } catch (error: unknown) {
        if (error instanceof UploadError) {
            if (error.status >= 500) {
                console.error("Upload failed:", error);
            }
            res.status(error.status).json({ error: error.message });
            return;
        }
        console.error("Error processing upload:", error);
        res.status(500).json({ error: "Failed to store the document. Please try again." });
    }
});

// GET /api/documents/:documentId/versions/:versionId/file: download the original upload.
documentsRouter.get("/:documentId/versions/:versionId/file", async (req, res) => {
    try {
        const file = await getVersionFile(req.params.documentId, req.params.versionId);
        if (!file) {
            res.status(404).json({ error: "No stored file for this version." });
            return;
        }
        res.download(resolveStoredFile(file.storagePath), file.originalFilename, (error) => {
            if (error && !res.headersSent) {
                res.status(404).json({ error: "The stored file is missing." });
            }
        });
    } catch (error: unknown) {
        console.error("Error downloading file:", error);
        res.status(500).json({ error: "Failed to download the file." });
    }
});

// DELETE /api/documents/:documentId/versions/:versionId
documentsRouter.delete("/:documentId/versions/:versionId", async (req, res) => {
    const { documentId, versionId } = req.params;
    try {
        // Remove vectors first: if this fails, nothing has been deleted yet,
        // and Qdrant deletes are safe to repeat on retry.
        const chunkIds = await getVersionChunkIds(documentId, versionId);
        await deleteChunkVectors(chunkIds);

        const deleted = await deleteDocumentVersion(documentId, versionId);
        if (!deleted) {
            res.status(404).json({ error: "Document version not found." });
            return;
        }
        if (deleted.storagePath) {
            await removeStoredFile(deleted.storagePath).catch((error: unknown) =>
                console.error("Failed to remove stored file:", error),
            );
        }
        const reopened = deleted.reopenedVersion;
        if (reopened) {
            // Best effort: PostgreSQL is authoritative for dates, so a stale payload is harmless.
            await getVersionChunkIds(documentId, reopened.versionId)
                .then((ids) => updateChunkValidUntil(ids, reopened.validUntil))
                .catch((error: unknown) =>
                    console.error("Failed to update the reopened version's Qdrant payload:", error),
                );
        }
        res.json({ documentId, versionId, reopenedVersion: reopened ?? null });
    } catch (error: unknown) {
        console.error("Error deleting document version:", error);
        res.status(500).json({
            error: isMissingColumnError(error)
                ? MISSING_MIGRATION_MESSAGE
                : "Failed to delete the document version.",
        });
    }
});

// Multer errors (file too large, unexpected field) become JSON responses.
export const uploadErrorHandler: ErrorRequestHandler = (error, _req, res, next) => {
    if (error instanceof multer.MulterError) {
        const message =
            error.code === "LIMIT_FILE_SIZE"
                ? `The file is larger than ${MAX_UPLOAD_BYTES / (1024 * 1024)} MB.`
                : `Upload rejected: ${error.message}.`;
        res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: message });
        return;
    }
    next(error);
};
