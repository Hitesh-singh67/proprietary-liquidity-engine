import pg from 'pg';
import { config } from './env.js';

const { Pool } = pg;

let pool: pg.Pool | null = null;

/**
 * Returns the singleton PostgreSQL connection pool.
 * Lazily initialised on first call.
 */
export function getPool(): pg.Pool {
    if (!pool) {
        pool = new Pool({
            connectionString: config.databaseUrl,
            max: 20,
            idleTimeoutMillis: 30_000,
            connectionTimeoutMillis: 5_000,
        });

        pool.on('error', (err) => {
            console.error('[PropelAI DB] Unexpected pool error:', err.message);
        });

        console.log('[PropelAI DB] Connection pool initialised');
    }
    return pool;
}

/**
 * Execute a parameterised query against the database.
 * Wraps pool.query with structured error logging.
 */
export async function query<T extends pg.QueryResultRow = pg.QueryResultRow>(
    text: string,
    params?: unknown[],
): Promise<pg.QueryResult<T>> {
    const start = Date.now();
    try {
        const result = await getPool().query<T>(text, params);
        const duration = Date.now() - start;
        console.log(`[PropelAI DB] Query executed in ${duration}ms — rows=${result.rowCount}`);
        return result;
    } catch (error) {
        const duration = Date.now() - start;
        console.error(`[PropelAI DB] Query failed after ${duration}ms:`, (error as Error).message);
        throw error;
    }
}

/**
 * Gracefully shut down the connection pool.
 */
export async function closePool(): Promise<void> {
    if (pool) {
        await pool.end();
        pool = null;
        console.log('[PropelAI DB] Connection pool closed');
    }
}
