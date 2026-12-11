import { retrieveTemporalChunks } from "./retrieval/temporalRetrieval.js";
import type { RetrievedChunk } from "./retrieval/temporalRetrieval.js";
import { generateAnswer } from "./generation/answerGenerator.js";

/** One document version that supplied evidence for an answer. */
export interface AnswerSource {
    documentId: string;
    versionId: string;
    title: string;
    source: string;
    validFrom: string;
    validUntil: string | null;
    /** Highest similarity score among this version's retrieved chunks. */
    score: number;
    chunkCount: number;
}

export interface RagResponse {
    question: string;
    targetDate: string;
    answer: string;
    retrievedChunks: number;
    sources: AnswerSource[];
}

/** Groups retrieved chunks by document version, best score first. */
export function summarizeSources(chunks: RetrievedChunk[]): AnswerSource[] {
    const sources = new Map<string, AnswerSource>();
    for (const chunk of chunks) {
        const key = JSON.stringify([chunk.documentId, chunk.versionId]);
        const existing = sources.get(key);
        if (existing) {
            existing.chunkCount++;
            existing.score = Math.max(existing.score, chunk.score);
        } else {
            sources.set(key, {
                documentId: chunk.documentId,
                versionId: chunk.versionId,
                title: chunk.title,
                source: chunk.source,
                validFrom: chunk.validFrom,
                validUntil: chunk.validUntil,
                score: chunk.score,
                chunkCount: 1,
            });
        }
    }
    return [...sources.values()].sort((a, b) => b.score - a.score);
}

export async function answerQuestion(
    question: string,
    targetDate: string
): Promise<RagResponse> {
    const chunks = await retrieveTemporalChunks(
        question,
        targetDate
    );
    const answer = await generateAnswer(
        question,
        targetDate,
        chunks,
    );
    return {
        question,
        targetDate,
        answer,
        retrievedChunks: chunks.length,
        sources: summarizeSources(chunks),
    };
}
