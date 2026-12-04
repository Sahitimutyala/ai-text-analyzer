// The home page ("/"). A SERVER Component: it runs on the server for each
// request, checks who is signed in, then hands over to the browser-side
// Analyzer.
//
// Why the <Suspense>: this project uses Next.js Cache Components. Reading the
// session cookie happens per request, so it must sit inside a Suspense
// boundary; the fallback shows instantly while the session is checked.

import { Suspense } from "react";
import { redirect } from "next/navigation";
import Analyzer from "@/components/Analyzer";
import { getCurrentUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import type { PublicUser } from "@/lib/types";

export default function Home() {
  return (
    <Suspense
      fallback={
        <main className="mx-auto flex w-full max-w-xl flex-1 items-center justify-center gap-3 px-4 py-24 text-sm text-pink-600 dark:text-pink-300">
          <span
            aria-hidden="true"
            className="h-5 w-5 animate-spin rounded-full border-2 border-amber-200 border-t-amber-600"
          />
          <span role="status">Loading…</span>
        </main>
      }
    >
      <SignedInAnalyzer />
    </Suspense>
  );
}

async function SignedInAnalyzer() {
  let user: PublicUser | null;
  try {
    user = await getCurrentUser(); // the real check: cookie → sessions table → user
  } catch (err) {
    const message =
      err instanceof DatabaseError ? err.message : "Something went wrong. Please try again.";
    return (
      <main className="mx-auto w-full max-w-xl flex-1 px-4 py-24">
        <div
          role="alert"
          className="rounded-2xl border border-rose-200 bg-rose-50 p-6 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200"
        >
          <p className="font-semibold">The app can&apos;t load right now.</p>
          <p className="mt-1">{message}</p>
        </div>
      </main>
    );
  }

  if (!user) redirect("/signin"); // not signed in (or the session expired)

  // Only the safe fields (id, email, name) are passed to the browser.
  return <Analyzer user={user} />;
}
