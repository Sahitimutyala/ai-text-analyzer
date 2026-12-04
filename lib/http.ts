// Small helpers shared by every API route, so all replies have the same shape:
// success → the data, failure → { "error": "message" } (ApiError in lib/types.ts).

import "server-only";
import { DatabaseError } from "./db";
import type { ApiError } from "./types";

export function ok<T>(body: T, status: 200 | 201 = 200) {
  return Response.json(body, { status });
}

export function fail(message: string, status: 400 | 401 | 404 | 409 | 500 | 503) {
  const body: ApiError = { error: message };
  return Response.json(body, { status });
}

export const notSignedIn = () => fail("Please sign in to continue.", 401);

/** Read the request body as JSON. Returns null if it isn't valid JSON. */
export async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const body: unknown = await request.json();
    return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

/** Turn an unexpected error into a reply. Database problems → 503, anything else → 500. */
export function serverError(err: unknown, context: string) {
  if (err instanceof DatabaseError) return fail(err.message, 503);
  console.error(`${context}:`, err);
  return fail("Something went wrong on the server. Please try again.", 500);
}
