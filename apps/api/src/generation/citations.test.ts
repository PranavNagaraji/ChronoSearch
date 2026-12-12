import assert from "node:assert/strict";
import { buildCitations, extractRefs } from "./citations.js";
import type { CitableChunk } from "./citations.js";

function chunk(id: string, versionId: string): CitableChunk {
    return {
        chunkId: id,
        documentId: "remote-work-policy",
        versionId,
        title: "Remote Work Policy",
        source: "HR",
        validFrom: "2024-01-01",
        validUntil: null,
        text: `Text of ${id}`,
        score: 0.8,
    };
}

function main(): void {
    // Marker extraction: single, grouped, adjacent, repeated, and non-markers.
    assert.deepEqual(extractRefs("Allowance is $300 [1]."), [1]);
    assert.deepEqual(extractRefs("See [2, 1] and [3][1]."), [2, 1, 3]);
    assert.deepEqual(extractRefs("No markers here."), []);
    assert.deepEqual(extractRefs("Ignore [0], [x] and [-1]; keep [12]."), [12]);
    assert.deepEqual(extractRefs("Array index a[3] still counts as a marker [4]"), [3, 4]);

    // Citations are numbered in retrieval order and flagged when used.
    const chunks = [chunk("c-0", "v1"), chunk("c-1", "v2"), chunk("c-2", "v1")];
    const report = buildCitations(chunks, "Answer: $300 [1]. Evidence: policy text [3].");
    assert.deepEqual(report.citations.map((c) => [c.ref, c.chunkId, c.cited]), [
        [1, "c-0", true],
        [2, "c-1", false],
        [3, "c-2", true],
    ]);
    assert.deepEqual(report.unknownRefs, []);
    assert.equal(report.citations[0].text, "Text of c-0");

    // Markers beyond the supplied chunks are reported, not silently dropped.
    assert.deepEqual(buildCitations(chunks, "Made up [7] and [2]").unknownRefs, [7]);

    // No chunks (abstention) gives no citations.
    assert.deepEqual(buildCitations([], "No evidence.").citations, []);

    console.log("All citation tests passed!");
}

try {
    main();
} catch (error: unknown) {
    console.error("Citation tests failed:", error);
    process.exitCode = 1;
}
