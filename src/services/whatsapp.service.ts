import axios from 'axios';
import { config } from '../config/env.js';
import type { Match } from './matching.engine.js';

// ──────────────────────────────────────────────
// Meta Cloud API endpoint
// Docs: https://developers.facebook.com/docs/whatsapp/cloud-api/messages/text-messages
// ──────────────────────────────────────────────

const META_API_VERSION = 'v22.0';

function getApiUrl(): string {
    return `https://graph.facebook.com/${META_API_VERSION}/${config.whatsappPhoneNumberId}/messages`;
}

// ──────────────────────────────────────────────
// Core: Send a text message via WhatsApp
// ──────────────────────────────────────────────

/**
 * Sends a WhatsApp text message via the Meta Cloud API.
 * Fire-and-forget: errors are logged but never thrown.
 */
export async function sendWhatsAppMessage(
    to: string,
    body: string,
): Promise<void> {
    if (!config.whatsappAccessToken || !config.whatsappPhoneNumberId) {
        console.warn('[WhatsApp] ⚠️  Missing WHATSAPP_ACCESS_TOKEN or WHATSAPP_PHONE_NUMBER_ID — skipping send');
        console.log(`[WhatsApp] Would have sent to +${to}:\n${body}`);
        return;
    }

    const payload = {
        messaging_product: 'whatsapp',
        recipient_type: 'individual',
        to,
        type: 'text',
        text: { preview_url: false, body },
    };

    try {
        console.log(`[WhatsApp] Sending message to +${to} (${body.length} chars)`);

        const response = await axios.post(getApiUrl(), payload, {
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${config.whatsappAccessToken}`,
            },
            timeout: 15_000,
        });

        console.log(`[WhatsApp] ✅ Sent — message_id: ${response.data?.messages?.[0]?.id ?? 'unknown'}`);
    } catch (error) {
        if (axios.isAxiosError(error)) {
            const errData = error.response?.data?.error;
            console.error(
                `[WhatsApp] ❌ Send failed: ${error.response?.status ?? 'NO_RESPONSE'} — ` +
                `${errData?.message ?? error.message} (code: ${errData?.code ?? 'unknown'})`
            );
        } else {
            console.error('[WhatsApp] Unexpected error:', (error as Error).message);
        }
        // Fire-and-forget — do NOT rethrow
    }
}

// ──────────────────────────────────────────────
// High-level: Send match alert
// ──────────────────────────────────────────────

/**
 * Sends a proactive match alert via WhatsApp.
 */
export async function sendMatchAlert(
    phone: string,
    incomingType: 'supply' | 'demand',
    matches: Match[],
): Promise<void> {
    if (matches.length === 0) return;

    const matchSummaries = matches.slice(0, 5).map((m, i) =>
        `${i + 1}. ${m.microMarketName} — ₹${m.amount.toLocaleString('en-IN')}/mo — *${m.score}% match*\n   _"${m.lifestyleSnippet}"_`
    ).join('\n\n');

    const direction = incomingType === 'supply'
        ? 'tenants looking in your area'
        : 'flats matching your requirements';

    const message = [
        `🏠 *PropelAI Match Alert*`,
        ``,
        `We found *${matches.length} ${direction}*:`,
        ``,
        matchSummaries,
        ``,
        `Reply *YES* to connect instantly.`,
    ].join('\n');

    await sendWhatsAppMessage(phone, message);
}
