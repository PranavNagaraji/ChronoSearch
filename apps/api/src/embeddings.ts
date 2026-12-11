import "dotenv/config";
import { GoogleGenAI } from "@google/genai";

const apiKey = process.env.GEMINI_API_KEY;

if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured");
}

const googleAI = new GoogleGenAI({ apiKey });

const EMBEDDING_MODEL = process.env.EMBEDDING_MODEL ?? "gemini-embedding-001";
const EMBEDDING_DIMENSIONS = 768;

export async function embedDocument(text: string): Promise<number[]> {
    const response = await googleAI.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: text,
        config: {
            taskType: "RETRIEVAL_DOCUMENT",
            outputDimensionality: EMBEDDING_DIMENSIONS,
        },
    });

    const embedding = response.embeddings?.[0]?.values;

    if (!embedding) {
        throw new Error("Google returned no document embedding");
    }

    return embedding;
}

// Gemini accepts at most 100 inputs per embedding request.
const EMBEDDING_BATCH_SIZE = 100;

/** Embeds many document chunks, one request per batch of up to 100 texts. */
export async function embedDocuments(texts: string[]): Promise<number[][]> {
    const embeddings: number[][] = [];

    for (let start = 0; start < texts.length; start += EMBEDDING_BATCH_SIZE) {
        const batch = texts.slice(start, start + EMBEDDING_BATCH_SIZE);
        const response = await googleAI.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: batch,
            config: {
                taskType: "RETRIEVAL_DOCUMENT",
                outputDimensionality: EMBEDDING_DIMENSIONS,
            },
        });

        const values = response.embeddings?.map((embedding) => embedding.values);
        if (
            !values ||
            values.length !== batch.length ||
            values.some((vector) => !vector || vector.length === 0)
        ) {
            throw new Error("Google returned an incomplete batch of document embeddings");
        }
        embeddings.push(...(values as number[][]));
    }

    return embeddings;
}

export async function embedQuery(query: string): Promise<number[]> {
    const response = await googleAI.models.embedContent({
        model: EMBEDDING_MODEL,
        contents: query,
        config: {
            taskType: "RETRIEVAL_QUERY",
            outputDimensionality: EMBEDDING_DIMENSIONS,
        },
    });

    const embedding = response.embeddings?.[0]?.values;

    if (!embedding) {
        throw new Error("Google returned no query embedding");
    }

    return embedding;
}
