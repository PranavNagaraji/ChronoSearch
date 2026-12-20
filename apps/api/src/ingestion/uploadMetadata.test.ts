import assert from "node:assert/strict";
import { buildVersionCandidate, slugify, UploadValidationError } from "./uploadMetadata.js";
import type { CandidateContext } from "./uploadMetadata.js";

function context(stored: Record<string, string[]>, overrides: Partial<CandidateContext> = {}): CandidateContext {
    return {
        filename: "Remote Work Policy.pdf",
        text: "Employees may work remotely.",
        existingVersionIds: async (documentId) => stored[documentId] ?? [],
        ...overrides,
    };
}

async function main(): Promise<void> {
    assert.equal(slugify("Remote Work Policy (2026)"), "remote-work-policy-2026");
    assert.equal(slugify("Café Ünïcode"), "cafe-unicode");
    assert.equal(slugify("!!!"), "document");

    // New document: ID from the title, first version is v1, defaults applied.
    const fresh = await buildVersionCandidate({ validFrom: "2026-01-01" }, context({}));
    assert.equal(fresh.documentId, "remote-work-policy");
    assert.equal(fresh.versionId, "v1");
    assert.equal(fresh.title, "Remote Work Policy");
    assert.equal(fresh.source, "Uploaded file");
    assert.equal(fresh.validUntil, null);
    assert.equal(fresh.publishedAt, null);

    // A taken slug gets a numeric suffix instead of joining the other document.
    const suffixed = await buildVersionCandidate(
        { validFrom: "2026-01-01" },
        context({ "remote-work-policy": ["v1"], "remote-work-policy-2": ["v1"] }),
    );
    assert.equal(suffixed.documentId, "remote-work-policy-3");

    // Existing document: next free vN.
    const next = await buildVersionCandidate(
        { documentId: "remote-work-policy", validFrom: "2027-01-01" },
        context({ "remote-work-policy": ["v1", "v2", "v3"] }),
    );
    assert.equal(next.versionId, "v4");

    // Adding a version keeps the stored title and source unless new ones are given.
    const keepsTitle = await buildVersionCandidate(
        { documentId: "remote-work-policy", validFrom: "2027-01-01" },
        context(
            { "remote-work-policy": ["v1"] },
            { filename: "scan-2027.pdf", existingDocument: async () => ({ title: "Remote Work Policy", source: "HR" }) },
        ),
    );
    assert.equal(keepsTitle.title, "Remote Work Policy");
    assert.equal(keepsTitle.source, "HR");
    const renamed = await buildVersionCandidate(
        { documentId: "remote-work-policy", validFrom: "2027-01-01", title: "Hybrid Work Policy" },
        context(
            { "remote-work-policy": ["v1"] },
            { existingDocument: async () => ({ title: "Remote Work Policy", source: "HR" }) },
        ),
    );
    assert.equal(renamed.title, "Hybrid Work Policy");

    // Blank form fields are ignored; form fields override JSON metadata.
    const fromJson = await buildVersionCandidate(
        { title: "  ", validUntil: "", source: "HR" },
        context({}, {
            filename: "v1.json",
            metadata: { documentId: "remote-work", versionId: "v1", title: "Remote", source: "Old", validFrom: "2024-01-01", validUntil: "2026-01-01" },
        }),
    );
    assert.equal(fromJson.documentId, "remote-work");
    assert.equal(fromJson.title, "Remote");
    assert.equal(fromJson.source, "HR");
    assert.equal(fromJson.validUntil, "2026-01-01");

    // Validation failures.
    const rejects = (fields: Record<string, string>, stored: Record<string, string[]> = {}) =>
        assert.rejects(buildVersionCandidate(fields, context(stored)), UploadValidationError);

    await rejects({});                                                       // validFrom missing
    await rejects({ validFrom: "2026-02-30" });                              // not a real date
    await rejects({ validFrom: "2026-01-01", validUntil: "2026-01-01" });   // empty interval
    await rejects({ validFrom: "2026-01-01", documentId: "Bad ID" });       // invalid document ID
    await rejects({ validFrom: "2026-01-01", versionId: "v-2" });           // hyphen in version ID
    await rejects(
        { validFrom: "2026-01-01", documentId: "remote-work", versionId: "v1" },
        { "remote-work": ["v1"] },
    );                                                                       // duplicate version

    console.log("All upload metadata tests passed!");
}

main().catch((error: unknown) => {
    console.error("Upload metadata tests failed:", error);
    process.exitCode = 1;
});
