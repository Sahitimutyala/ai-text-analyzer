// Proxy (called "middleware" before Next.js 16): runs BEFORE a page loads.
//
// A quick, OPTIMISTIC check: visiting "/" with no session cookie at all goes
// straight to /signin, without rendering anything. It only looks at whether the
// cookie exists; it does NOT check the database (that would slow every request).
//
// The REAL check is getCurrentUser() in lib/auth.ts, used by app/page.tsx and
// every API route. If the cookie exists but is expired or fake, that's where
// it's caught.

import { NextResponse, type NextRequest } from "next/server";

const SESSION_COOKIE = "ata_session"; // same name as in lib/auth.ts

export function proxy(request: NextRequest) {
  if (!request.cookies.has(SESSION_COOKIE)) {
    return NextResponse.redirect(new URL("/signin", request.url));
  }
  return NextResponse.next();
}

// Only run for the analyzer page. API routes answer 401 themselves; the sign-in
// and sign-up pages must always be reachable.
export const config = {
  matcher: ["/"],
};
