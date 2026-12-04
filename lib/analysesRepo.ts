// Saved analyses in PostgreSQL. SERVER ONLY.
//
// This is the only file that runs SQL on the `analyses` table, and EVERY query
// includes `user_id = $1`. The userId always comes from getCurrentUser()
// (the session), never from the browser, so a user can only ever see, search
// or delete their own rows.
//
// It replaces what localStorage used to do in the browser:
//   addToHistory()          → createAnalysis()
//   useHistory() + filters  → listAnalyses()   (search, filter and sort in SQL)
//   deleteFromHistory(id)   → deleteAnalysis()
//   clearHistory()          → clearAnalyses()

import "server-only";
import { query } from "./db";
import {
  HISTORY_PAGE_SIZE,
  type AnalysisResult,
  type HistoryItem,
  type HistoryPage,
  type HistoryView,
  type Sentiment,
} from "./types";

/** One row of the `analyses` table, as PostgreSQL returns it. */
interface AnalysisRow {
  id: string;
  text: string;
  summary: string;
  sentiment: Sentiment;
  topics: string[];
  suggested_response: string;
  created_at: Date;
}

const COLUMNS = "id, text, summary, sentiment, topics, suggested_response, created_at";

/** Database row (flat, snake_case) → the HistoryItem shape the browser already uses. */
function toHistoryItem(row: AnalysisRow): HistoryItem {
  return {
    id: row.id,
    text: row.text,
    result: {
      summary: row.summary,
      sentiment: row.sentiment,
      topics: row.topics,
      suggestedResponse: row.suggested_response,
    },
    analyzedAt: row.created_at.toISOString(),
  };
}

/** CREATE: save one successful analysis for this user. */
export async function createAnalysis(
  userId: string,
  text: string,
  result: AnalysisResult,
  model: string,
): Promise<HistoryItem> {
  const { rows } = await query<AnalysisRow>(
    `insert into analyses (user_id, text, summary, sentiment, topics, suggested_response, model)
     values ($1, $2, $3, $4, $5, $6, $7)
     returning ${COLUMNS}`,
    [userId, text, result.summary, result.sentiment, result.topics, result.suggestedResponse, model],
  );
  return toHistoryItem(rows[0]);
}

/** In ILIKE, % and _ are wildcards. Escape them so searching "50%" means a real percent sign. */
function escapeLike(value: string): string {
  return value.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

/**
 * RETRIEVE + SEARCH + FILTER + SORT, all in one SQL query.
 * The WHERE clause is built from the user's choices; values go in as parameters.
 */
export async function listAnalyses(userId: string, view: HistoryView): Promise<HistoryPage> {
  const params: unknown[] = [userId];
  const where = ["user_id = $1"]; // ← the line that keeps users' data apart

  // Search: the original text OR the AI summary contains the words (ignoring case).
  const q = view.query.trim();
  if (q) {
    params.push(`%${escapeLike(q)}%`);
    where.push(`(text ilike $${params.length} or summary ilike $${params.length})`);
  }

  // Filter: only one sentiment, unless "All".
  if (view.sentiment !== "All") {
    params.push(view.sentiment);
    where.push(`sentiment = $${params.length}`);
  }

  // Sort: newest or oldest first. Only these two fixed strings can reach the SQL.
  const order = view.sort === "oldest" ? "asc" : "desc";

  // count(*) over () = how many rows match in total, even though we LIMIT the page.
  const { rows } = await query<AnalysisRow & { total: string }>(
    `select ${COLUMNS}, count(*) over () as total
     from analyses
     where ${where.join(" and ")}
     order by created_at ${order}, id ${order}
     limit ${HISTORY_PAGE_SIZE}`,
    params,
  );
  return { items: rows.map(toHistoryItem), total: rows.length ? Number(rows[0].total) : 0 };
}

/** DELETE ONE: only if it belongs to this user. Returns false if not found (or not theirs). */
export async function deleteAnalysis(userId: string, id: string): Promise<boolean> {
  const { rowCount } = await query("delete from analyses where id = $1 and user_id = $2", [id, userId]);
  return rowCount === 1;
}

/** CLEAR: delete all of this user's analyses. Returns how many were deleted. */
export async function clearAnalyses(userId: string): Promise<number> {
  const { rowCount } = await query("delete from analyses where user_id = $1", [userId]);
  return rowCount ?? 0;
}
