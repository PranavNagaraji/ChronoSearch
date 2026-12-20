// End-to-end checks against a running API (npm run dev), its PostgreSQL
// database, Qdrant collection and the Gemini API.
//
//   npm run test:e2e                # API on http://localhost:3000
//   API_URL=http://host:port npm run test:e2e
//
// The suite files a throwaway "E2E Travel Policy" document, asks questions
// on both sides of each version change, exercises every upload error, deletes
// versions to check that ended versions reopen, and removes everything it
// created, also when a check fails.

import "dotenv/config";
import { qdrant } from "../config/vectorStore.js";
import { COLLECTION_NAME, createPointId } from "../repositories/vectorRepository.js";

const API = process.env.API_URL ?? "http://localhost:3000";
const DOCUMENT_ID = "e2e-travel-policy";
const TITLE = "E2E Travel Policy";
const QUESTION = "What is the daily meal allowance for business travel?";

const V1_TEXT =
  "Travel policy. Employees on business travel may claim a daily meal allowance of $45. Receipts are required for hotel stays.";
const V2_TEXT = "Travel policy update. The daily meal allowance for business travel is $70.";
const V3_TEXT = "Travel policy 2027. The daily meal allowance for business travel is $85.";

interface Version {
  versionId: string;
  validFrom: string;
  validUntil: string | null;
  originalFilename: string | null;
}
interface Citation {
  ref: number;
  documentId: string;
  versionId: string;
  cited: boolean;
}
interface Source {
  documentId: string;
  versionId: string;
}

let passed = 0;
let failed = 0;

function check(ok: boolean, label: string, detail?: unknown): void {
  if (ok) passed += 1;
  else failed += 1;
  console.log(`${ok ? "PASS" : "FAIL"}  ${label}`);
  if (!ok && detail !== undefined) {
    console.log(`      ${typeof detail === "string" ? detail : JSON.stringify(detail)}`);
  }
}

/** A one-page PDF with a single line of text, built by hand. */
function makePdf(text: string): Uint8Array<ArrayBuffer> {
  const stream = `BT /F1 14 Tf 20 80 Td (${text}) Tj ET`;
  const objects = [
    "<< /Type /Catalog /Pages 2 0 R >>",
    "<< /Type /Pages /Kids [3 0 R] /Count 1 >>",
    "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 600 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>",
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>",
  ];
  let pdf = "%PDF-1.4\n";
  const offsets: number[] = [];
  objects.forEach((body, index) => {
    offsets.push(pdf.length);
    pdf += `${index + 1} 0 obj\n${body}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const offset of offsets) pdf += `${String(offset).padStart(10, "0")} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return new Uint8Array(Buffer.from(pdf, "latin1"));
}

async function upload(name: string, body: Uint8Array<ArrayBuffer> | string, type: string, fields: Record<string, string>) {
  const form = new FormData();
  form.append("file", new Blob([body], { type }), name);
  for (const [key, value] of Object.entries(fields)) form.append(key, value);
  const res = await fetch(`${API}/api/documents`, { method: "POST", body: form });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function ask(question: string, targetDate: string) {
  const res = await fetch(`${API}/api/ask`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question, targetDate }),
  });
  return { status: res.status, body: await res.json() };
}

async function remove(versionId: string) {
  const res = await fetch(`${API}/api/documents/${DOCUMENT_ID}/versions/${versionId}`, { method: "DELETE" });
  return { status: res.status, body: await res.json().catch(() => null) };
}

async function testVersions(): Promise<Version[] | undefined> {
  const res = await fetch(`${API}/api/documents`);
  const data = await res.json();
  return data.documents?.find((d: { documentId: string }) => d.documentId === DOCUMENT_ID)?.versions;
}

async function intervals(): Promise<Record<string, string>> {
  const versions = (await testVersions()) ?? [];
  return Object.fromEntries(versions.map((v) => [v.versionId, `${v.validFrom}..${v.validUntil ?? "open"}`]));
}

async function payloadValidUntil(versionId: string): Promise<unknown> {
  const [point] = await qdrant.retrieve(COLLECTION_NAME, {
    ids: [createPointId(`${DOCUMENT_ID}-${versionId}-0`)],
    with_payload: true,
  });
  return point?.payload?.validUntil;
}

function usesVersion(sources: Source[] | undefined, versionId: string): boolean {
  return Boolean(sources?.some((s) => s.documentId === DOCUMENT_ID && s.versionId === versionId));
}

async function cleanUp(): Promise<void> {
  const versions = (await testVersions()) ?? [];
  // Newest first, so each delete only ever reopens a version that is deleted next.
  for (const version of [...versions].reverse()) await remove(version.versionId);
}

async function uploadAndAsk(): Promise<void> {
  console.log("\nUpload and ask");

  const v1 = await upload("e2e-travel-policy.txt", V1_TEXT, "text/plain", {
    title: TITLE,
    source: "E2E suite",
    validFrom: "2025-01-01",
  });
  check(
    v1.status === 201 && v1.body.documentId === DOCUMENT_ID && v1.body.versionId === "v1" && v1.body.validUntil === null,
    "Uploading a .txt file creates v1 of a new document",
    v1.body,
  );

  const v2 = await upload("e2e-travel-policy-2026.pdf", makePdf(V2_TEXT), "application/pdf", {
    documentId: DOCUMENT_ID,
    validFrom: "2026-07-01",
    closePrevious: "true",
  });
  check(
    v2.status === 201 &&
      v2.body.versionId === "v2" &&
      v2.body.endedVersion?.validUntil === "2026-07-01" &&
      v2.body.title === TITLE &&
      v2.body.source === "E2E suite",
    "Uploading a .pdf as v2 ends v1 on 2026-07-01 and keeps the title",
    v2.body,
  );

  const versions = (await testVersions()) ?? [];
  check(
    versions.length === 2 &&
      versions[0].validUntil === "2026-07-01" &&
      versions[1].validFrom === "2026-07-01" &&
      versions[1].validUntil === null &&
      versions[1].originalFilename === "e2e-travel-policy-2026.pdf",
    "GET /api/documents lists both versions with their file names",
    versions,
  );

  const before = await ask(QUESTION, "2025-06-01");
  check(
    before.status === 200 && /\$45/.test(before.body.answer) && !/\$70/.test(before.body.answer) && usesVersion(before.body.sources, "v1"),
    "As of 2025-06-01 the answer comes from v1 ($45)",
    before.body.answer,
  );

  const citations: Citation[] = before.body.citations ?? [];
  const markers = [...String(before.body.answer).matchAll(/\[(\d+)\]/g)].map((m) => Number(m[1]));
  check(
    citations.length === before.body.retrievedChunks &&
      citations.every((c, index) => c.ref === index + 1) &&
      citations.some((c) => c.cited && c.documentId === DOCUMENT_ID && c.versionId === "v1"),
    "The answer cites the v1 passage with a numbered reference",
    citations,
  );
  check(
    markers.length > 0 && markers.every((ref) => citations.some((c) => c.ref === ref)) && before.body.unknownRefs?.length === 0,
    "Every [n] marker in the answer points to a retrieved passage",
    { markers, unknownRefs: before.body.unknownRefs },
  );

  const after = await ask(QUESTION, "2026-09-01");
  check(
    after.status === 200 && /\$70/.test(after.body.answer) && usesVersion(after.body.sources, "v2") && !usesVersion(after.body.sources, "v1"),
    "As of 2026-09-01 the answer comes from v2 ($70) and never v1",
    after.body.answer,
  );

  const boundary = await ask(QUESTION, "2026-07-01");
  check(
    boundary.status === 200 && /\$70/.test(boundary.body.answer),
    "On 2026-07-01 itself v2 applies (validUntil is exclusive)",
    boundary.body.answer,
  );

  const earlier = await ask(QUESTION, "2024-06-01");
  check(
    earlier.status === 200 && !earlier.body.sources?.some((s: Source) => s.documentId === DOCUMENT_ID),
    "As of 2024-06-01, before v1, the document is not used",
    earlier.body.sources,
  );

  console.log("\nRejected uploads");
  const duplicate = await upload("copy.txt", V1_TEXT, "text/plain", { title: "Copy", validFrom: "2020-01-01" });
  check(duplicate.status === 409 && /already uploaded/.test(duplicate.body?.error), "The same file twice -> 409", duplicate.body);

  const overlap = await upload("overlap.txt", "Overlapping text for the suite.", "text/plain", {
    documentId: DOCUMENT_ID,
    validFrom: "2026-08-01",
    validUntil: "2026-09-01",
  });
  check(overlap.status === 409 && /overlap/i.test(overlap.body?.error), "An overlapping validity period -> 409", overlap.body);

  const tooEarly = await upload("early.txt", "Text that would start too early.", "text/plain", {
    documentId: DOCUMENT_ID,
    validFrom: "2026-01-01",
    closePrevious: "true",
  });
  check(tooEarly.status === 400, "Ending the open version before it started -> 400", tooEarly.body);

  const noDate = await upload("nodate.txt", "Text without a validity date.", "text/plain", { title: "No date" });
  check(noDate.status === 400 && /validFrom/.test(noDate.body?.error), "A missing validFrom -> 400", noDate.body);

  const png = await upload("image.png", "not really an image", "image/png", { validFrom: "2026-01-01" });
  check(png.status === 415, "An unsupported .png file -> 415", png.body);

  const empty = await upload("empty.txt", "   \n  ", "text/plain", { validFrom: "2026-01-01" });
  check(empty.status === 422, "A file with no text -> 422", empty.body);

  const badVersion = await upload("badver.txt", "Text with a bad version label.", "text/plain", {
    documentId: DOCUMENT_ID,
    versionId: "v-3",
    validFrom: "2030-01-01",
  });
  check(badVersion.status === 400, "A version label with a hyphen -> 400", badVersion.body);
  check((await testVersions())?.length === 2, "Rejected uploads added no versions");

  console.log("\nDownloads");
  const file = await fetch(`${API}/api/documents/${DOCUMENT_ID}/versions/v1/file`);
  const fileText = await file.text();
  check(
    file.status === 200 && fileText === V1_TEXT && /e2e-travel-policy\.txt/.test(file.headers.get("content-disposition") ?? ""),
    "Downloading v1 returns the original file under its name",
    { status: file.status, disposition: file.headers.get("content-disposition") },
  );
  const missing = await fetch(`${API}/api/documents/${DOCUMENT_ID}/versions/v9/file`);
  check(missing.status === 404, "Downloading an unknown version -> 404");
}

async function deleteAndReopen(): Promise<void> {
  console.log("\nDelete and reopen");

  const v3 = await upload("e2e-travel-policy-2027.md", V3_TEXT, "text/markdown", {
    documentId: DOCUMENT_ID,
    validFrom: "2027-01-01",
    closePrevious: "true",
  });
  const start = await intervals();
  check(
    v3.status === 201 &&
      start.v1 === "2025-01-01..2026-07-01" &&
      start.v2 === "2026-07-01..2027-01-01" &&
      start.v3 === "2027-01-01..open",
    "A .md file as v3 ends v2, giving v1 -> v2 -> v3",
    start,
  );

  const deleteMiddle = await remove("v2");
  const afterMiddle = await intervals();
  check(
    deleteMiddle.status === 200 &&
      deleteMiddle.body?.reopenedVersion?.versionId === "v1" &&
      deleteMiddle.body.reopenedVersion.validUntil === "2027-01-01",
    "Deleting v2 reports v1 reopened until 2027-01-01",
    deleteMiddle.body,
  );
  check(
    afterMiddle.v1 === "2025-01-01..2027-01-01" && afterMiddle.v3 === "2027-01-01..open" && afterMiddle.v2 === undefined,
    "v1 now covers v2's old period and v3 is unchanged",
    afterMiddle,
  );
  check((await payloadValidUntil("v1")) === "2027-01-01", "The v1 vectors in Qdrant now end on 2027-01-01");
  const middle = await ask(QUESTION, "2026-09-01");
  check(/\$45/.test(middle.body.answer), "As of 2026-09-01 the answer now comes from v1 ($45)", middle.body.answer);

  const deleteNewest = await remove("v3");
  check(
    deleteNewest.status === 200 &&
      deleteNewest.body?.reopenedVersion?.versionId === "v1" &&
      deleteNewest.body.reopenedVersion.validUntil === null,
    "Deleting v3 reports v1 reopened with no end date",
    deleteNewest.body,
  );
  check((await intervals()).v1 === "2025-01-01..open", "v1 is open-ended again");
  check((await payloadValidUntil("v1")) == null, "The v1 vectors in Qdrant are open-ended again");
  const late = await ask(QUESTION, "2027-03-01");
  check(/\$45/.test(late.body.answer), "As of 2027-03-01 the answer comes from v1 ($45)", late.body.answer);

  const deleteFirst = await remove("v1");
  check(deleteFirst.status === 200 && deleteFirst.body?.reopenedVersion === null, "Deleting v1 reopens nothing", deleteFirst.body);
  const again = await remove("v1");
  check(again.status === 404, "Deleting it again -> 404");
  check((await testVersions()) === undefined, "The document is no longer listed");
  const leftover = await qdrant.retrieve(COLLECTION_NAME, { ids: [createPointId(`${DOCUMENT_ID}-v1-0`)] });
  check(leftover.length === 0, "Its vectors are gone from Qdrant");
}

async function main(): Promise<void> {
  const health = await fetch(`${API}/health`).catch(() => null);
  if (!health?.ok) {
    console.error(`The API is not reachable at ${API}. Start it with "npm run dev" first.`);
    process.exitCode = 1;
    return;
  }
  // Leftovers from an interrupted run would make the duplicate checks fail.
  await cleanUp();
  try {
    await uploadAndAsk();
    await deleteAndReopen();
  } finally {
    await cleanUp();
  }
  console.log(`\n${passed}/${passed + failed} checks passed`);
  process.exitCode = failed ? 1 : 0;
}

await main();
