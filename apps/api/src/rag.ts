import { retrieveTemporalChunks } from "./retrieval/temporalRetrieval.js";
import type { RetrievedChunk } from "./retrieval/temporalRetrieval.js";
import { generateAnswer } from "./generation/answerGenerator.js";
import { buildCitations } from "./generation/citations.js";
import type { Citation } from "./generation/citations.js";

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
    /** Retrieved chunks numbered as the [n] markers in the answer. */
    citations: Citation[];
    /** Markers in the answer that match no retrieved chunk (should be empty). */
    unknownRefs: number[];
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
    const { citations, unknownRefs } = buildCitations(chunks, answer);
    if (unknownRefs.length > 0) {
        console.warn(`Answer cited unknown refs: ${unknownRefs.join(", ")}`);
    }
    return {
        question,
        targetDate,
        answer,
        retrievedChunks: chunks.length,
        sources: summarizeSources(chunks),
        citations,
        unknownRefs,
    };
}
