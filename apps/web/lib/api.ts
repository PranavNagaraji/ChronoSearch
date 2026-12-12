// Typed client for the ChronoSearch Express API.

export const API_URL = process.env.NEXT_PUBLIC_API_URL;

export interface AnswerSource {
  documentId: string;
  versionId: string;
  title: string;
  source: string;
  validFrom: string;
  validUntil: string | null;
  score: number;
  chunkCount: number;
}

export interface RagResponse {
  question: string;
  targetDate: string;
  answer: string;
  retrievedChunks: number;
  /** Missing when talking to an API version from before sources were added. */
  sources?: AnswerSource[];
  /** Retrieved chunks numbered as the [n] markers in the answer. */
  citations?: Citation[];
  unknownRefs?: number[];
}

export interface Citation {
  ref: number;
  chunkId: string;
  documentId: string;
  versionId: string;
  title: string;
  source: string;
  validFrom: string;
  validUntil: string | null;
  text: string;
  score: number;
  cited: boolean;
}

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

export interface UploadFields {
  documentId?: string;
  versionId?: string;
  title?: string;
  source?: string;
  publishedAt?: string;
  validFrom?: string;
  validUntil?: string;
  closePrevious?: boolean;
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
  endedVersion?: { versionId: string; validUntil: string };
}

export const ACCEPTED_FILE_TYPES = ".txt,.md,.pdf,.docx,.json";
export const MAX_UPLOAD_MB = 20;

function requireApiUrl(): string {
  if (!API_URL) {
    throw new Error("NEXT_PUBLIC_API_URL is not configured.");
  }
  return API_URL;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`${requireApiUrl()}${path}`, init);
  } catch {
    throw new Error("Could not reach the ChronoSearch API. Is it running?");
  }
  if (response.status === 204) {
    return undefined as T;
  }
  const data: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof data === "object" && data !== null && "error" in data && typeof data.error === "string"
        ? data.error
        : `Request failed with status ${response.status}.`;
    throw new Error(message);
  }
  return data as T;
}

export function checkHealth(): Promise<{ status: string; project: string }> {
  return request("/health");
}

export function askQuestion(question: string, targetDate: string): Promise<RagResponse> {
  return request("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, targetDate }),
  });
}

export async function listDocuments(): Promise<DocumentSummary[]> {
  const data = await request<{ documents: DocumentSummary[] }>("/api/documents");
  return data.documents;
}

export function uploadDocument(file: File, fields: UploadFields): Promise<UploadResult> {
  const body = new FormData();
  body.append("file", file);
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined || value === "" || value === false) continue;
    body.append(key, String(value));
  }
  return request("/api/documents", { method: "POST", body });
}

export interface DeleteResult {
  documentId: string;
  versionId: string;
  /** The version that this one had ended, now extended again. */
  reopenedVersion: { versionId: string; validUntil: string | null } | null;
}

export function deleteVersion(documentId: string, versionId: string): Promise<DeleteResult> {
  return request(
    `/api/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}`,
    { method: "DELETE" },
  );
}

export function versionFileUrl(documentId: string, versionId: string): string | null {
  if (!API_URL) return null;
  return `${API_URL}/api/documents/${encodeURIComponent(documentId)}/versions/${encodeURIComponent(versionId)}/file`;
}

/** "2024-01-01 → 2026-01-01", or "2026-01-01 → open" when still in force. */
export function formatValidity(validFrom: string, validUntil: string | null): string {
  return `${validFrom} → ${validUntil ?? "open"}`;
}

/** Today's local date as YYYY-MM-DD. Call only in the browser. */
export function todayIso(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${now.getFullYear()}-${month}-${day}`;
}
