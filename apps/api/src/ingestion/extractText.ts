import { extname } from "node:path";
import mammoth from "mammoth";
import { PDFParse } from "pdf-parse";

/** File extensions accepted by POST /api/documents. */
export const SUPPORTED_EXTENSIONS = [".txt", ".md", ".pdf", ".docx", ".json"] as const;
export type SupportedExtension = (typeof SUPPORTED_EXTENSIONS)[number];

export class UnsupportedFileError extends Error {}
export class EmptyDocumentError extends Error {}

export interface ExtractedDocument {
    /** Plain text used as the version's content. */
    text: string;
    /**
     * Metadata found inside the file. Only ChronoSearch version JSON files
     * (the sample-docs format) provide this.
     */
    metadata?: Record<string, unknown>;
}

export function getSupportedExtension(filename: string): SupportedExtension | null {
    const extension = extname(filename).toLowerCase();
    return (SUPPORTED_EXTENSIONS as readonly string[]).includes(extension)
        ? (extension as SupportedExtension)
        : null;
}

/** Normalizes line endings and collapses runs of blank lines and spaces. */
export function normalizeText(text: string): string {
    return text
        .replace(/\r\n?/g, "\n")
        .replace(/\u0000/g, "")
        .replace(/[ \t\f\v]+/g, " ")
        .replace(/ *\n */g, "\n")
        .replace(/\n{3,}/g, "\n\n")
        .trim();
}

function decodeUtf8(buffer: Buffer): string {
    // Strip a UTF-8 byte order mark if present.
    const text = buffer.toString("utf8");
    return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}

async function extractPdf(buffer: Buffer): Promise<string> {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
        const result = await parser.getText({ pageJoiner: "" });
        return result.text;
    } finally {
        await parser.destroy();
    }
}

function extractJson(buffer: Buffer): ExtractedDocument {
    let parsed: unknown;
    try {
        parsed = JSON.parse(decodeUtf8(buffer));
    } catch {
        throw new UnsupportedFileError("The JSON file could not be parsed.");
    }
    if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed) ||
        typeof (parsed as { content?: unknown }).content !== "string"
    ) {
        throw new UnsupportedFileError(
            "JSON uploads must be a ChronoSearch document version with a string \"content\" field.",
        );
    }
    const { content, ...metadata } = parsed as Record<string, unknown> & { content: string };
    return { text: content, metadata };
}

/** Extracts plain text from an uploaded file. */
export async function extractText(filename: string, buffer: Buffer): Promise<ExtractedDocument> {
    const extension = getSupportedExtension(filename);
    if (!extension) {
        throw new UnsupportedFileError(
            `Unsupported file type. Upload one of: ${SUPPORTED_EXTENSIONS.join(", ")}.`,
        );
    }

    let extracted: ExtractedDocument;
    switch (extension) {
        case ".txt":
        case ".md":
            extracted = { text: decodeUtf8(buffer) };
            break;
        case ".pdf":
            extracted = { text: await extractPdf(buffer) };
            break;
        case ".docx":
            extracted = { text: (await mammoth.extractRawText({ buffer })).value };
            break;
        case ".json":
            extracted = extractJson(buffer);
            break;
    }

    const text = normalizeText(extracted.text);
    if (text.length === 0) {
        throw new EmptyDocumentError(
            "No text could be extracted from the file. Scanned PDFs need OCR before upload.",
        );
    }
    return { ...extracted, text };
}
