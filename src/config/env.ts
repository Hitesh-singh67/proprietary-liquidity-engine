import 'dotenv/config';

interface AppConfig {
    databaseUrl: string;
    googleGenaiApiKey: string;
    whatsappAccessToken: string;
    whatsappPhoneNumberId: string;
    webhookVerifyToken: string;
    port: number;
    nodeEnv: string;
}

function getEnv(key: string, fallback: string = ''): string {
    return process.env[key] || fallback;
}

export const config: AppConfig = {
    databaseUrl: getEnv('DATABASE_URL', 'postgresql://localhost:5432/propelai'),
    googleGenaiApiKey: getEnv('GOOGLE_GENAI_API_KEY'),
    whatsappAccessToken: getEnv('WHATSAPP_ACCESS_TOKEN'),
    whatsappPhoneNumberId: getEnv('WHATSAPP_PHONE_NUMBER_ID'),
    webhookVerifyToken: getEnv('WEBHOOK_VERIFY_TOKEN', 'propelai-verify-2024'),
    port: parseInt(getEnv('PORT', '3000'), 10),
    nodeEnv: getEnv('NODE_ENV', 'production'),
};

// Warn about missing critical vars but don't crash
const missing: string[] = [];
if (!process.env['DATABASE_URL']) missing.push('DATABASE_URL');
if (!process.env['GOOGLE_GENAI_API_KEY']) missing.push('GOOGLE_GENAI_API_KEY');

if (missing.length > 0) {
    console.warn(`[PropelAI] ⚠️  Missing env vars: ${missing.join(', ')}`);
    console.warn(`[PropelAI] Some features will be unavailable. Set these in your Railway/hosting dashboard.`);
}

console.log(`[PropelAI] Environment loaded — mode=${config.nodeEnv}, port=${config.port}`);
