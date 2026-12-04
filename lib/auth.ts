// Accounts and sessions: sign up, sign in, "who is signed in?", sign out. SERVER ONLY.
//
// How a session works:
//   1. Sign-in succeeds → we make a long random TOKEN (like a ticket number).
//   2. The browser gets the token in an httpOnly cookie. Page JavaScript can't
//      read it; the browser just sends it back with every request to our site.
//   3. The database stores only a SHA-256 HASH of the token in `sessions`, with
//      the user_id and an expiry date.
//   4. On each request, getCurrentUser() hashes the cookie's token and looks it
//      up. Found and not expired → that user is signed in.
//   5. Sign-out deletes the row and the cookie, so the token stops working.

import "server-only";
import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { isPgError, query } from "./db";
import { getDummyHash, hashPassword, verifyPassword } from "./password";
import {
  MAX_NAME_LENGTH,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  type PublicUser,
} from "./types";

export const SESSION_COOKIE = "ata_session";
const SESSION_DAYS = 7;

/** An expected problem (bad input, email taken…). Message is safe to show; status is the HTTP code. */
export class AuthError extends Error {
  constructor(message: string, public status: 400 | 401 | 409) {
    super(message);
  }
}

// ─── Input checks ──────────────────────────────────────────────────────────

/** Trim and lower-case, so "  Asha@Example.com " and "asha@example.com" are the same account. */
function normalizeEmail(value: unknown): string {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function checkEmail(email: string) {
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 254) {
    throw new AuthError("Please enter a valid email address.", 400);
  }
}

function checkPassword(password: unknown): asserts password is string {
  if (typeof password !== "string" || password.length < MIN_PASSWORD_LENGTH) {
    throw new AuthError(`Password must be at least ${MIN_PASSWORD_LENGTH} characters.`, 400);
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new AuthError(`Password must be at most ${MAX_PASSWORD_LENGTH} characters.`, 400);
  }
}

// ─── Sign up / sign in ─────────────────────────────────────────────────────

/** Create an account. Throws AuthError for bad input or an email that's already used. */
export async function signUp(input: { email: unknown; password: unknown; name: unknown }): Promise<PublicUser> {
  const email = normalizeEmail(input.email);
  checkEmail(email);
  checkPassword(input.password);
  const name = typeof input.name === "string" ? input.name.trim().slice(0, MAX_NAME_LENGTH) : "";

  const passwordHash = await hashPassword(input.password);
  try {
    const { rows } = await query<PublicUser>(
      `insert into users (email, name, password_hash)
       values ($1, $2, $3)
       returning id, email, name`,
      [email, name || null, passwordHash],
    );
    return rows[0];
  } catch (err) {
    // 23505 = unique_violation: our users_email_lower_key index found the email.
    if (isPgError(err) && err.code === "23505") {
      throw new AuthError("An account with this email already exists. Try signing in.", 409);
    }
    throw err;
  }
}

/** Check an email and password. Returns the user, or throws AuthError(401). */
export async function signIn(input: { email: unknown; password: unknown }): Promise<PublicUser> {
  const email = normalizeEmail(input.email);
  const password = typeof input.password === "string" ? input.password : "";
  // Same message for "no such email" and "wrong password", so the form doesn't
  // reveal which emails have accounts.
  const wrong = new AuthError("Incorrect email or password.", 401);
  if (!email || !password || password.length > MAX_PASSWORD_LENGTH) throw wrong;

  const { rows } = await query<PublicUser & { password_hash: string }>(
    "select id, email, name, password_hash from users where lower(email) = $1",
    [email],
  );
  const user = rows[0];
  // Hash even when the user doesn't exist, so both cases take the same time.
  const ok = await verifyPassword(password, user?.password_hash ?? (await getDummyHash()));
  if (!user || !ok) throw wrong;
  return { id: user.id, email: user.email, name: user.name };
}

// ─── Sessions ──────────────────────────────────────────────────────────────

function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

/** Start a session for this user: save it in the database and set the cookie. */
export async function createSession(userId: string): Promise<void> {
  const token = randomBytes(32).toString("base64url"); // 256 random bits: unguessable
  const expiresAt = new Date(Date.now() + SESSION_DAYS * 24 * 60 * 60 * 1000);

  await query("insert into sessions (user_id, token_hash, expires_at) values ($1, $2, $3)", [
    userId,
    hashToken(token),
    expiresAt,
  ]);
  // Housekeeping: remove this user's expired sessions.
  await query("delete from sessions where user_id = $1 and expires_at < now()", [userId]);

  (await cookies()).set(SESSION_COOKIE, token, {
    httpOnly: true, // JavaScript in the page can't read it
    secure: process.env.NODE_ENV === "production", // HTTPS only when deployed
    sameSite: "lax", // not sent on POSTs from other websites (basic CSRF protection)
    path: "/",
    expires: expiresAt,
  });
}

/**
 * Who is signed in? Returns the user, or null if there's no valid session.
 * Every protected page and API route calls this. It's the real security check.
 */
export async function getCurrentUser(): Promise<PublicUser | null> {
  const token = (await cookies()).get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const { rows } = await query<PublicUser>(
    `select u.id, u.email, u.name
     from sessions s
     join users u on u.id = s.user_id
     where s.token_hash = $1 and s.expires_at > now()`,
    [hashToken(token)],
  );
  return rows[0] ?? null;
}

/** Sign out: delete the session row (so the token is dead) and the cookie. */
export async function signOut(): Promise<void> {
  const cookieStore = await cookies();
  const token = cookieStore.get(SESSION_COOKIE)?.value;
  try {
    if (token) await query("delete from sessions where token_hash = $1", [hashToken(token)]);
  } finally {
    cookieStore.delete(SESSION_COOKIE); // always remove the cookie, even if the database is down
  }
}
