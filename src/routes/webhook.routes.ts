import { Router } from 'express';
import type { Request, Response } from 'express';
import { config } from '../config/env.js';
import { parseRawPost } from '../workers/parser.worker.js';
import { generateEmbedding } from '../services/embedding.service.js';
import { query } from '../config/database.js';
import { findMatchesForSupply, findMatchesForDemand } from '../services/matching.engine.js';
import { sendWhatsAppMessage } from '../services/whatsapp.service.js';

// ──────────────────────────────────────────────
// Types for Meta Cloud API webhook payloads
// ──────────────────────────────────────────────

interface WhatsAppMessage {
    from: string;        // sender phone number (e.g. "919876543210")
    id: string;          // message ID
    timestamp: string;
    type: 'text' | 'image' | 'audio' | 'document' | 'location' | 'contacts' | 'interactive' | 'button' | 'reaction';
    text?: { body: string };
}

interface WebhookEntry {
    id: string;
    changes: Array<{
        value: {
            messaging_product: string;
            metadata: {
                display_phone_number: string;
                phone_number_id: string;
            };
            contacts?: Array<{ profile: { name: string }; wa_id: string }>;
            messages?: WhatsAppMessage[];
            statuses?: unknown[];
        };
        field: string;
    }>;
}

interface WebhookPayload {
    object: string;
    entry: WebhookEntry[];
}

// ──────────────────────────────────────────────
// Router
// ──────────────────────────────────────────────

const router = Router();

// ──────────────────────────────────────────────
// GET /webhook — Meta verification challenge
// Meta sends this when you first register the webhook URL.
// ──────────────────────────────────────────────

router.get('/webhook', (req: Request, res: Response) => {
    const mode = req.query['hub.mode'] as string | undefined;
    const token = req.query['hub.verify_token'] as string | undefined;
    const challenge = req.query['hub.challenge'] as string | undefined;

    if (mode === 'subscribe' && token === config.webhookVerifyToken) {
        console.log('[Webhook] ✅ Verification successful');
        res.status(200).send(challenge);
    } else {
        console.warn('[Webhook] ❌ Verification failed — token mismatch');
        res.status(403).send('Forbidden');
    }
});

// ──────────────────────────────────────────────
// POST /webhook — Incoming WhatsApp messages
// ──────────────────────────────────────────────

router.post('/webhook', async (req: Request, res: Response) => {
    // Always respond 200 immediately — Meta retries on non-2xx
    res.sendStatus(200);

    try {
        const payload = req.body as WebhookPayload;

        if (payload.object !== 'whatsapp_business_account') return;

        for (const entry of payload.entry) {
            for (const change of entry.changes) {
                const messages = change.value.messages;
                if (!messages || messages.length === 0) continue;

                for (const message of messages) {
                    // Only process text messages for now
                    if (message.type !== 'text' || !message.text?.body) {
                        console.log(`[Webhook] Skipping non-text message type: ${message.type}`);
                        continue;
                    }

                    const phone = message.from;
                    const text = message.text.body.trim();

                    console.log(`\n${'═'.repeat(60)}`);
                    console.log(`[Webhook] 📱 Incoming from +${phone}`);
                    console.log(`[Webhook] Message: "${text.slice(0, 100)}${text.length > 100 ? '...' : ''}"`);
                    console.log(`${'═'.repeat(60)}`);

                    // Handle simple commands
                    if (text.toLowerCase() === 'hi' || text.toLowerCase() === 'hello') {
                        await sendWhatsAppMessage(
                            phone,
                            `🏠 *Welcome to PropelAI!*\n\n` +
                            `I'm your AI rental assistant for Gurgaon & Delhi NCR.\n\n` +
                            `Just send me your rental listing or requirement in natural language. For example:\n\n` +
                            `📋 *If you have a flat:*\n` +
                            `"3BHK in DLF Phase 5, 45k rent, semi-furnished, available from July"\n\n` +
                            `🔍 *If you need a flat:*\n` +
                            `"Looking for 2BHK near Golf Course Road, budget 35k, bachelor friendly, need gym"\n\n` +
                            `I'll find the best matches instantly! ⚡`
                        );
                        continue;
                    }

                    // Process through the full pipeline
                    await processIncomingMessage(phone, text);
                }
            }
        }
    } catch (error) {
        // Never crash on webhook errors — log and move on
        console.error('[Webhook] Processing error:', (error as Error).message);
        console.error((error as Error).stack);
    }
});

// ──────────────────────────────────────────────
// Pipeline: Parse → Embed → Store → Match → Alert
// ──────────────────────────────────────────────

async function processIncomingMessage(phone: string, text: string): Promise<void> {
    try {
        // Step 1: Parse with Gemini
        console.log('[Pipeline] Step 1/5: Parsing raw text...');
        const parsed = await parseRawPost(text);

        // Step 2: Generate embedding
        console.log('[Pipeline] Step 2/5: Computing lifestyle embedding...');
        const embedding = await generateEmbedding(parsed.lifestyle_description);
        const embeddingLiteral = `[${embedding.join(',')}]`;

        // Step 3: Resolve micro-market
        console.log('[Pipeline] Step 3/5: Resolving micro-market...');
        const marketResult = await query<{ id: number }>(
            `SELECT id FROM micro_markets WHERE LOWER(name) = LOWER($1) LIMIT 1`,
            [parsed.micro_market_name],
        );

        let microMarketId: number | null = null;
        if (marketResult.rows.length > 0) {
            microMarketId = marketResult.rows[0].id;
        } else {
            const fuzzyResult = await query<{ id: number }>(
                `SELECT id FROM micro_markets WHERE LOWER(name) LIKE LOWER($1) LIMIT 1`,
                [`%${parsed.micro_market_name}%`],
            );
            microMarketId = fuzzyResult.rows[0]?.id ?? null;

            if (!microMarketId) {
                console.warn(`[Pipeline] Unknown micro-market: "${parsed.micro_market_name}" — inserting dynamically`);
                const insertResult = await query<{ id: number }>(
                    `INSERT INTO micro_markets (name) VALUES ($1) ON CONFLICT (name) DO UPDATE SET name = EXCLUDED.name RETURNING id`,
                    [parsed.micro_market_name],
                );
                microMarketId = insertResult.rows[0].id;
            }
        }

        // Step 4: Persist to database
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
                    phone, text, microMarketId, parsed.price, parsed.available_from,
                    parsed.property_type, parsed.bedrooms, JSON.stringify(parsed.structural_params),
                    parsed.lifestyle_description, embeddingLiteral,
                ],
            );
            nodeId = result.rows[0].id;
        } else {
            const targetMarketIds = microMarketId ? [microMarketId] : [];
            const result = await query<{ id: string }>(
                `INSERT INTO demand_nodes
                    (phone, raw_text, target_micro_markets, max_budget,
                     move_in_deadline, tenant_type,
                     lifestyle_description, lifestyle_embedding)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
                 RETURNING id`,
                [
                    phone, text, targetMarketIds, parsed.price,
                    parsed.move_in_deadline, parsed.tenant_type,
                    parsed.lifestyle_description, embeddingLiteral,
                ],
            );
            nodeId = result.rows[0].id;
        }

        console.log(`[Pipeline] Persisted ${parsed.record_type} node: ${nodeId}`);

        // Step 5: Match and alert
        console.log('[Pipeline] Step 5/5: Running matching engine...');
        const matches = parsed.record_type === 'supply'
            ? await findMatchesForSupply(nodeId)
            : await findMatchesForDemand(nodeId);

        console.log(`[Pipeline] Found ${matches.length} match(es) above threshold`);

        // Build confirmation message
        const typeEmoji = parsed.record_type === 'supply' ? '📋' : '🔍';
        const typeLabel = parsed.record_type === 'supply' ? 'Listing' : 'Requirement';
        let confirmationMsg =
            `${typeEmoji} *${typeLabel} Registered!*\n\n` +
            `📍 ${parsed.micro_market_name}\n` +
            `💰 ₹${parsed.price.toLocaleString('en-IN')}/mo\n` +
            `🏠 ${parsed.property_type || 'Not specified'}\n`;

        if (matches.length > 0) {
            const matchLines = matches.slice(0, 5).map((m, i) =>
                `${i + 1}. ${m.microMarketName} — ₹${m.amount.toLocaleString('en-IN')}/mo — *${m.score}% match*`
            ).join('\n');

            confirmationMsg +=
                `\n🎯 *${matches.length} Match${matches.length > 1 ? 'es' : ''} Found!*\n\n` +
                `${matchLines}\n\n` +
                `Reply *YES* to connect with them instantly.`;
        } else {
            confirmationMsg +=
                `\n📡 No matches yet — we'll alert you the moment someone fits!\n` +
                `Your profile is *live* and matching in real-time.`;
        }

        await sendWhatsAppMessage(phone, confirmationMsg);
    } catch (error) {
        console.error(`[Pipeline] Failed for +${phone}:`, (error as Error).message);

        // Send error feedback to user
        await sendWhatsAppMessage(
            phone,
            `⚠️ Sorry, I couldn't process that message right now. Please try again in a moment.\n\n` +
            `Make sure your message describes a rental listing or requirement.`
        );
    }
}

export default router;
