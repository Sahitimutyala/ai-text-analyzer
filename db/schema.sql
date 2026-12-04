-- AI Text Analyzer: PostgreSQL schema (Supabase).
--
-- Three tables:   users (1) ──< (many) analyses
--                 users (1) ──< (many) sessions   (one per signed-in browser)
--
-- Based on DATABASE_DESIGN.md. Every rule below mirrors a rule the app already
-- has in TypeScript, so the database refuses bad data even if the code has a bug:
--   lib/types.ts       Sentiment, AnalysisResult, MAX_TEXT_LENGTH = 5000
--   lib/analyzer.ts    topics are cleaned to 1–5 items, strings are trimmed
--
-- Safe to run more than once: everything uses IF NOT EXISTS.
-- Apply it with:   npm run db:setup

begin;

-- ─── users ────────────────────────────────────────────────────────────────
-- One row per account. Created by the sign-up page (lib/auth.ts).
create table if not exists public.users (
  id             uuid        primary key default gen_random_uuid(),
  email          text        not null check (email ~ '^[^@\s]+@[^@\s]+$'),
  name           text,
  -- NEVER the real password. A scrypt hash in the form
  -- "scrypt$<N>$<r>$<p>$<salt>$<hash>" made by lib/password.ts.
  password_hash  text        not null,
  created_at     timestamptz not null default now()
);

-- Upgrade for databases created before sign-in existed (the table was empty then).
alter table public.users add column if not exists password_hash text;
alter table public.users alter column password_hash set not null;

-- Emails are unique ignoring case: "Asha@Example.com" and "asha@example.com"
-- are the same person. (A plain UNIQUE on email would allow both.)
create unique index if not exists users_email_lower_key
  on public.users (lower(email));

-- ─── analyses ─────────────────────────────────────────────────────────────
-- One row per successful analysis. Same data as HistoryItem in lib/history.ts,
-- with the nested `result` flattened into columns, plus user_id and model.
create table if not exists public.analyses (
  id                  uuid        primary key default gen_random_uuid(),

  -- The relationship: every analysis belongs to exactly one user.
  -- ON DELETE CASCADE: deleting a user deletes their analyses too.
  user_id             uuid        not null references public.users (id) on delete cascade,

  -- The original input. Same limit as MAX_TEXT_LENGTH in lib/types.ts.
  text                text        not null check (char_length(text) between 1 and 5000),

  -- The four AI results (AnalysisResult in lib/types.ts).
  summary             text        not null check (char_length(btrim(summary)) > 0),
  sentiment           text        not null check (sentiment in ('Positive', 'Negative', 'Neutral')),
  topics              text[]      not null check (cardinality(topics) between 1 and 5),
  suggested_response  text        not null check (char_length(btrim(suggested_response)) > 0),

  -- Which model produced it, e.g. 'gpt-5.5', or 'mock' when no API key is set.
  model               text        not null,

  -- Set by the database, never by the browser.
  created_at          timestamptz not null default now()
);

-- "My analyses, newest (or oldest) first": the query the history list runs most.
-- Also makes "delete all of my analyses" fast.
create index if not exists analyses_user_created_idx
  on public.analyses (user_id, created_at desc);

-- ─── sessions ─────────────────────────────────────────────────────────────
-- One row per signed-in browser. The browser keeps a long random token in an
-- httpOnly cookie; we store only its SHA-256 hash, so someone who reads this
-- table still can't sign in as anyone. Signing out deletes the row.
create table if not exists public.sessions (
  id          uuid        primary key default gen_random_uuid(),
  user_id     uuid        not null references public.users (id) on delete cascade,
  token_hash  text        not null unique,
  created_at  timestamptz not null default now(),
  expires_at  timestamptz not null
);

create index if not exists sessions_user_idx on public.sessions (user_id);

-- ─── Security: lock the tables to the outside ─────────────────────────────
-- Supabase automatically publishes tables in the "public" schema through a
-- REST API that anyone holding the project's public (anon) key can call.
-- Turning on Row Level Security with NO policies means that API can read or
-- write nothing. Our Next.js server connects as the database owner, which
-- bypasses RLS, so only our own server code can use these tables.
-- (Per-user policies, e.g. user_id = auth.uid(), come with sign-in later.)
alter table public.users    enable row level security;
alter table public.analyses enable row level security;
alter table public.sessions enable row level security;

-- Short descriptions, visible in the Supabase Table Editor and in psql (\d+).
comment on table  public.users              is 'Accounts created on the sign-up page.';
comment on column public.users.password_hash is 'scrypt hash with a random salt. The real password is never stored.';
comment on table  public.sessions           is 'One row per signed-in browser. Deleted on sign-out or when it expires.';
comment on column public.sessions.token_hash is 'SHA-256 of the cookie token. The token itself is only in the browser.';
comment on table  public.analyses           is 'One row per successful text analysis. Replaces the localStorage history.';
comment on column public.analyses.user_id   is 'Owner of the analysis. Always taken from the session on the server, never from the browser.';
comment on column public.analyses.topics    is '1 to 5 short topic labels, most important first.';
comment on column public.analyses.model     is 'AI model that produced the result, or mock.';

commit;
