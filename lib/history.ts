// Analysis history, loaded from OUR API, which reads it from PostgreSQL.
// (It used to live in the browser's localStorage. See DATABASE_DESIGN.md.)
//
// Runs in the BROWSER. It never talks to the database directly; it calls:
//   GET    /api/analyses?q=&sentiment=&sort=   → load (search/filter/sort done in SQL)
//   DELETE /api/analyses/<id>                  → delete one
//   DELETE /api/analyses                       → clear all
// The server works out WHO you are from the session cookie.

"use client";

import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { HistoryItem, HistoryPage, HistoryView } from "./types";

const SEARCH_DELAY_MS = 300; // wait until the user pauses typing before searching

/** A failed request, with a message that's safe to show. */
class HistoryError extends Error {}
/** The server answered 401: the session expired or the user signed out elsewhere. */
class SignedOutError extends HistoryError {}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(url, init);
  } catch (err) {
    if (err instanceof DOMException && err.name === "AbortError") throw err;
    throw new HistoryError("Couldn't reach the server. Check your connection and try again.");
  }
  if (response.status === 401) throw new SignedOutError("Please sign in again.");

  const data: unknown = await response.json().catch(() => null);
  const serverError =
    typeof data === "object" && data !== null && "error" in data ? String(data.error) : null;
  if (!response.ok || data === null || serverError) {
    throw new HistoryError(serverError ?? "Unexpected server response.");
  }
  return data as T;
}

function toUrl(view: HistoryView): string {
  const params = new URLSearchParams({ sort: view.sort });
  if (view.query.trim()) params.set("q", view.query.trim());
  if (view.sentiment !== "All") params.set("sentiment", view.sentiment);
  return `/api/analyses?${params}`;
}

/**
 * React hook: the signed-in user's history for the current search/filter/sort.
 * Re-fetches whenever `view` changes (search after a short pause) or reload() is called.
 */
export function useHistory(view: HistoryView) {
  const router = useRouter();
  // Signed out (session expired)? Go to the sign-in page.
  const handleSignedOut = useCallback(
    (err: unknown) => {
      if (err instanceof SignedOutError) {
        router.replace("/signin");
        router.refresh();
      }
    },
    [router],
  );

  // The search text the server should use: lags behind typing by SEARCH_DELAY_MS.
  const [debouncedQuery, setDebouncedQuery] = useState(view.query);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(view.query), SEARCH_DELAY_MS);
    return () => clearTimeout(timer); // typed again → restart the wait
  }, [view.query]);

  const [version, setVersion] = useState(0); // bump to force a reload
  const url = toUrl({ ...view, query: debouncedQuery });
  const requestKey = `${url}#${version}`;

  // What the last finished request returned, and which request that was.
  const [state, setState] = useState<{
    key: string | null;
    page: HistoryPage | null;
    error: string | null;
  }>({ key: null, page: null, error: null });

  useEffect(() => {
    const controller = new AbortController(); // cancels this request if a newer one starts
    request<HistoryPage>(url, { signal: controller.signal })
      .then((page) => setState({ key: requestKey, page, error: null }))
      .catch((err) => {
        if (controller.signal.aborted) return;
        handleSignedOut(err);
        const message = err instanceof HistoryError ? err.message : "Couldn't load your history.";
        setState((s) => ({ key: requestKey, page: s.page, error: message }));
      });
    return () => controller.abort();
  }, [url, requestKey, handleSignedOut]);

  const reload = useCallback(() => setVersion((v) => v + 1), []);

  /** Run a DELETE request, then reload the list. Throws a HistoryError with a friendly message. */
  const mutate = useCallback(
    async (url: string) => {
      try {
        await request(url, { method: "DELETE" });
      } catch (err) {
        handleSignedOut(err);
        throw err;
      }
      reload();
    },
    [reload, handleSignedOut],
  );

  /** DELETE one analysis. */
  const remove = useCallback(
    (id: string) => mutate(`/api/analyses/${encodeURIComponent(id)}`),
    [mutate],
  );

  /** DELETE all analyses. */
  const clear = useCallback(() => mutate("/api/analyses"), [mutate]);

  return {
    items: state.page?.items ?? ([] as HistoryItem[]),
    total: state.page?.total ?? 0,
    // Loading = the newest request hasn't finished yet (or the user is mid-typing).
    isLoading: state.key !== requestKey || debouncedQuery !== view.query,
    isFirstLoad: state.page === null && state.error === null,
    error: state.key === requestKey ? state.error : null,
    reload,
    remove,
    clear,
  };
}

/** Turn any thrown value into a message for the user. */
export function errorMessage(err: unknown, fallback: string): string {
  return err instanceof HistoryError ? err.message : fallback;
}
