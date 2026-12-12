import type { Page, Route } from "@playwright/test";
import type { Citation, DocumentSummary, RagResponse, VersionSummary } from "../../lib/api";

export const API = "http://127.0.0.1:4010";
export const TODAY = "2026-12-12";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, DELETE, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
};

export interface MockState {
  documents: DocumentSummary[];
  asks: { question: string; targetDate: string }[];
  uploads: Record<string, string>[];
  deletes: string[];
  failNextAsk: boolean;
}

function version(versionId: string, validFrom: string, validUntil: string | null, file?: string): VersionSummary {
  return {
    versionId,
    title: "Remote Work Policy",
    publishedAt: null,
    validFrom,
    validUntil,
    chunkCount: 1,
    originalFilename: file ?? null,
    mimeType: file ? "application/pdf" : null,
    sizeBytes: file ? 2048 : null,
    uploadedAt: file ? "2026-01-02T09:00:00Z" : null,
  };
}

export function seedState(): MockState {
  return {
    documents: [
      {
        documentId: "remote-work-policy",
        title: "Remote Work Policy",
        source: "Company HR Policy",
        versions: [
          version("v1", "2024-01-01", "2026-01-01"),
          version("v2", "2026-01-01", null, "remote-work-2026.pdf"),
        ],
      },
    ],
    asks: [],
    uploads: [],
    deletes: [],
    failNextAsk: false,
  };
}

function citation(ref: number, versionId: string, validFrom: string, validUntil: string | null, text: string, cited: boolean): Citation {
  return {
    ref,
    chunkId: `remote-work-policy-${versionId}-${ref - 1}`,
    documentId: "remote-work-policy",
    versionId,
    title: "Remote Work Policy",
    source: "Company HR Policy",
    validFrom,
    validUntil,
    text,
    score: 0.82 - ref * 0.1,
    cited,
  };
}

/** Canned answers that follow the same date rules as the real API. */
export function answerFor(question: string, targetDate: string): RagResponse {
  const base = { question, targetDate, sources: [] };
  if (targetDate < "2024-01-01") {
    return {
      ...base,
      answer: "I couldn't find relevant evidence valid for the requested date.",
      retrievedChunks: 0,
      citations: [],
      unknownRefs: [],
    };
  }
  if (question.includes("unknown")) {
    return {
      ...base,
      answer: "Answer: The allowance was $300 [1], and see also [9].",
      retrievedChunks: 1,
      citations: [citation(1, "v1", "2024-01-01", "2026-01-01", "The annual equipment allowance is $300.", true)],
      unknownRefs: [9],
    };
  }
  if (targetDate < "2026-01-01") {
    return {
      ...base,
      answer:
        "Answer: The annual equipment allowance was $300 [1].\n\nEvidence: The policy sets the allowance at $300 [1].\n\nSource: Remote Work Policy, v1\n\nLimitations: None identified",
      retrievedChunks: 2,
      citations: [
        citation(1, "v1", "2024-01-01", "2026-01-01", "Employees may work remotely two days per week. The annual equipment allowance is $300.", true),
        citation(2, "v1", "2024-01-01", "2026-01-01", "Requests for remote work are approved by a line manager.", false),
      ],
      unknownRefs: [],
    };
  }
  return {
    ...base,
    answer:
      "Answer: The annual equipment allowance is $600 [1].\n\nEvidence: The 2026 policy raised it to $600 [1].\n\nSource: Remote Work Policy, v2\n\nLimitations: Earlier versions set a lower amount.",
    retrievedChunks: 1,
    citations: [citation(1, "v2", "2026-01-01", null, "Employees may work fully remotely with manager approval. Each employee receives $600 a year for equipment.", true)],
    unknownRefs: [],
  };
}

/** Reads text fields from a multipart/form-data body. */
function formFields(body: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const match of body.matchAll(/name="([^"]+)"\r\n\r\n([^\r]*)\r\n/g)) {
    fields[match[1]] = match[2];
  }
  return fields;
}

async function json(route: Route, status: number, body: unknown) {
  await route.fulfill({ status, headers: { ...CORS, "Content-Type": "application/json" }, body: JSON.stringify(body) });
}

export async function mockApi(page: Page, state: MockState = seedState()): Promise<MockState> {
  await page.route(`${API}/**`, async (route) => {
    const request = route.request();
    const { pathname } = new URL(request.url());
    const method = request.method();

    if (method === "OPTIONS") return route.fulfill({ status: 204, headers: CORS });
    if (pathname === "/health") return json(route, 200, { status: "OK", project: "ChronoSearch" });
    if (pathname === "/api/documents" && method === "GET") return json(route, 200, { documents: state.documents });

    if (pathname === "/api/ask" && method === "POST") {
      const { question, targetDate } = request.postDataJSON() as { question: string; targetDate: string };
      state.asks.push({ question, targetDate });
      if (state.failNextAsk) {
        state.failNextAsk = false;
        return json(route, 500, { error: "Failed to process the question. Please try again." });
      }
      return json(route, 200, answerFor(question, targetDate));
    }

    if (pathname === "/api/documents" && method === "POST") {
      const fields = formFields(request.postData() ?? "");
      state.uploads.push(fields);
      const doc = state.documents.find((d) => d.documentId === fields.documentId);
      if (!doc) return json(route, 400, { error: "Unknown document." });
      const open = doc.versions.find((v) => v.validUntil === null);
      const ended = fields.closePrevious === "true" && open ? { versionId: open.versionId, validUntil: fields.validFrom } : undefined;
      if (open && ended) open.validUntil = fields.validFrom;
      const versionId = `v${doc.versions.length + 1}`;
      doc.versions.push(version(versionId, fields.validFrom, fields.validUntil || null, "travel-2027.md"));
      return json(route, 201, {
        documentId: doc.documentId,
        versionId,
        title: doc.title,
        source: doc.source,
        validFrom: fields.validFrom,
        validUntil: fields.validUntil || null,
        chunks: 3,
        characters: 1200,
        originalFilename: "travel-2027.md",
        endedVersion: ended,
      });
    }

    const remove = pathname.match(/^\/api\/documents\/([^/]+)\/versions\/([^/]+)$/);
    if (remove && method === "DELETE") {
      const [, documentId, versionId] = remove;
      state.deletes.push(`${documentId}/${versionId}`);
      const doc = state.documents.find((d) => d.documentId === documentId);
      const target = doc?.versions.find((v) => v.versionId === versionId);
      if (!doc || !target) return json(route, 404, { error: "Document version not found." });
      doc.versions = doc.versions.filter((v) => v !== target);
      const previous = doc.versions.find((v) => v.validUntil === target.validFrom);
      if (previous) previous.validUntil = target.validUntil;
      return json(route, 200, {
        documentId,
        versionId,
        reopenedVersion: previous ? { versionId: previous.versionId, validUntil: previous.validUntil } : null,
      });
    }

    return json(route, 404, { error: `No mock for ${method} ${pathname}` });
  });
  return state;
}

/** Opens the app with a fixed clock and the mock API. */
export async function openApp(page: Page, state?: MockState): Promise<MockState> {
  await page.clock.setFixedTime(new Date(`${TODAY}T09:00:00Z`));
  const mocked = await mockApi(page, state);
  await Promise.all([
    page.waitForResponse((response) => response.url().endsWith("/api/documents") && response.request().method() === "GET"),
    page.goto("/"),
  ]);
  await page.getByLabel("Question").waitFor();
  return mocked;
}
