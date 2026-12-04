// The analyzer screen. It OWNS the state and runs every flow: analyze, open a
// saved analysis, search/filter/sort, delete, clear, sign out.
// The other components only display things. This file decides what happens.
//
// app/page.tsx (a Server Component) checks the session first and only renders
// this for a signed-in user, passing that user in as a prop.
//
// "use client" because it uses state and reacts to clicks, which only happens
// in the browser.
"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import TextInput from "./TextInput";
import AnalysisResults from "./AnalysisResults";
import LoadingState from "./LoadingState";
import ErrorMessage from "./ErrorMessage";
import RecentAnalyses from "./RecentAnalyses";
import { errorMessage, useHistory } from "@/lib/history";
import {
  DEFAULT_VIEW,
  type AnalysisResult,
  type AnalyzeResponse,
  type ApiError,
  type HistoryItem,
  type HistoryView,
  type PublicUser,
} from "@/lib/types";

export default function Analyzer({ user }: { user: PublicUser }) {
  const router = useRouter();

  /** Go to the sign-in page, and make Next.js forget the signed-in page it had loaded. */
  function goToSignIn() {
    router.replace("/signin");
    router.refresh();
  }

  // The analysis on screen:
  const [text, setText] = useState(""); // what the user typed
  const [isLoading, setIsLoading] = useState(false); // waiting for the AI?
  const [result, setResult] = useState<AnalysisResult | null>(null); // last success
  const [error, setError] = useState<string | null>(null); // last error
  const [notice, setNotice] = useState<string | null>(null); // e.g. "couldn't save to history"

  // History (stored in PostgreSQL, loaded through /api/analyses):
  const [view, setView] = useState<HistoryView>(DEFAULT_VIEW); // search, filter, sort
  const history = useHistory(view);
  const [historyActionError, setHistoryActionError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null); // which saved item is shown
  const resultsRef = useRef<HTMLElement>(null); // used to scroll the results into view
  const [isSigningOut, setIsSigningOut] = useState(false);

  function handleViewChange(change: Partial<HistoryView>) {
    setView((v) => ({ ...v, ...change }));
  }

  /** Show a saved analysis. It's already in memory: no AI call, no database call. */
  function handleSelectHistory(item: HistoryItem) {
    setText(item.text);
    setResult(item.result);
    setError(null);
    setNotice(null);
    setSelectedId(item.id);
    // On phones the results are above the history, so scroll up to them.
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  async function handleDeleteHistory(id: string) {
    setHistoryActionError(null);
    try {
      await history.remove(id); // DELETE /api/analyses/<id>, then reload the list
      if (id === selectedId) setSelectedId(null);
    } catch (err) {
      setHistoryActionError(errorMessage(err, "Couldn't delete that analysis."));
    }
  }

  async function handleClearHistory() {
    if (!window.confirm("Delete all your saved analyses? This can't be undone.")) return;
    setHistoryActionError(null);
    try {
      await history.clear(); // DELETE /api/analyses, then reload the list
      setSelectedId(null);
    } catch (err) {
      setHistoryActionError(errorMessage(err, "Couldn't clear your history."));
    }
  }

  async function handleSignOut() {
    setIsSigningOut(true);
    try {
      await fetch("/api/auth/signout", { method: "POST" });
    } finally {
      goToSignIn(); // even if the request failed, the server removes the cookie when it can
    }
  }

  async function handleAnalyze() {
    // Quick check in the browser. No need to bother the server.
    if (text.trim().length === 0) {
      setResult(null);
      setError("Please enter some text to analyze.");
      return;
    }

    // Enter the loading state and clear old output.
    setIsLoading(true);
    setResult(null);
    setError(null);
    setNotice(null);
    setSelectedId(null);

    try {
      // Call OUR endpoint. The server checks the session, asks the AI and saves the result.
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });
      if (response.status === 401) {
        goToSignIn(); // session expired
        return;
      }
      const data: AnalyzeResponse | ApiError = await response.json();

      if (!response.ok || "error" in data) {
        setError("error" in data ? data.error : "Unexpected server response.");
        return;
      }
      setResult(data.result);

      if (data.saved) {
        // Saved in PostgreSQL: highlight it, and show the full list again
        // (clear any search/filter so the new item is visible).
        setSelectedId(data.saved.id);
        setView(DEFAULT_VIEW);
        history.reload();
      } else {
        setNotice(data.historyError ?? "This result couldn't be saved to your history.");
      }
    } catch {
      // fetch() itself failed: offline, server down, or a non-JSON reply.
      setError("Could not reach the server. Please check your connection and try again.");
    } finally {
      // Always leave the loading state, success or failure.
      setIsLoading(false);
    }
  }

  return (
    <main className="mx-auto w-full max-w-6xl flex-1 px-4 py-10 sm:px-6 lg:py-16">
      {/* Who is signed in, and a way out. */}
      <div className="mb-6 flex flex-wrap items-center justify-end gap-3 text-sm">
        <span className="text-pink-900/70 dark:text-pink-200/80">
          Signed in as <strong className="font-semibold">{user.name || user.email}</strong>
        </span>
        <button
          type="button"
          onClick={handleSignOut}
          disabled={isSigningOut}
          className="rounded-xl border border-pink-200 bg-white px-3 py-1.5 font-medium text-pink-700 transition hover:border-pink-400 disabled:opacity-60 dark:border-pink-700 dark:bg-pink-900 dark:text-pink-200"
        >
          {isSigningOut ? "Signing out…" : "Sign out"}
        </button>
      </div>

      <header className="mb-8 text-center lg:mb-12">
        {/* Gradient text: paint a pink→amber background, clip it to the letters, make the text itself transparent. */}
        <h1 className="bg-linear-to-r from-pink-600 to-amber-500 bg-clip-text pb-1 text-3xl font-bold tracking-tight text-transparent sm:text-5xl dark:from-pink-400 dark:to-amber-300">
          AI Text Analyzer
        </h1>
        <p className="mt-2 text-pink-900/70 dark:text-pink-200/80">
          Get a summary, sentiment, key topics and a suggested reply for any
          text.
        </p>
        <p className="mt-4 inline-block rounded-full border border-amber-200 bg-amber-50 px-3 py-1 text-xs font-medium text-amber-700 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-300">
          Powered by OpenAI · results are AI-generated and may contain mistakes
        </p>
      </header>

      {/* One column on phones, two columns (input | results) on large screens. */}
      <div className="grid gap-6 lg:grid-cols-2 lg:items-start">
        <TextInput
          text={text}
          isLoading={isLoading}
          onTextChange={setText}
          onAnalyze={handleAnalyze}
        />

        {/* React shows exactly one of these, based on the state. */}
        <section ref={resultsRef} aria-live="polite" className="scroll-mt-4">
          {isLoading && <LoadingState />}
          {!isLoading && error && <ErrorMessage message={error} />}
          {!isLoading && result && (
            <>
              {notice && (
                <p
                  role="status"
                  className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-2 text-sm text-amber-800 dark:border-amber-800 dark:bg-amber-950 dark:text-amber-200"
                >
                  {notice}
                </p>
              )}
              <AnalysisResults result={result} />
            </>
          )}
          {!isLoading && !error && !result && (
            <div className="rounded-2xl border-2 border-dashed border-pink-300 bg-white/60 p-10 text-center text-sm text-pink-500 dark:border-pink-700 dark:bg-pink-950/40 dark:text-pink-300">
              Your analysis will appear here.
            </div>
          )}
        </section>
      </div>

      {/* The signed-in user's saved analyses, from PostgreSQL. */}
      <RecentAnalyses
        items={history.items}
        total={history.total}
        view={view}
        onViewChange={handleViewChange}
        isLoading={history.isLoading}
        isFirstLoad={history.isFirstLoad}
        error={historyActionError ?? history.error}
        onRetry={() => {
          setHistoryActionError(null);
          history.reload();
        }}
        selectedId={selectedId}
        disabled={isLoading}
        onSelect={handleSelectHistory}
        onDelete={handleDeleteHistory}
        onClear={handleClearHistory}
      />
    </main>
  );
}
