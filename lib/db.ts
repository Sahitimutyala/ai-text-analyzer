// The connection to PostgreSQL (Supabase). SERVER ONLY.
//
// A "pool" keeps a few database connections open and lends one out for each
// query, instead of opening a new connection every time (which is slow).
// Every other file runs SQL through `query()` below.

import "server-only";
import { Pool, type QueryResultRow } from "pg";

/** Thrown when the database can't be used. Its message is safe to show to users. */
export class DatabaseError extends Error {}

// In development, Next.js reloads modules on every code change. Keeping the pool
// on globalThis stops each reload from opening yet another set of connections.
const globalForDb = globalThis as unknown as { pgPool?: Pool };

function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new DatabaseError(
      "The database isn't configured. Add DATABASE_URL to .env.local (see DATABASE_SETUP.md).",
    );
  }
  if (!globalForDb.pgPool) {
    const url = process.env.DATABASE_URL;
    const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
    const pool = new Pool({
      connectionString: url,
      // Supabase requires an encrypted connection. Its certificate is signed by
      // Supabase's own authority, so we encrypt without verifying the chain.
      // A PostgreSQL on your own computer usually has no SSL, so it's off there.
      ssl: isLocal ? false : { rejectUnauthorized: false },
      max: 5, // at most 5 open connections from this app
      connectionTimeoutMillis: 10_000, // give up connecting after 10 s
      idleTimeoutMillis: 30_000, // close connections unused for 30 s
    });
    // A dropped idle connection must not crash the server; the next query reconnects.
    pool.on("error", (err) => console.error("PostgreSQL pool error:", err.message));
    globalForDb.pgPool = pool;
  }
  return globalForDb.pgPool;
}

/**
 * Run one SQL statement. ALWAYS pass user input as `params` ($1, $2, …),
 * never by gluing it into the SQL string: that's what prevents SQL injection.
 */
export async function query<T extends QueryResultRow>(sql: string, params: unknown[] = []) {
  try {
    return await getPool().query<T>(sql, params);
  } catch (err) {
    if (err instanceof DatabaseError) throw err;
    // Constraint errors (e.g. duplicate email) are handled by the caller, which
    // checks err.code, so pass them on unchanged.
    if (isPgError(err) && err.code.startsWith("23")) throw err;
    console.error("Database query failed:", err);
    throw new DatabaseError("Couldn't reach the database. Please try again in a moment.");
  }
}

/** PostgreSQL errors carry a 5-character `code`, e.g. "23505" = unique violation. */
export function isPgError(err: unknown): err is Error & { code: string; constraint?: string } {
  return err instanceof Error && typeof (err as { code?: unknown }).code === "string";
}
