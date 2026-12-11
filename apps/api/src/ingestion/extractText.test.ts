import assert from "node:assert/strict";
import {
    EmptyDocumentError,
    extractText,
    getSupportedExtension,
    normalizeText,
    UnsupportedFileError,
} from "./extractText.js";

async function main(): Promise<void> {
    // Supported extensions are matched case-insensitively.
    assert.equal(getSupportedExtension("Policy.PDF"), ".pdf");
    assert.equal(getSupportedExtension("notes.md"), ".md");
    assert.equal(getSupportedExtension("image.png"), null);
    assert.equal(getSupportedExtension("no-extension"), null);

    // Whitespace is normalized, but paragraph breaks are kept.
    assert.equal(normalizeText("  a\r\n\r\n\r\n\r\nb  \t c \n"), "a\n\nb c");

    // Plain text, with a UTF-8 byte order mark stripped.
    const txt = await extractText("policy.txt", Buffer.from("﻿Remote work is allowed.\n", "utf8"));
    assert.equal(txt.text, "Remote work is allowed.");
    assert.equal(txt.metadata, undefined);

    // ChronoSearch version JSON: content becomes text, other fields become metadata.
    const json = await extractText(
        "v1.json",
        Buffer.from(JSON.stringify({ documentId: "remote-work", validFrom: "2024-01-01", content: "Allowance is $300." })),
    );
    assert.equal(json.text, "Allowance is $300.");
    assert.deepEqual(json.metadata, { documentId: "remote-work", validFrom: "2024-01-01" });

    await assert.rejects(
        extractText("bad.json", Buffer.from("{not json")),
        UnsupportedFileError,
        "Malformed JSON is rejected",
    );
    await assert.rejects(
        extractText("list.json", Buffer.from("[1, 2]")),
        UnsupportedFileError,
        "JSON without a content field is rejected",
    );
    await assert.rejects(
        extractText("image.png", Buffer.from("x")),
        UnsupportedFileError,
        "Unsupported extensions are rejected",
    );
    await assert.rejects(
        extractText("empty.txt", Buffer.from(" \n\t ")),
        EmptyDocumentError,
        "Files without text are rejected",
    );
    await assert.rejects(
        extractText("broken.pdf", Buffer.from("not a pdf")),
        "Invalid PDFs are rejected",
    );

    console.log("All text extraction tests passed!");
}

main().catch((error: unknown) => {
    console.error("Text extraction tests failed:", error);
    process.exitCode = 1;
});
