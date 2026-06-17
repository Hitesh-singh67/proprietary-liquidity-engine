-- ============================================================
-- PropelAI — Database Initialization Script
-- Requires PostgreSQL 15+ with pgvector extension installed
-- Run: psql -d propelai -f src/config/init.sql
-- ============================================================

-- Enable pgvector extension
CREATE EXTENSION IF NOT EXISTS vector;

-- ──────────────────────────────────────────────
-- Micro-Markets: High-velocity NCR rental hubs
-- ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS micro_markets (
    id          SERIAL PRIMARY KEY,
    name        VARCHAR(255) UNIQUE NOT NULL,
    city        VARCHAR(100) NOT NULL DEFAULT 'Gurgaon',
    zone        VARCHAR(100),
    created_at  TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Seed NCR micro-markets
INSERT INTO micro_markets (name, city, zone) VALUES
    ('DLF Phase 1',       'Gurgaon',  'Central Gurgaon'),
    ('DLF Phase 2',       'Gurgaon',  'Central Gurgaon'),
    ('DLF Phase 3',       'Gurgaon',  'Central Gurgaon'),
    ('DLF Phase 4',       'Gurgaon',  'Central Gurgaon'),
    ('DLF Phase 5',       'Gurgaon',  'Central Gurgaon'),
    ('Sector 43',         'Gurgaon',  'Central Gurgaon'),
    ('Sector 44',         'Gurgaon',  'Central Gurgaon'),
    ('Sector 56',         'Gurgaon',  'New Gurgaon'),
    ('Sector 57',         'Gurgaon',  'New Gurgaon'),
    ('Golf Course Road',  'Gurgaon',  'Golf Course Corridor'),
    ('Golf Course Extension Road', 'Gurgaon', 'Golf Course Corridor'),
    ('MG Road',           'Gurgaon',  'Central Gurgaon'),
    ('Sohna Road',        'Gurgaon',  'Southern Gurgaon'),
    ('Cyber City',        'Gurgaon',  'Central Gurgaon'),
    ('Huda City Centre',  'Gurgaon',  'Central Gurgaon'),
    ('Nirvana Country',   'Gurgaon',  'Southern Gurgaon'),
    ('South City 1',      'Gurgaon',  'Central Gurgaon'),
    ('South City 2',      'Gurgaon',  'Central Gurgaon'),
    ('Sushant Lok 1',     'Gurgaon',  'Central Gurgaon'),
    ('Sushant Lok 2',     'Gurgaon',  'Central Gurgaon'),
    ('Palam Vihar',       'Gurgaon',  'Western Gurgaon'),
    ('Dwarka Expressway', 'Gurgaon',  'Northern Gurgaon'),
    ('Sector 82',         'Gurgaon',  'New Gurgaon'),
    ('Sector 83',         'Gurgaon',  'New Gurgaon'),
    ('Noida Sector 62',   'Noida',    'Noida'),
    ('Noida Sector 137',  'Noida',    'Noida Expressway'),
    ('Greater Noida West','Greater Noida', 'Greater Noida'),
    ('Indirapuram',       'Ghaziabad','Ghaziabad'),
    ('Rajouri Garden',    'Delhi',    'West Delhi'),
    ('Saket',             'Delhi',    'South Delhi')
ON CONFLICT (name) DO NOTHING;

-- ──────────────────────────────────────────────
-- Supply Nodes: Available flats/rooms
-- ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS supply_nodes (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone                 VARCHAR(20),
    raw_text              TEXT NOT NULL,
    micro_market_id       INT REFERENCES micro_markets(id),
    rent_amount           NUMERIC(10, 2),
    available_from        DATE,
    property_type         VARCHAR(50),
    bedrooms              INT,
    structural_params     JSONB DEFAULT '{}',
    lifestyle_description TEXT,
    lifestyle_embedding   VECTOR(1536),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ──────────────────────────────────────────────
-- Demand Nodes: Tenant profiles
-- ──────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS demand_nodes (
    id                    UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    phone                 VARCHAR(20),
    raw_text              TEXT NOT NULL,
    target_micro_markets  INT[],
    max_budget            NUMERIC(10, 2),
    move_in_deadline      DATE,
    tenant_type           VARCHAR(50),
    lifestyle_description TEXT,
    lifestyle_embedding   VECTOR(1536),
    created_at            TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at            TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ──────────────────────────────────────────────
-- Indexes for performance
-- ──────────────────────────────────────────────

-- Vector similarity search (IVFFlat) — build after seeding data
-- Note: IVFFlat requires rows to exist; for initial empty tables, use HNSW
CREATE INDEX IF NOT EXISTS idx_supply_embedding
    ON supply_nodes USING hnsw (lifestyle_embedding vector_cosine_ops);

CREATE INDEX IF NOT EXISTS idx_demand_embedding
    ON demand_nodes USING hnsw (lifestyle_embedding vector_cosine_ops);

-- Hard-constraint filter indexes
CREATE INDEX IF NOT EXISTS idx_supply_micro_market
    ON supply_nodes (micro_market_id);

CREATE INDEX IF NOT EXISTS idx_supply_rent
    ON supply_nodes (rent_amount);

CREATE INDEX IF NOT EXISTS idx_supply_available_from
    ON supply_nodes (available_from);

CREATE INDEX IF NOT EXISTS idx_demand_budget
    ON demand_nodes (max_budget);

CREATE INDEX IF NOT EXISTS idx_demand_deadline
    ON demand_nodes (move_in_deadline);
