# 🏠 PropelAI — Liquidity Engine

**AI-First Rental Operating System** for Gurgaon & Delhi NCR micro-markets.

Automatically parses unstructured WhatsApp rental posts → matches tenants ↔ landlords using semantic AI → sends instant alerts.

## Architecture

```
📱 WhatsApp → Meta Cloud API → PropelAI Server → Gemini 2.5 Flash (parse)
                                    ↓                     ↓
                              PostgreSQL + pgvector   text-embedding-004
                                    ↓
                              Cosine Matching → WhatsApp Alert
```

## Tech Stack

| Component | Technology |
|---|---|
| Runtime | Node.js 20+ / TypeScript |
| AI Parser | Gemini 2.5 Flash (structured output) |
| Embeddings | Google text-embedding-004 (1536-dim) |
| Database | PostgreSQL + pgvector (HNSW index) |
| Messaging | WhatsApp Business (Meta Cloud API) |
| Server | Express 5 |

## Quick Start

```bash
# 1. Install dependencies
npm install

# 2. Copy environment config
cp .env.example .env
# Fill in your API keys

# 3. Run in development mode
npm run dev

# 4. Test the AI parser (no database required)
curl -X POST http://localhost:3000/api/parse \
  -H "Content-Type: application/json" \
  -d '{"text": "3BHK in DLF Phase 5, 45k rent, semi-furnished, available July"}'
```

## Environment Variables

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | ✅ | PostgreSQL connection string (needs pgvector) |
| `GOOGLE_GENAI_API_KEY` | ✅ | Google AI API key for Gemini + embeddings |
| `WHATSAPP_ACCESS_TOKEN` | For WhatsApp | Meta Cloud API access token |
| `WHATSAPP_PHONE_NUMBER_ID` | For WhatsApp | WhatsApp Business phone number ID |
| `WEBHOOK_VERIFY_TOKEN` | For WhatsApp | Token for Meta webhook verification |
| `PORT` | ❌ | Server port (default: 3000) |

## API Endpoints

| Method | Path | Description |
|---|---|---|
| `GET` | `/health` | Health check + DB status |
| `POST` | `/api/parse` | AI-only dry run (no DB required) |
| `POST` | `/api/ingest` | Full pipeline: parse → store → match |
| `GET` | `/webhook` | WhatsApp webhook verification |
| `POST` | `/webhook` | Incoming WhatsApp messages |

## Database Setup

Requires PostgreSQL 15+ with the `pgvector` extension:

```bash
psql -d propelai -f src/config/init.sql
```

## Deploy

```bash
# Build for production
npm run build

# Or use Docker
docker build -t propelai .
docker run -p 3000:3000 --env-file .env propelai
```

## License

Proprietary — PropelAI
