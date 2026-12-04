// Creates the database tables from db/schema.sql, then checks them.
//
// Usage:   npm run db:setup
// Needs:   DATABASE_URL in .env.local (your Supabase connection string)
//
// The checks run inside a transaction that is ROLLED BACK at the end,
// so no test data is ever left in the database.

import { readFile } from "node:fs/promises";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) {
  console.error("DATABASE_URL is not set. Add your Supabase connection string to .env.local.");
  process.exit(1);
}

// Supabase requires an encrypted (SSL) connection.
// rejectUnauthorized: false = encrypt, but don't verify Supabase's certificate,
// because it's signed by Supabase's own certificate authority, not a public one.
// A PostgreSQL on your own computer (localhost) usually has no SSL.
const isLocal = /@(localhost|127\.0\.0\.1)[:/]/.test(url);
const client = new pg.Client({ connectionString: url, ssl: isLocal ? false : { rejectUnauthorized: false } });

let passed = 0;
let failed = 0;
function check(name, ok, detail = "") {
  if (ok) { passed++; console.log(`  PASS  ${name}`); }
  else { failed++; console.log(`  FAIL  ${name}  ${detail}`); }
}

/** Runs a statement that SHOULD be refused, inside a savepoint so the test can continue. */
async function expectRejected(name, sql, params) {
  await client.query("savepoint s");
  try {
    await client.query(sql, params);
    check(name, false, "(the database accepted it)");
  } catch (err) {
    check(name, true);
    console.log(`        refused: ${err.message}`);
  }
  await client.query("rollback to savepoint s");
}

try {
  await client.connect();
  const { rows: [info] } = await client.query("select current_database() as db, version() as v");
  console.log(`Connected to "${info.db}": ${info.v.split(",")[0]}\n`);

  // 1. Create the tables.
  console.log("1. Applying db/schema.sql");
  const schema = await readFile(new URL("../db/schema.sql", import.meta.url), "utf8");
  await client.query(schema);
  console.log("  done\n");

  // 2. Check the structure.
  console.log("2. Structure");
  const { rows: tables } = await client.query(`
    select c.relname as name, c.relrowsecurity as rls
    from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'public' and c.relname in ('users', 'analyses', 'sessions') and c.relkind = 'r'`);
  check("tables users, analyses and sessions exist", tables.length === 3);
  check("row level security is on for all three", tables.length === 3 && tables.every((t) => t.rls));

  for (const table of ["analyses", "sessions"]) {
    const { rows: fk } = await client.query(`
      select confdeltype from pg_constraint
      where conrelid = $1::regclass and contype = 'f'`, [`public.${table}`]);
    check(`${table}.user_id is a foreign key to users, with ON DELETE CASCADE`, fk.length === 1 && fk[0].confdeltype === "c");
  }

  const { rows: [pw] } = await client.query(`
    select is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'users' and column_name = 'password_hash'`);
  check("users.password_hash exists and is required", pw?.is_nullable === "NO");

  const { rows: cols } = await client.query(`
    select column_name, data_type, is_nullable from information_schema.columns
    where table_schema = 'public' and table_name = 'analyses' order by ordinal_position`);
  console.log("        analyses columns: " + cols.map((c) => `${c.column_name} (${c.data_type})`).join(", "));

  // 3. Try real operations, then undo everything.
  console.log("\n3. Operations (inside a transaction that is rolled back)");
  await client.query("begin");

  const newUser = "insert into users (email, name, password_hash) values ($1, $2, 'test-hash') returning id";
  const { rows: [asha] } = await client.query(newUser, ["asha@example.com", "Asha"]);
  const { rows: [ben] } = await client.query(newUser, ["ben@example.com", "Ben"]);
  check("create users", Boolean(asha.id && ben.id));
  await client.query(
    "insert into sessions (user_id, token_hash, expires_at) values ($1, 'test-token-hash', now() + interval '7 days')",
    [ben.id]);

  const insert = `insert into analyses (user_id, text, summary, sentiment, topics, suggested_response, model)
                  values ($1, $2, $3, $4, $5, $6, 'gpt-5.5') returning id, created_at`;
  const { rows: [a1] } = await client.query(insert, [asha.id, "My package arrived late and broken. I want a refund.",
    "Customer wants a refund for a late, damaged package.", "Negative", ["Late Delivery", "Refund Request"], "Sorry about that…"]);
  await client.query(insert, [asha.id, "Thanks for the quick delivery!", "Happy customer thanks the team.",
    "Positive", ["Fast Delivery"], "Thank you!"]);
  await client.query(insert, [ben.id, "Love the new design!", "Praise for the redesign.", "Positive", ["Design"], "Thanks!"]);
  check("create analyses (2 for Asha, 1 for Ben)", Boolean(a1.id));
  check("id and created_at filled in by the database", Boolean(a1.id && a1.created_at));

  const { rows: mine } = await client.query(
    "select text from analyses where user_id = $1 order by created_at desc", [asha.id]);
  check("retrieve: Asha sees only her own 2", mine.length === 2);

  const { rows: found } = await client.query(
    `select id from analyses where user_id = $1 and sentiment = $2
     and (text ilike $3 or summary ilike $3) order by created_at asc`, [asha.id, "Negative", "%refund%"]);
  check("search + filter + sort: Asha's Negative analyses mentioning 'refund' = 1", found.length === 1);

  const { rowCount: wrongOwner } = await client.query(
    "delete from analyses where id = $1 and user_id = $2", [a1.id, ben.id]);
  check("Ben can't delete Asha's analysis (0 rows deleted)", wrongOwner === 0);

  const { rowCount: deleted } = await client.query(
    "delete from analyses where id = $1 and user_id = $2", [a1.id, asha.id]);
  check("Asha deletes her own analysis (1 row deleted)", deleted === 1);

  await client.query("delete from users where id = $1", [ben.id]);
  const { rows: [left0] } = await client.query(
    `select (select count(*) from analyses where user_id = $1)::int as a,
            (select count(*) from sessions where user_id = $1)::int as s`, [ben.id]);
  check("deleting Ben also deleted his analyses and sessions (cascade)", left0.a === 0 && left0.s === 0);

  console.log("\n4. Bad data is refused by the database");
  await expectRejected("sentiment 'Happy'", insert,
    [asha.id, "x", "s", "Happy", ["T"], "r"]);
  await expectRejected("text over 5000 characters", insert,
    [asha.id, "a".repeat(5001), "s", "Neutral", ["T"], "r"]);
  await expectRejected("6 topics", insert,
    [asha.id, "x", "s", "Neutral", ["1", "2", "3", "4", "5", "6"], "r"]);
  await expectRejected("empty summary", insert,
    [asha.id, "x", "   ", "Neutral", ["T"], "r"]);
  await expectRejected("analysis for a user that doesn't exist",
    insert, ["00000000-0000-0000-0000-000000000000", "x", "s", "Neutral", ["T"], "r"]);
  await expectRejected("same email in different case",
    "insert into users (email, password_hash) values ($1, 'x')", ["ASHA@example.com"]);
  await expectRejected("user without a password hash",
    "insert into users (email) values ($1)", ["carl@example.com"]);

  await client.query("rollback");
  const { rows: [left] } = await client.query(
    "select count(*)::int as n from users where lower(email) in ('asha@example.com', 'ben@example.com')");
  check("rolled back: no test data left behind", left.n === 0, `${left.n} test users still there`);
} catch (err) {
  failed++;
  console.error("\nERROR:", err.message);
  if (/password authentication failed/i.test(err.message)) {
    console.error("Check the password in DATABASE_URL (special characters must be URL-encoded).");
  } else if (/ENOTFOUND|ENETUNREACH|ETIMEDOUT/i.test(err.message)) {
    console.error("Can't reach the database. Use the 'Session pooler' connection string from Supabase.");
  }
} finally {
  await client.end().catch(() => {});
}

console.log(`\n${passed} passed, ${failed} failed.`);
process.exit(failed ? 1 : 0);
