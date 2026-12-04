-- AI Text Analyzer: PostgreSQL schema (Supabase).
--
-- Two tables, one relationship:   users (1) ──< (many) analyses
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
-- One row per person. Sign-in doesn't exist yet. When Supabase Auth is added,
-- each row's id will be set to the matching auth.users id (see DATABASE_DESIGN.md).
create table if not exists public.users (
  id          uuid        primary key default gen_random_uuid(),
  email       text        not null check (email ~ '^[^@\s]+@[^@\s]+$'),
  name        text,
  created_at  timestamptz not null default now()
);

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

-- ─── Security: lock the tables to the outside ─────────────────────────────
-- Supabase automatically publishes tables in the "public" schema through a
-- REST API that anyone holding the project's public (anon) key can call.
-- Turning on Row Level Security with NO policies means that API can read or
-- write nothing. Our Next.js server connects as the database owner, which
-- bypasses RLS, so only our own server code can use these tables.
-- (Per-user policies, e.g. user_id = auth.uid(), come with sign-in later.)
alter table public.users    enable row level security;
alter table public.analyses enable row level security;

-- Short descriptions, visible in the Supabase Table Editor and in psql (\d+).
comment on table  public.users              is 'People who use the app. Linked to Supabase Auth once sign-in exists.';
comment on table  public.analyses           is 'One row per successful text analysis. Replaces the localStorage history.';
comment on column public.analyses.user_id   is 'Owner of the analysis. Always taken from the signed-in session on the server.';
comment on column public.analyses.topics    is '1 to 5 short topic labels, most important first.';
comment on column public.analyses.model     is 'AI model that produced the result, or mock.';

commit;
