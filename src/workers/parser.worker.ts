import { GoogleGenAI, Type } from '@google/genai';
import { config } from '../config/env.js';

const genai = new GoogleGenAI({ apiKey: config.googleGenaiApiKey });

const PARSER_MODEL = process.env['PARSER_MODEL'] || 'gemini-2.5-flash';

// ──────────────────────────────────────────────
// Output type for parsed listings
// ──────────────────────────────────────────────

export interface ParsedListing {
    record_type: 'supply' | 'demand';
    location: string;
    micro_market_name: string;
    price: number;
    bedrooms: number | null;
    property_type: string | null;
    available_from: string | null;
    move_in_deadline: string | null;
    tenant_type: string | null;
    lifestyle_description: string;
    structural_params: Record<string, unknown>;
}

// ──────────────────────────────────────────────
// JSON Schema for strict structured output
// ──────────────────────────────────────────────

const RESPONSE_SCHEMA = {
    type: Type.OBJECT,
    properties: {
        record_type: {
            type: Type.STRING,
            enum: ['supply', 'demand'],
            description: 'Whether this post is offering a flat (supply) or looking for one (demand)',
        },
        location: {
            type: Type.STRING,
            description: 'The raw location text mentioned in the post',
        },
        micro_market_name: {
            type: Type.STRING,
            description: 'Normalized micro-market name mapped to known NCR hubs: DLF Phase 1-5, Sector 43/44/56/57, Golf Course Road, Golf Course Extension Road, MG Road, Sohna Road, Cyber City, Huda City Centre, Nirvana Country, South City 1/2, Sushant Lok 1/2, Palam Vihar, Dwarka Expressway, Sector 82/83, Noida Sector 62/137, Greater Noida West, Indirapuram, Rajouri Garden, Saket. Use the closest match.',
        },
        price: {
            type: Type.NUMBER,
            description: 'Monthly rent amount in INR. Parse "45k" as 45000, "1.5L" as 150000.',
        },
        bedrooms: {
            type: Type.NUMBER,
            nullable: true,
            description: 'Number of bedrooms. Parse "3BHK" as 3, "studio" as 1.',
        },
        property_type: {
            type: Type.STRING,
            nullable: true,
            description: 'Type of property: "apartment", "villa", "studio", "pg", "room", "flat"',
        },
        available_from: {
            type: Type.STRING,
            nullable: true,
            description: 'ISO 8601 date (YYYY-MM-DD) when property becomes available. Infer from context.',
        },
        move_in_deadline: {
            type: Type.STRING,
            nullable: true,
            description: 'ISO 8601 date (YYYY-MM-DD) by when tenant needs to move in. Infer from context.',
        },
        tenant_type: {
            type: Type.STRING,
            nullable: true,
            description: 'Type of tenant: "family", "bachelor", "couple", "corporate", "student", "working_professional"',
        },
        lifestyle_description: {
            type: Type.STRING,
            description: 'A synthesized 2-3 sentence lifestyle summary capturing preferences, habits, amenity requirements, social style, and deal-breakers. This will be embedded for semantic matching.',
        },
        structural_params: {
            type: Type.OBJECT,
            properties: {
                furnished: { type: Type.STRING, nullable: true },
                parking: { type: Type.STRING, nullable: true },
                floor: { type: Type.STRING, nullable: true },
                pets_allowed: { type: Type.BOOLEAN, nullable: true },
                gym: { type: Type.BOOLEAN, nullable: true },
                power_backup: { type: Type.BOOLEAN, nullable: true },
                gated_community: { type: Type.BOOLEAN, nullable: true },
                balcony: { type: Type.BOOLEAN, nullable: true },
            },
            description: 'Structural and RWA parameters extracted from the listing',
        },
    },
    required: [
        'record_type',
        'location',
        'micro_market_name',
        'price',
        'lifestyle_description',
        'structural_params',
    ],
} as const;

// ──────────────────────────────────────────────
// System prompt for the parser
// ──────────────────────────────────────────────

const SYSTEM_PROMPT = `You are PropelAI's Listing Parser — a specialized agent that normalizes raw, messy rental posts from WhatsApp groups, Facebook Marketplace, and broker messages into structured data.

CONTEXT:
- You operate in the Gurgaon and Delhi NCR rental market (India).
- Prices are in INR. Common shorthand: "45k" = ₹45,000/month, "1.5L" = ₹1,50,000/month.
- "BHK" means Bedroom-Hall-Kitchen. "3BHK" = 3 bedrooms.
- Posts may be in Hinglish (Hindi + English mix). Parse meaning regardless of language.

RULES:
1. Determine record_type: If someone is OFFERING a flat/room → "supply". If someone is LOOKING for one → "demand".
2. Map the location to the closest known micro-market name from the NCR hub list.
3. Extract price as a numeric value in INR.
4. Synthesize a rich lifestyle_description that captures the VIBE — not just facts. Include preferences around noise, work-from-home needs, social habits, pet policies, dietary preferences, and community fit.
5. Parse structural_params from any mentions of furnishing, parking, floor, gym, power backup, gated community, balcony, or pet policy.
6. For dates, infer from context ("available immediately" → today, "from July" → first of July current year, "next month" → first of next month).
7. If information is missing, use null — never hallucinate data.`;

// ──────────────────────────────────────────────
// Core parser function
// ──────────────────────────────────────────────

/**
 * Parses a raw, unstructured rental post into a normalized structured listing
 * using Gemini 2.5 Flash with strict JSON schema enforcement.
 */
export async function parseRawPost(rawText: string): Promise<ParsedListing> {
    if (!rawText || rawText.trim().length === 0) {
        throw new Error('[Parser] Cannot parse empty text');
    }

    console.log(`[Parser] Processing: "${rawText.slice(0, 80)}..."`);

    try {
        const response = await genai.models.generateContent({
            model: PARSER_MODEL,
            contents: rawText.trim(),
            config: {
                systemInstruction: SYSTEM_PROMPT,
                responseMimeType: 'application/json',
                responseSchema: RESPONSE_SCHEMA,
                temperature: 0.1,  // Low temperature for deterministic parsing
            },
        });

        const text = response.text;
        if (!text) {
            throw new Error('Empty response from Gemini');
        }

        const parsed: ParsedListing = JSON.parse(text);

        console.log(`[Parser] Resolved: type=${parsed.record_type}, market=${parsed.micro_market_name}, price=₹${parsed.price}`);
        return parsed;
    } catch (error) {
        console.error('[Parser] Parsing failed:', (error as Error).message);
        throw error;
    }
}
