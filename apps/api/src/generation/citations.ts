/**
 * Numbered citations for generated answers.
 *
 * Retrieved chunks are numbered 1..n in the order they are sent to the model.
 * The model cites them inline as [n]. This module turns the chunks into
 * citation records and checks which refs the answer actually used.
 */

export interface CitableChunk {
    chunkId: string;
    documentId: string;
    versionId: string;
    title: string;
    source: string;
    validFrom: string;
    validUntil: string | null;
    text: string;
    score: number;
}

export interface Citation {
    /** The [n] marker number used in the answer. */
    ref: number;
    chunkId: string;
    documentId: string;
    versionId: string;
    title: string;
    source: string;
    validFrom: string;
    validUntil: string | null;
    /** The chunk text the model saw. */
    text: string;
    score: number;
    /** True when the answer contains this ref's marker. */
    cited: boolean;
}

export interface CitationReport {
    citations: Citation[];
    /** Markers in the answer that do not match any supplied chunk. */
    unknownRefs: number[];
}

// Matches [1], [2], and grouped markers such as [1, 3] or [1][2].
const MARKER_PATTERN = /\[(\d+(?:\s*,\s*\d+)*)\]/g;

/** Returns the distinct ref numbers cited in the text, in order of first use. */
export function extractRefs(text: string): number[] {
    const refs: number[] = [];
    for (const match of text.matchAll(MARKER_PATTERN)) {
        for (const part of match[1].split(",")) {
            const ref = Number(part.trim());
            if (Number.isInteger(ref) && ref > 0 && !refs.includes(ref)) {
                refs.push(ref);
            }
        }
    }
    return refs;
}

export function buildCitations(chunks: CitableChunk[], answer: string): CitationReport {
    const used = new Set(extractRefs(answer));
    const citations = chunks.map((chunk, index) => ({
        ref: index + 1,
        chunkId: chunk.chunkId,
        documentId: chunk.documentId,
        versionId: chunk.versionId,
        title: chunk.title,
        source: chunk.source,
        validFrom: chunk.validFrom,
        validUntil: chunk.validUntil,
        text: chunk.text,
        score: chunk.score,
        cited: used.has(index + 1),
    }));
    const unknownRefs = [...used].filter((ref) => ref > chunks.length);
    return { citations, unknownRefs };
}
