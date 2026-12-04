// The shared "contract" between the frontend and the backend.
// Browser code (app/page.tsx, components, lib/history.ts) and server code
// (app/api/*, lib/analysesRepo.ts) import these types, so TypeScript warns us
// if the two sides ever disagree.

export type Sentiment = "Positive" | "Negative" | "Neutral";
export const SENTIMENTS: readonly Sentiment[] = ["Positive", "Negative", "Neutral"];

/** What the AI returns for one text. */
export interface AnalysisResult {
  summary: string; // 1–3 sentences
  sentiment: Sentiment; // exactly one of the three values
  topics: string[]; // 1–5 short topic labels
  suggestedResponse: string; // a reply someone could send back
}

/** What every failure looks like (HTTP 400, 401, 404, 409, 500 or 503). */
export interface ApiError {
  error: string;
}

/** Shared limit, used by the textarea counter, the API route and the database. */
export const MAX_TEXT_LENGTH = 5000;

// ─── History (saved analyses, stored in PostgreSQL) ────────────────────────

/** One saved analysis, as the browser sees it (one row of the `analyses` table). */
export interface HistoryItem {
  id: string; // the row's uuid, used for open, delete and highlight
  text: string; // the original input text
  result: AnalysisResult; // summary, sentiment, topics, suggestedResponse
  analyzedAt: string; // the row's created_at, as an ISO string
}

/** Successful reply from POST /api/analyze. */
export interface AnalyzeResponse {
  result: AnalysisResult;
  /** The saved history row, or null if saving failed (the result is still shown). */
  saved: HistoryItem | null;
  /** Why saving failed, if it did. */
  historyError?: string;
}

/** Successful reply from GET /api/analyses. */
export interface HistoryPage {
  items: HistoryItem[]; // at most HISTORY_PAGE_SIZE matching items
  total: number; // how many saved analyses match in total
}

export const HISTORY_PAGE_SIZE = 50;

// Search, sentiment filter and sort. The browser sends these as URL parameters
// (?q=&sentiment=&sort=); the database does the actual work (lib/analysesRepo.ts).
export type SentimentFilter = Sentiment | "All";
export type SortOrder = "newest" | "oldest";

export interface HistoryView {
  query: string; // search box text
  sentiment: SentimentFilter; // "All" = no filter
  sort: SortOrder;
}

export const DEFAULT_VIEW: HistoryView = { query: "", sentiment: "All", sort: "newest" };
export const MAX_QUERY_LENGTH = 200;

// ─── Accounts ──────────────────────────────────────────────────────────────

/** The only user fields ever sent to the browser. Never the password hash. */
export interface PublicUser {
  id: string;
  email: string;
  name: string | null;
}

export const MIN_PASSWORD_LENGTH = 8;
export const MAX_PASSWORD_LENGTH = 128; // hashing very long passwords is slow, so cap it
export const MAX_NAME_LENGTH = 60;
