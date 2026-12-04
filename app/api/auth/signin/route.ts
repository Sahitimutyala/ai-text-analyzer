// POST /api/auth/signin   body: { email, password }
// Checks the password, starts a session (sets the cookie), returns the user.

import { AuthError, createSession, signIn } from "@/lib/auth";
import { fail, ok, readJson, serverError } from "@/lib/http";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body) return fail("Request body must be valid JSON.", 400);

  try {
    const user = await signIn({ email: body.email, password: body.password });
    await createSession(user.id);
    return ok({ user });
  } catch (err) {
    if (err instanceof AuthError) return fail(err.message, err.status);
    return serverError(err, "Sign-in failed");
  }
}
