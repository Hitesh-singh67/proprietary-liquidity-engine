import { query } from '../config/database.js';

// ──────────────────────────────────────────────
// Types
// ──────────────────────────────────────────────

export interface Match {
    nodeId: string;
    phone: string | null;
    score: number;
    microMarketName: string;
    /** rent_amount for supply matches, max_budget for demand matches */
    amount: number;
    lifestyleSnippet: string;
}

const MATCH_THRESHOLD = 0.80;

// ──────────────────────────────────────────────
// Find demand-side matches for a supply node
// ──────────────────────────────────────────────

/**
 * Given a newly persisted supply node, find all demand nodes that:
 * 1. Can afford the rent (max_budget >= rent_amount)
 * 2. Need a flat by or after the availability date
 * 3. Are targeting the same micro-market
 * 4. Have lifestyle compatibility above the threshold
 *
 * Returns matches sorted by compatibility score descending.
 */
export async function findMatchesForSupply(supplyId: string): Promise<Match[]> {
    const sql = `
        SELECT
            d.id                                              AS node_id,
            d.phone,
            d.max_budget                                      AS amount,
            d.lifestyle_description                           AS lifestyle_snippet,
            mm.name                                           AS micro_market_name,
            1 - (s.lifestyle_embedding <=> d.lifestyle_embedding) AS score
        FROM supply_nodes s
        CROSS JOIN demand_nodes d
        JOIN micro_markets mm ON mm.id = s.micro_market_id
        WHERE
            s.id = $1
            AND s.lifestyle_embedding IS NOT NULL
            AND d.lifestyle_embedding IS NOT NULL
            AND d.max_budget >= s.rent_amount
            AND (d.move_in_deadline IS NULL OR d.move_in_deadline >= s.available_from)
            AND s.micro_market_id = ANY(d.target_micro_markets)
            AND 1 - (s.lifestyle_embedding <=> d.lifestyle_embedding) >= $2
        ORDER BY score DESC
        LIMIT 20;
    `;

    const result = await query<{
        node_id: string;
        phone: string | null;
        amount: string;
        lifestyle_snippet: string;
        micro_market_name: string;
        score: number;
    }>(sql, [supplyId, MATCH_THRESHOLD]);

    return result.rows.map((row) => ({
        nodeId: row.node_id,
        phone: row.phone,
        score: Math.round(row.score * 10_000) / 100,  // e.g. 0.8734 → 87.34
        microMarketName: row.micro_market_name,
        amount: parseFloat(row.amount),
        lifestyleSnippet: row.lifestyle_snippet?.slice(0, 120) ?? '',
    }));
}

// ──────────────────────────────────────────────
// Find supply-side matches for a demand node
// ──────────────────────────────────────────────

/**
 * Given a newly persisted demand node, find all supply nodes that:
 * 1. Are within budget
 * 2. Are available before the move-in deadline
 * 3. Are in a targeted micro-market
 * 4. Have lifestyle compatibility above the threshold
 */
export async function findMatchesForDemand(demandId: string): Promise<Match[]> {
    const sql = `
        SELECT
            s.id                                              AS node_id,
            s.phone,
            s.rent_amount                                     AS amount,
            s.lifestyle_description                           AS lifestyle_snippet,
            mm.name                                           AS micro_market_name,
            1 - (s.lifestyle_embedding <=> d.lifestyle_embedding) AS score
        FROM demand_nodes d
        CROSS JOIN supply_nodes s
        JOIN micro_markets mm ON mm.id = s.micro_market_id
        WHERE
            d.id = $1
            AND d.lifestyle_embedding IS NOT NULL
            AND s.lifestyle_embedding IS NOT NULL
            AND d.max_budget >= s.rent_amount
            AND (d.move_in_deadline IS NULL OR d.move_in_deadline >= s.available_from)
            AND s.micro_market_id = ANY(d.target_micro_markets)
            AND 1 - (s.lifestyle_embedding <=> d.lifestyle_embedding) >= $2
        ORDER BY score DESC
        LIMIT 20;
    `;

    const result = await query<{
        node_id: string;
        phone: string | null;
        amount: string;
        lifestyle_snippet: string;
        micro_market_name: string;
        score: number;
    }>(sql, [demandId, MATCH_THRESHOLD]);

    return result.rows.map((row) => ({
        nodeId: row.node_id,
        phone: row.phone,
        score: Math.round(row.score * 10_000) / 100,
        microMarketName: row.micro_market_name,
        amount: parseFloat(row.amount),
        lifestyleSnippet: row.lifestyle_snippet?.slice(0, 120) ?? '',
    }));
}

export { MATCH_THRESHOLD };
