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

function requireEnv(key: string): string {
    const value = process.env[key];
    if (!value) {
        throw new Error(
            `[PropelAI] Missing required environment variable: ${key}. ` +
            `Copy .env.example to .env and fill in all values.`
        );
    }
    return value;
}

export const config: AppConfig = {
    databaseUrl: requireEnv('DATABASE_URL'),
    googleGenaiApiKey: requireEnv('GOOGLE_GENAI_API_KEY'),
    whatsappAccessToken: process.env['WHATSAPP_ACCESS_TOKEN'] || '',
    whatsappPhoneNumberId: process.env['WHATSAPP_PHONE_NUMBER_ID'] || '',
    webhookVerifyToken: process.env['WEBHOOK_VERIFY_TOKEN'] || 'propelai-verify-2024',
    port: parseInt(process.env['PORT'] || '3000', 10),
    nodeEnv: process.env['NODE_ENV'] || 'development',
};

console.log(`[PropelAI] Environment loaded — mode=${config.nodeEnv}, port=${config.port}`);
