// POST /api/auth/signout
// Deletes the session from the database and removes the cookie.

import { signOut } from "@/lib/auth";
import { ok, serverError } from "@/lib/http";

export async function POST() {
  try {
    await signOut();
    return ok({ signedOut: true });
  } catch (err) {
    return serverError(err, "Sign-out failed"); // the cookie is removed even in this case
  }
}
