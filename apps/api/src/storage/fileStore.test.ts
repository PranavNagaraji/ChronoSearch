import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

async function main(): Promise<void> {
    // UPLOAD_DIR is read when the module loads, so set it first.
    const dir = await mkdtemp(join(tmpdir(), "chronosearch-uploads-"));
    process.env.UPLOAD_DIR = dir;
    const { removeStoredFile, resolveStoredFile, sha256, storeFile } = await import("./fileStore.js");

    try {
        const buffer = Buffer.from("hello");
        const hash = sha256(buffer);
        assert.equal(hash, "2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824");

        const storagePath = await storeFile(buffer, hash, ".txt");
        assert.equal(storagePath, `${hash}.txt`);
        assert.equal(await readFile(resolveStoredFile(storagePath), "utf8"), "hello");

        // Paths outside the upload directory are refused.
        assert.throws(() => resolveStoredFile("../escape.txt"));
        assert.throws(() => resolveStoredFile(""));

        await removeStoredFile(storagePath);
        await assert.rejects(readFile(join(dir, storagePath)));
        await removeStoredFile(storagePath); // removing twice is fine

        console.log("All file store tests passed!");
    } finally {
        await rm(dir, { recursive: true, force: true });
    }
}

main().catch((error: unknown) => {
    console.error("File store tests failed:", error);
    process.exitCode = 1;
});
