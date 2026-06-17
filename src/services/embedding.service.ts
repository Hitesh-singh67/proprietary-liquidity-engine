import { GoogleGenAI } from '@google/genai';
import { config } from '../config/env.js';

const genai = new GoogleGenAI({ apiKey: config.googleGenaiApiKey });

const EMBEDDING_MODEL = 'text-embedding-004';
const EMBEDDING_DIMENSIONS = 1536;

/**
 * Generates a 1536-dimension embedding vector from unstructured text.
 * Uses Google's text-embedding-004 model via the @google/genai SDK.
 *
 * @param text - Free-form text (lifestyle descriptions, tenant profiles, etc.)
 * @returns A 1536-dimension number array suitable for pgvector storage
 */
export async function generateEmbedding(text: string): Promise<number[]> {
    if (!text || text.trim().length === 0) {
        console.warn('[Embedding] Empty text provided — returning zero vector');
        return new Array(EMBEDDING_DIMENSIONS).fill(0);
    }

    try {
        const response = await genai.models.embedContent({
            model: EMBEDDING_MODEL,
            contents: text.trim(),
            config: {
                outputDimensionality: EMBEDDING_DIMENSIONS,
            },
        });

        const embedding = response.embeddings?.[0]?.values;

        if (!embedding || embedding.length !== EMBEDDING_DIMENSIONS) {
            throw new Error(
                `Unexpected embedding dimensions: got ${embedding?.length ?? 0}, expected ${EMBEDDING_DIMENSIONS}`
            );
        }

        console.log(`[Embedding] Generated ${EMBEDDING_DIMENSIONS}-dim vector for ${text.slice(0, 60)}...`);
        return embedding;
    } catch (error) {
        console.error('[Embedding] Generation failed:', (error as Error).message);
        throw error;
    }
}
