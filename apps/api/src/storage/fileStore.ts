import { createHash } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { isAbsolute, relative, resolve } from "node:path";

/**
 * Original uploaded files are kept on local disk, named by their SHA-256 hash.
 * Set UPLOAD_DIR to change the location (default: ./uploads in the API folder).
 */
export const UPLOAD_DIR = resolve(process.env.UPLOAD_DIR ?? "uploads");

export function sha256(buffer: Buffer): string {
    return createHash("sha256").update(buffer).digest("hex");
}

/** Resolves a stored path and refuses anything outside UPLOAD_DIR. */
export function resolveStoredFile(storagePath: string): string {
    const fullPath = resolve(UPLOAD_DIR, storagePath);
    const relativePath = relative(UPLOAD_DIR, fullPath);
    if (relativePath === "" || relativePath.startsWith("..") || isAbsolute(relativePath)) {
        throw new Error("Stored file path is outside the upload directory.");
    }
    return fullPath;
}

/** Writes the file and returns its path relative to UPLOAD_DIR. */
export async function storeFile(buffer: Buffer, hash: string, extension: string): Promise<string> {
    await mkdir(UPLOAD_DIR, { recursive: true });
    const storagePath = `${hash}${extension}`;
    await writeFile(resolveStoredFile(storagePath), buffer);
    return storagePath;
}

export async function removeStoredFile(storagePath: string): Promise<void> {
    await rm(resolveStoredFile(storagePath), { force: true });
}
