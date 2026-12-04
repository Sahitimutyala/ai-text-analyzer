# Database Setup

How to set up the PostgreSQL database for the AI Text Analyzer, connect the app to it, and check that it works. It takes about 10 minutes.

For *why* the tables look the way they do, see [DATABASE_DESIGN.md](DATABASE_DESIGN.md).

**Contents:** [What you need](#what-you-need) · [1. Create the database](#1-create-a-supabase-project) · [2. Connection string](#2-copy-the-connection-string) · [3. .env.local](#3-add-it-to-envlocal) · [4. Create the tables](#4-create-the-tables) · [5. Run the app](#5-run-the-app) · [6. Look at your data](#6-look-at-your-data-in-supabase) · [How the app connects](#how-the-app-connects) · [Troubleshooting](#troubleshooting) · [Starting over](#starting-over) · [Security checklist](#security-checklist)

---

## What you need

- **Node.js 20.6 or newer** (`npm run db:setup` uses Node's `--env-file` option). Check with `node --version`.
- The project installed: `npm install`
- A free **Supabase** account ([supabase.com](https://supabase.com)), which gives you a hosted PostgreSQL database. Nothing is installed on your computer.

> **Other PostgreSQL databases work too.** The app only needs a PostgreSQL connection string. A PostgreSQL on your own computer (`postgresql://user:password@localhost:5432/dbname`), Neon, or any other host works. For `localhost`, SSL is switched off automatically.

---

## 1. Create a Supabase project

1. Sign in at [supabase.com](https://supabase.com) and click **New project**.
2. Fill in:
   - **Name:** `ai-text-analyzer`
   - **Database password:** use **only letters and numbers**, for example `AiTextAnalyzer2026db`. Symbols such as `@ # / ? %` have special meanings in a connection string (see [step 2](#2-copy-the-connection-string)). **Save this password**; Supabase won't show it again.
   - **Region:** the one closest to you.
3. Click **Create new project** and wait about 2 minutes.

## 2. Copy the connection string

1. In your project, click **Connect** (top of the page).
2. Under **Session pooler**, copy the URI. It looks like:

   ```
   postgresql://postgres.abcdefghijkl:[YOUR-PASSWORD]@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres
   ```

   | Part | Meaning |
   |---|---|
   | `postgres.abcdefghijkl` | User name + your project's id |
   | `[YOUR-PASSWORD]` | **Replace this, including the square brackets**, with your database password |
   | `aws-0-….pooler.supabase.com:5432` | Supabase's connection pooler (server and port) |
   | `/postgres` | The database name |

> **Use "Session pooler", not "Direct connection".** The direct connection only works over IPv6, which many home networks don't have.

> **If your password has symbols**, they must be **URL-encoded**: `@` → `%40`, `#` → `%23`, `/` → `%2F`, `?` → `%3F`, `%` → `%25`, `:` → `%3A`. For example, the password `my@pass` is written `my%40pass`. Or reset the password to letters and numbers only (**Project Settings → Database → Reset database password**).

## 3. Add it to `.env.local`

Open `.env.local` in the project folder (create it if it doesn't exist; `.env.example` is the template) and add one line:

```bash
DATABASE_URL=postgresql://postgres.abcdefghijkl:AiTextAnalyzer2026db@aws-0-ap-northeast-1.pooler.supabase.com:5432/postgres
```

- **`.env.local`, never `.env.example`.** `.env.local` is git-ignored; `.env.example` is committed to GitHub.
- **Never paste the connection string into a chat, an issue, or code.** It contains your database password.
- No `NEXT_PUBLIC_` prefix: the connection string must only be readable by the server.

## 4. Create the tables

```bash
npm run db:setup
```

This runs [`scripts/db-setup.mjs`](scripts/db-setup.mjs), which:

1. connects using `DATABASE_URL`,
2. runs [`db/schema.sql`](db/schema.sql), creating the `users`, `analyses` and `sessions` tables, their rules, indexes and Row Level Security,
3. runs **21 checks** inside a transaction that is **rolled back** at the end, so no test data is left:
   - the structure: tables, foreign keys, cascade deletes, Row Level Security, required password hash
   - real operations: create users and analyses, list, search + filter + sort, delete, and one user being unable to delete another's analysis
   - bad data being refused: sentiment "Happy", text over 5,000 characters, 6 topics, a blank summary, a non-existent user, a duplicate email in different capitals, a user without a password hash

Expected ending:

```
21 passed, 0 failed.
```

**It's safe to run again** at any time. Everything uses `IF NOT EXISTS`, and existing data isn't touched.

## 5. Run the app

Make sure `.env.local` also has your `OPENAI_API_KEY` (see the [README](README.md#2-add-your-openai-api-key)). Without it, the app uses fake "mock" results, which are still saved to the database.

```bash
npm run dev
```

Open http://localhost:3000. You'll be sent to **/signin**:

1. Click **Create an account**, then enter an email and a password (at least 8 characters).
2. Analyze some text. It appears under **Recent Analyses**.
3. Refresh the page, or sign out and back in, or sign in from another browser: your history is still there.

## 6. Look at your data in Supabase

In your Supabase project, open **Table Editor**:

| Table | What you'll see |
|---|---|
| `users` | Your account. `password_hash` starts with `scrypt$…`; your real password isn't there. |
| `sessions` | One row per signed-in browser. `token_hash` is a hash; the real token is only in your browser's cookie. Signing out deletes the row. |
| `analyses` | One row per analysis, with `user_id` pointing to your account |

Or run SQL in the **SQL Editor**:

```sql
-- Each user and how many analyses they have
select u.email, count(a.id) as analyses
from users u left join analyses a on a.user_id = u.id
group by u.email;
```

---

## How the app connects

```
Browser ──fetch──▶ Next.js API route ──▶ lib/auth.ts (who is signed in?)
                                     └─▶ lib/analysesRepo.ts (SQL) ──▶ lib/db.ts (pg Pool) ──SSL──▶ Supabase PostgreSQL
```

- **Only server code touches the database.** `lib/db.ts`, `lib/auth.ts` and `lib/analysesRepo.ts` import `server-only`, so the build fails if browser code ever imports them. The browser only talks to our API routes.
- **One connection pool** (`lib/db.ts`) keeps up to 5 connections open and reuses them, instead of connecting for every query. In development it's stored on `globalThis`, so code reloads don't open new connections each time.
- **Every value is a parameter** (`$1`, `$2`, …), never glued into the SQL text. That's what prevents SQL injection.
- **Every query on `analyses` includes `user_id = $1`**, and the user id always comes from the session cookie, checked against the `sessions` table.
- **Encrypted connection:** SSL is required by Supabase. The certificate chain isn't verified, because Supabase signs it with its own authority (see [Security checklist](#security-checklist)).

---

## Troubleshooting

| Message | Cause | Fix |
|---|---|---|
| `DATABASE_URL is not set` (db:setup), or "The database isn't configured" (app) | No `DATABASE_URL` line in `.env.local` | Add it ([step 3](#3-add-it-to-envlocal)), then restart `npm run dev` |
| `password authentication failed for user "postgres"` | Wrong password, the `[ ]` brackets left in, or unencoded symbols | Check [step 2](#2-copy-the-connection-string). Reset the password to letters and numbers if unsure. |
| Repeated password failures, then timeouts | Supabase temporarily blocks an address after many failed logins | Wait a few minutes, fix the password, then try once |
| `ENOTFOUND`, `ENETUNREACH` or `ETIMEDOUT` | Wrong host, or the IPv6-only "Direct connection" string | Use the **Session pooler** string |
| `Tenant or user not found` | The user name is missing the project id | It must be `postgres.<project-id>`, as in the Session pooler string |
| The app shows "Couldn't reach the database" with a **Retry** button | The database was unreachable (network, paused project) | Free Supabase projects **pause after a week without activity**: open the dashboard and click **Restore**. Then **Retry**. |
| An analysis shows "couldn't be saved to your history" | The AI answered but the database didn't | Same as above. The result is still shown; analyze again once the database is back. |
| Sent to the sign-in page unexpectedly | Sessions last 7 days, then expire. (Signing out in one browser doesn't sign out the others.) | Sign in again |

## Starting over

To delete **all** data and tables (accounts, sessions, analyses), run this in Supabase's **SQL Editor**, then `npm run db:setup` again:

```sql
drop table if exists public.analyses, public.sessions, public.users cascade;
```

> This can't be undone.

---

## Security checklist

| | Status |
|---|---|
| Connection string only in `.env.local` (git-ignored), only read by server code | ✅ |
| Passwords stored as scrypt hashes with a random salt per user | ✅ |
| Session tokens are 256-bit random; only their SHA-256 hash is stored | ✅ |
| Session cookie is `httpOnly`, `SameSite=Lax`, and `Secure` in production | ✅ |
| Every analysis query is limited to the signed-in user (`user_id = $1`) | ✅ |
| All SQL uses parameters (no SQL injection) | ✅ |
| Row Level Security on, so Supabase's public REST API can't read the tables | ✅ |
| `/api/analyze` requires sign-in, so strangers can't spend the OpenAI credit | ✅ |
| Wrong email and wrong password give the same message and take the same time | ✅ |
| Database certificate chain verification | ⚠️ Not done. The connection is encrypted, but the certificate isn't checked against Supabase's CA. For production, download the CA from **Project Settings → Database → SSL** and pass it as `ssl.ca`. |
| Limit on repeated wrong passwords | ⚠️ Not done. Add rate limiting before deploying publicly. |
| Password reset, change password, delete account | ⚠️ Not built yet |
