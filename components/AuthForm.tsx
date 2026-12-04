// The sign-in / sign-up form. One component, two modes.
//
// It sends the email and password to our API (/api/auth/signin or /signup).
// The server checks them against the `users` table and, if they're right,
// sets the session cookie. Then we go to the analyzer page.
"use client";

import { useId, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { MAX_NAME_LENGTH, MAX_PASSWORD_LENGTH, MIN_PASSWORD_LENGTH, type ApiError } from "@/lib/types";

type Mode = "signin" | "signup";

const COPY: Record<Mode, { title: string; subtitle: string; button: string; busy: string }> = {
  signin: {
    title: "Welcome back",
    subtitle: "Sign in to analyze text and see your saved analyses.",
    button: "Sign in",
    busy: "Signing in…",
  },
  signup: {
    title: "Create your account",
    subtitle: "Your analyses are saved to your account, so you can find them later.",
    button: "Create account",
    busy: "Creating account…",
  },
};

const inputClass =
  "w-full rounded-xl border border-pink-300 bg-pink-50 px-3 py-2.5 text-sm text-pink-800 outline-none transition placeholder:text-pink-400 focus:border-amber-500 focus:ring-2 focus:ring-amber-200 disabled:opacity-60 dark:border-pink-700 dark:bg-pink-950 dark:text-pink-100 dark:focus:ring-amber-900";
const labelClass = "mb-1 block text-sm font-semibold text-pink-700 dark:text-pink-200";

export default function AuthForm({ mode }: { mode: Mode }) {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const copy = COPY[mode];
  const router = useRouter();
  // Unique ids: Next.js can keep the previous page (e.g. the sign-in form) alive
  // but hidden, so fixed ids like "email" would appear twice in the document.
  const id = useId();

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); // handle it here instead of a full-page form post

    // Quick browser check (the server checks again; this is just faster feedback).
    if (mode === "signup" && password.length < MIN_PASSWORD_LENGTH) {
      setError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`);
      return;
    }

    setIsSubmitting(true);
    setError(null);
    try {
      const response = await fetch(`/api/auth/${mode}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(mode === "signup" ? { name, email, password } : { email, password }),
      });
      if (!response.ok) {
        const data = (await response.json().catch(() => null)) as ApiError | null;
        setError(data?.error ?? "Something went wrong. Please try again.");
        setIsSubmitting(false);
        return;
      }
      // Success: the cookie is set. Go to the analyzer; refresh() makes Next.js
      // load "/" fresh from the server, now as a signed-in user.
      router.replace("/");
      router.refresh();
    } catch {
      setError("Could not reach the server. Please check your connection and try again.");
      setIsSubmitting(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-md flex-1 flex-col justify-center px-4 py-12">
      <p className="mb-6 text-center">
        <span className="bg-linear-to-r from-pink-600 to-amber-500 bg-clip-text text-2xl font-bold tracking-tight text-transparent dark:from-pink-400 dark:to-amber-300">
          AI Text Analyzer
        </span>
      </p>

      <section className="rounded-2xl border border-pink-200 bg-white p-6 shadow-sm sm:p-8 dark:border-pink-800 dark:bg-pink-900">
        <h1 className="text-xl font-semibold text-pink-900 dark:text-pink-50">{copy.title}</h1>
        <p className="mt-1 text-sm text-pink-900/70 dark:text-pink-200/80">{copy.subtitle}</p>

        <form onSubmit={handleSubmit} className="mt-6 flex flex-col gap-4">
          {mode === "signup" && (
            <div>
              <label htmlFor={`${id}-name`} className={labelClass}>
                Name <span className="font-normal text-pink-900/50 dark:text-pink-200/60">(optional)</span>
              </label>
              <input
                id={`${id}-name`}
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={MAX_NAME_LENGTH}
                disabled={isSubmitting}
                className={inputClass}
              />
            </div>
          )}

          <div>
            <label htmlFor={`${id}-email`} className={labelClass}>
              Email
            </label>
            <input
              id={`${id}-email`}
              type="email"
              autoComplete="email"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              disabled={isSubmitting}
              placeholder="you@example.com"
              className={inputClass}
            />
          </div>

          <div>
            <label htmlFor={`${id}-password`} className={labelClass}>
              Password
            </label>
            <input
              id={`${id}-password`}
              type="password"
              // Lets password managers fill in (signin) or suggest (signup) the right password.
              autoComplete={mode === "signup" ? "new-password" : "current-password"}
              required
              minLength={mode === "signup" ? MIN_PASSWORD_LENGTH : undefined}
              maxLength={MAX_PASSWORD_LENGTH}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              disabled={isSubmitting}
              aria-describedby={mode === "signup" ? `${id}-password-hint` : undefined}
              className={inputClass}
            />
            {mode === "signup" && (
              <p id={`${id}-password-hint`} className="mt-1 text-xs text-pink-900/60 dark:text-pink-200/70">
                At least {MIN_PASSWORD_LENGTH} characters.
              </p>
            )}
          </div>

          {error && (
            <p
              role="alert"
              className="rounded-xl border border-rose-200 bg-rose-50 px-4 py-2.5 text-sm text-rose-700 dark:border-rose-800 dark:bg-rose-950 dark:text-rose-200"
            >
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={isSubmitting}
            className="mt-2 rounded-xl bg-amber-600 px-4 py-2.5 text-sm font-semibold text-white shadow-sm transition hover:bg-amber-700 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {isSubmitting ? copy.busy : copy.button}
          </button>
        </form>
      </section>

      <p className="mt-6 text-center text-sm text-pink-900/70 dark:text-pink-200/80">
        {mode === "signin" ? "New here? " : "Already have an account? "}
        <Link
          href={mode === "signin" ? "/signup" : "/signin"}
          className="font-semibold text-amber-600 underline-offset-2 hover:underline dark:text-amber-400"
        >
          {mode === "signin" ? "Create an account" : "Sign in"}
        </Link>
      </p>
    </main>
  );
}
