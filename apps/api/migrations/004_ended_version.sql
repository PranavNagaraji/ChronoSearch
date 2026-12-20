-- The open-ended version that an upload ended (POST /api/documents with
-- closePrevious=true). Deleting the upload reopens that version.
ALTER TABLE document_versions
    ADD COLUMN IF NOT EXISTS ended_version_id TEXT;
