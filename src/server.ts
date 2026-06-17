import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { config } from './config/env.js';
import { query, closePool, getPool } from './config/database.js';
import { parseRawPost } from './workers/parser.worker.js';
import { generateEmbedding } from './services/embedding.service.js';
import { findMatchesForSupply, findMatchesForDemand } from './services/matching.engine.js';
import { sendMatchAlert } from './services/whatsapp.service.js';
import webhookRoutes from './routes/webhook.routes.js';

// ──────────────────────────────────────────────
// Database connectivity state
// ──────────────────────────────────────────────

let dbConnected = false;

async function checkDatabaseConnection(): Promise<void> {
    try {
        const pool = getPool();
        await pool.query('SELECT 1');
        dbConnected = true;
        console.log('[PropelAI DB] ✅ Connection verified');
    } catch (error) {
        dbConnected = false;
        console.warn(`[PropelAI DB] ⚠️  Database not reachable: ${(error as Error).message}`);
        console.warn('[PropelAI DB] Server will start in PARSE-ONLY mode. Use POST /api/parse to test AI pipeline.');
    }
}

// ──────────────────────────────────────────────
// Express Application
// ──────────────────────────────────────────────

const app = express();
app.use(express.json({ limit: '1mb' }));

// Mount WhatsApp webhook routes
app.use(webhookRoutes);

// ──────────────────────────────────────────────
// Health Check
// ──────────────────────────────────────────────

app.get('/health', (_req: Request, res: Response) => {
    res.json({
        status: 'ok',
        service: 'propelai-liquidity-engine',
        database: dbConnected ? 'connected' : 'disconnected',
        mode: dbConnected ? 'full' : 'parse-only',
        timestamp: new Date().toISOString(),
        uptime: process.uptime(),
    });
});

// ──────────────────────────────────────────────
// POST /api/parse — Dry-run: AI parsing only (no DB required)
// ──────────────────────────────────────────────

app.post('/api/parse', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { text } = req.body as { text?: string };

        if (!text || typeof text !== 'string' || text.trim().length === 0) {
            res.status(400).json({ error: 'Missing or empty "text" field' });
            return;
        }

        console.log(`\n[Parse Dry-Run] Processing: "${text.slice(0, 80)}..."`);

        // Step 1: Parse with Gemini
        const parsed = await parseRawPost(text);

        // Step 2: Generate embedding
        const embedding = await generateEmbedding(parsed.lifestyle_description);

        res.json({
            parsed,
            embedding_dimensions: embedding.length,
            embedding_preview: embedding.slice(0, 5),
            database_required: 'Connect PostgreSQL+pgvector to use POST /api/ingest for full pipeline',
        });
    } catch (error) {
        next(error);
    }
});

// ──────────────────────────────────────────────
// POST /api/ingest — Core ingestion pipeline
// ──────────────────────────────────────────────

app.post('/api/ingest', async (req: Request, res: Response, next: NextFunction) => {
    try {
        const { text, phone } = req.body as { text?: string; phone?: string };

        // ── Validation ──
        if (!text || typeof text !== 'string' || text.trim().length === 0) {
            res.status(400).json({ error: 'Missing or empty "text" field in request body' });
            return;
        }

        if (!dbConnected) {
            res.status(503).json({
                error: 'Database not connected',
                hint: 'Use POST /api/parse for AI-only dry-run, or connect PostgreSQL and restart',
            });
            return;
        }

        const phoneNumber = phone?.trim() || 'unknown';
        console.log(`\n${'═'.repeat(60)}`);
        console.log(`[Ingest] New post from ${phoneNumber}`);
        console.log(`[Ingest] Raw text: "${text.slice(0, 100)}..."`);
        console.log(`${'═'.repeat(60)}`);

        // ── Step 1: Parse raw text via Gemini ──
        console.log('\n[Pipeline] Step 1/5: Parsing raw text...');
        const parsed = await parseRawPost(text);

        // ── Step 2: Generate lifestyle embedding ──
        console.log('[Pipeline] Step 2/5: Computing lifestyle embedding...');
        const embedding = await generateEmbedding(parsed.lifestyle_description);
        const embeddingLiteral = `[${embedding.join(',')}]`;

        // ── Step 3: Resolve micro-market ──
        console.log('[Pipeline] Step 3/5: Resolving micro-market...');
        const marketResult = await query<{ id: number }>(
            `SELECT id FROM micro_markets WHERE LOWER(name) = LOWER($1) LIMIT 1`,
            [parsed.micro_market_name],
        );

        let microMarketId: number | null = null;
        if (marketResult.rows.length > 0) {
            microMarketId = marketResult.rows[0].id;
        } else {
            // Fuzzy fallback: partial match
            const fuzzyResult = await query<{ id: number }>(
                `SELECT id FROM micro_markets WHERE LOWER(name) LIKE LOWER($1) LIMIT 1`,
                [`%${parsed.micro_market_name}%`],
            );
            microMarketId = fuzzyResult.rows[0]?.id ?? null;

            if (!microMarketId) {
                console.warn(`[Ingest] Unknown micro-market: "${parsed.micro_market_name}" — inserting dynamically`);
                const insertResult = await query<{ id: number }>(
                    `INSERT INTO micro_markets (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
                    [parsed.micro_market_name],
                );
                microMarketId = insertResult.rows[0].id;
            }
        }

        // ── Step 4: Persist to the appropriate node table ──
        console.log('[Pipeline] Step 4/5: Persisting to database...');
        let nodeId: string;

        if (parsed.record_type === 'supply') {
            const result = await query<{ id: string }>(
                `INSERT INTO supply_nodes
                    (phone, raw_text, micro_market_id, rent_amount, available_from,
                     property_type, bedrooms, structural_params,
                     lifestyle_description, lifestyle_embedding)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
                 RETURNING id`,
                [
                    phoneNumber,
                    text,
                    microMarketId,
                    parsed.price,
                    parsed.available_from,
                    parsed.property_type,
                    parsed.bedrooms,
                    JSON.stringify(parsed.structural_params),
                    parsed.lifestyle_description,
                    embeddingLiteral,
                ],
            );
            nodeId = result.rows[0].id;
        } else {
            // Demand node — resolve target micro-market IDs array
            const targetMarketIds = microMarketId ? [microMarketId] : [];
            const result = await query<{ id: string }>(
                `INSERT INTO demand_nodes
                    (phone, raw_text, target_micro_markets, max_budget,
                     move_in_deadline, tenant_type,
                     lifestyle_description, lifestyle_embedding)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 RETURNING id`,
                [
                    phoneNumber,
                    text,
                    targetMarketIds,
                    parsed.price,
                    parsed.move_in_deadline,
                    parsed.tenant_type,
                    parsed.lifestyle_description,
                    embeddingLiteral,
                ],
            );
            nodeId = result.rows[0].id;
        }

        console.log(`[Ingest] Persisted ${parsed.record_type} node: ${nodeId}`);

        // ── Step 5: Run matching engine & fire alerts ──
        console.log('[Pipeline] Step 5/5: Running matching engine...');
        const matches = parsed.record_type === 'supply'
            ? await findMatchesForSupply(nodeId)
            : await findMatchesForDemand(nodeId);

        console.log(`[Matching] Found ${matches.length} match(es) above threshold`);

        // Fire WhatsApp alerts for high-intent matches
        if (matches.length > 0 && phoneNumber !== 'unknown') {
            await sendMatchAlert(phoneNumber, parsed.record_type, matches);
        }

        // ── Response ──
        res.status(201).json({
            id: nodeId,
            type: parsed.record_type,
            micro_market: parsed.micro_market_name,
            price: parsed.price,
            lifestyle_summary: parsed.lifestyle_description,
            matches: matches.map((m) => ({
                id: m.nodeId,
                score: m.score,
                micro_market: m.microMarketName,
                amount: m.amount,
            })),
            match_count: matches.length,
            alerts_sent: matches.length > 0 && phoneNumber !== 'unknown',
        });
    } catch (error) {
        next(error);
    }
});

// ──────────────────────────────────────────────
// Error handling middleware
// ──────────────────────────────────────────────

app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error(`[Server] Unhandled error: ${err.message}`);
    console.error(err.stack);
    res.status(500).json({
        error: 'Internal server error',
        message: config.nodeEnv === 'development' ? err.message : undefined,
    });
});

// ──────────────────────────────────────────────
// Server startup
// ──────────────────────────────────────────────

const server = app.listen(config.port, async () => {
    // Check DB connectivity (non-blocking — server starts regardless)
    await checkDatabaseConnection();

    const whatsappStatus = config.whatsappAccessToken && config.whatsappPhoneNumberId
        ? '✅ Connected'
        : '⚠️  Not configured';

    console.log(`\n${'═'.repeat(60)}`);
    console.log(`  🏠 PropelAI Liquidity Engine`);
    console.log(`  ├─ Status:    ONLINE`);
    console.log(`  ├─ Port:      ${config.port}`);
    console.log(`  ├─ Env:       ${config.nodeEnv}`);
    console.log(`  ├─ DB:        ${dbConnected ? '✅ Connected' : '⚠️  Disconnected (parse-only mode)'}`);
    console.log(`  ├─ WhatsApp:  ${whatsappStatus}`);
    console.log(`  ├─ Health:    http://localhost:${config.port}/health`);
    console.log(`  ├─ Webhook:   http://localhost:${config.port}/webhook`);
    console.log(`  └─ Parse:     http://localhost:${config.port}/api/parse`);
    console.log(`${'═'.repeat(60)}\n`);
});

// ──────────────────────────────────────────────
// Graceful shutdown
// ──────────────────────────────────────────────

async function shutdown(signal: string): Promise<void> {
    console.log(`\n[Server] ${signal} received — shutting down gracefully...`);
    server.close(async () => {
        await closePool();
        console.log('[Server] Shutdown complete');
        process.exit(0);
    });

    // Force exit after 10s
    setTimeout(() => {
        console.error('[Server] Forced shutdown after timeout');
        process.exit(1);
    }, 10_000);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
