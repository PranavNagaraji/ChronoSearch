import { createHash } from "node:crypto";
import { qdrant } from "../config/vectorStore.js";
import { embedDocument, embedDocuments, embedQuery } from "../embeddings.js";
import type { DocumentChunk } from "../ingestion/types.js";

export const COLLECTION_NAME = "chronosearch_chunks";

export function createPointId(chunkId: string): string {
    const hash = createHash("sha256")
        .update(chunkId)
        .digest("hex")
        .slice(0, 32);
    return `${hash.slice(0, 8)}-${hash.slice(8, 12)}-${hash.slice(12, 16)}-${hash.slice(16, 20)}-${hash.slice(20, 32)}`;
}

export async function saveChunkVector(
    chunk: DocumentChunk,
    validity: {
        validFrom: string;
        validUntil: string | null;
    }
): Promise<void> {
    const embedding = await embedDocument(chunk.text);
    await qdrant.upsert(COLLECTION_NAME, {
        wait: true,
        points: [
            {
                id: createPointId(chunk.chunkId),
                vector: embedding,
                payload: {
                    chunkId: chunk.chunkId,
                    documentId: chunk.documentId,
                    versionId: chunk.versionId,
                    chunkIndex: chunk.chunkIndex,
                    text: chunk.text,
                    validFrom: validity.validFrom,
                    validUntil: validity.validUntil
                },
            },
        ],
    });
}

// Keeps each Qdrant upsert request comfortably below its payload size limit.
const UPSERT_BATCH_SIZE = 64;

/** Embeds chunks in batches and upserts them into Qdrant. */
export async function saveChunkVectors(
    chunks: DocumentChunk[],
    validity: {
        validFrom: string;
        validUntil: string | null;
    }
): Promise<void> {
    if (chunks.length === 0) {
        return;
    }
    const embeddings = await embedDocuments(chunks.map((chunk) => chunk.text));

    for (let start = 0; start < chunks.length; start += UPSERT_BATCH_SIZE) {
        const batch = chunks.slice(start, start + UPSERT_BATCH_SIZE);
        await qdrant.upsert(COLLECTION_NAME, {
            wait: true,
            points: batch.map((chunk, offset) => ({
                id: createPointId(chunk.chunkId),
                vector: embeddings[start + offset],
                payload: {
                    chunkId: chunk.chunkId,
                    documentId: chunk.documentId,
                    versionId: chunk.versionId,
                    chunkIndex: chunk.chunkIndex,
                    text: chunk.text,
                    validFrom: validity.validFrom,
                    validUntil: validity.validUntil
                },
            })),
        });
    }
}

/** Removes the vectors for the given chunk IDs. Missing points are ignored by Qdrant. */
export async function deleteChunkVectors(chunkIds: string[]): Promise<void> {
    if (chunkIds.length === 0) {
        return;
    }
    await qdrant.delete(COLLECTION_NAME, {
        wait: true,
        points: chunkIds.map(createPointId),
    });
}

/**
 * Keeps the informational validUntil payload in step with PostgreSQL after a
 * version's validity changes. Retrieval filters dates in PostgreSQL, not here.
 */
export async function updateChunkValidUntil(chunkIds: string[], validUntil: string | null): Promise<void> {
    if (chunkIds.length === 0) {
        return;
    }
    const points = chunkIds.map(createPointId);
    if (validUntil === null) {
        // Qdrant drops keys set to null, so an open-ended version has no
        // validUntil key after an update (new uploads store an explicit null).
        await qdrant.deletePayload(COLLECTION_NAME, { wait: true, keys: ["validUntil"], points });
        return;
    }
    await qdrant.setPayload(COLLECTION_NAME, {
        wait: true,
        payload: { validUntil },
        points,
    });
}

export interface SearchCandidate {
    chunkId: string,
    score: number;
}

export async function searchSimilarChunks(
    query: string,
    limit: number = 10
): Promise<SearchCandidate[]> {
    const embedding = await embedQuery(query);

    const results = await qdrant.query(COLLECTION_NAME, {
        query: embedding,
        limit,
        with_payload: true,
        with_vector: false,
    });
    return results.points.flatMap((result) => {
        const chunkId = result.payload?.chunkId;

        if (typeof chunkId !== "string") {
            return [];
        }

        return [{
            chunkId,
            score: result.score,
        }];
    });
}