// POST /api/auth/signup   body: { email, password, name? }
// Creates the account, signs the user in (sets the session cookie), returns the user.

import { AuthError, createSession, signUp } from "@/lib/auth";
import { fail, ok, readJson, serverError } from "@/lib/http";

export async function POST(request: Request) {
  const body = await readJson(request);
  if (!body) return fail("Request body must be valid JSON.", 400);

  try {
    const user = await signUp({ email: body.email, password: body.password, name: body.name });
    await createSession(user.id);
    return ok({ user }, 201);
  } catch (err) {
    if (err instanceof AuthError) return fail(err.message, err.status);
    return serverError(err, "Sign-up failed");
  }
}
