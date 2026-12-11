-- Metadata for document versions created through POST /api/documents.
-- Versions ingested by the sample scripts leave these columns NULL.
ALTER TABLE document_versions
    ADD COLUMN IF NOT EXISTS original_filename TEXT,
    ADD COLUMN IF NOT EXISTS mime_type TEXT,
    ADD COLUMN IF NOT EXISTS size_bytes INTEGER CHECK (size_bytes IS NULL OR size_bytes >= 0),
    ADD COLUMN IF NOT EXISTS file_sha256 TEXT,
    ADD COLUMN IF NOT EXISTS storage_path TEXT,
    ADD COLUMN IF NOT EXISTS uploaded_at TIMESTAMPTZ;

-- Used to detect the same file being uploaded twice.
CREATE INDEX IF NOT EXISTS idx_versions_file_sha256
    ON document_versions(file_sha256)
    WHERE file_sha256 IS NOT NULL;
