/**
 * PropelAI — End-to-End Ingestion Test Script
 *
 * Simulates a live data ingestion sequence by sending two sequential
 * POST requests: one supply listing and one demand listing.
 *
 * Usage:  npm run test:ingest
 * Prereq: Server must be running (npm run dev) and DB initialised.
 */

const BASE_URL = process.env['BASE_URL'] || 'http://localhost:3000';

interface IngestResponse {
    id: string;
    type: 'supply' | 'demand';
    micro_market: string;
    price: number;
    lifestyle_summary: string;
    matches: Array<{
        id: string;
        score: number;
        micro_market: string;
        amount: number;
    }>;
    match_count: number;
    alerts_sent: boolean;
}

async function postIngest(text: string, phone: string): Promise<IngestResponse> {
    console.log(`\n${'─'.repeat(60)}`);
    console.log(`📤 Sending ingestion request...`);
    console.log(`   Phone: ${phone}`);
    console.log(`   Text:  "${text.slice(0, 80)}..."`);
    console.log(`${'─'.repeat(60)}`);

    const response = await fetch(`${BASE_URL}/api/ingest`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ text, phone }),
    });

    if (!response.ok) {
        const errorBody = await response.text();
        throw new Error(`HTTP ${response.status}: ${errorBody}`);
    }

    const data = (await response.json()) as IngestResponse;
    return data;
}

function printResult(label: string, result: IngestResponse): void {
    console.log(`\n✅ ${label} Result:`);
    console.log(`   ID:          ${result.id}`);
    console.log(`   Type:        ${result.type}`);
    console.log(`   Market:      ${result.micro_market}`);
    console.log(`   Price:       ₹${result.price?.toLocaleString('en-IN')}/mo`);
    console.log(`   Lifestyle:   "${result.lifestyle_summary?.slice(0, 100)}..."`);
    console.log(`   Matches:     ${result.match_count}`);
    console.log(`   Alerts Sent: ${result.alerts_sent}`);

    if (result.matches.length > 0) {
        console.log(`\n   📊 Match Details:`);
        for (const match of result.matches) {
            console.log(`      • ${match.micro_market} — ₹${match.amount.toLocaleString('en-IN')}/mo — Score: ${match.score}%`);
        }
    }
}

async function main(): Promise<void> {
    console.log('═'.repeat(60));
    console.log('  🧪 PropelAI Ingestion Test Suite');
    console.log('═'.repeat(60));

    // Check server health first
    try {
        const healthRes = await fetch(`${BASE_URL}/health`);
        const health = await healthRes.json();
        console.log(`\n🟢 Server health: ${JSON.stringify(health)}`);
    } catch {
        console.error(`\n🔴 Server not reachable at ${BASE_URL}`);
        console.error('   Make sure the server is running: npm run dev');
        process.exit(1);
    }

    // ── Test 1: Supply Listing ──
    const supplyText = `
        3BHK available in DLF Phase 3, Gurgaon. Semi-furnished flat on 12th floor
        with balcony. Rent 45k/month, available from July 1st. Pet-friendly society,
        gym and swimming pool in complex. Power backup available. Prefer working
        professionals or small families. No bachelor groups please. Car parking included.
        Gated community with 24/7 security. Good for WFH — very quiet floors.
    `;

    const supplyResult = await postIngest(supplyText.trim(), '+91-9876543210');
    printResult('SUPPLY', supplyResult);

    // Small delay to avoid rate limiting
    await new Promise((resolve) => setTimeout(resolve, 2000));

    // ── Test 2: Demand Listing ──
    const demandText = `
        Looking for 2-3BHK flat in Gurgaon, preferably near DLF Phase 3 or
        Golf Course Road area. Budget up to 50k/month. We are a software engineer
        couple, both WFH full-time so need a quiet place with good internet
        connectivity. Would love a pet-friendly place as we have a golden retriever.
        Need move-in by July 15. Gym and parking are must-haves. Vegetarian
        household, prefer a calm residential community. No PG or shared flats.
    `;

    const demandResult = await postIngest(demandText.trim(), '+91-9876543211');
    printResult('DEMAND', demandResult);

    // ── Summary ──
    console.log(`\n${'═'.repeat(60)}`);
    console.log('  ✅ Test suite completed successfully');
    console.log(`  Supply node: ${supplyResult.id}`);
    console.log(`  Demand node: ${demandResult.id}`);

    if (demandResult.match_count > 0) {
        console.log(`  🎯 Cross-match detected! ${demandResult.match_count} match(es) found`);
        console.log(`  Top score: ${demandResult.matches[0]?.score}%`);
    } else {
        console.log(`  ℹ️  No cross-match yet (expected on first run with only 2 entries)`);
    }

    console.log(`${'═'.repeat(60)}\n`);
}

main().catch((err) => {
    console.error('\n💥 Test failed:', err);
    process.exit(1);
});
