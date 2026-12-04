// GET    /api/analyses?q=refund&sentiment=Negative&sort=oldest
//        → { items, total }: the signed-in user's saved analyses, searched,
//          filtered and sorted by the database.
// DELETE /api/analyses
//        → clears the signed-in user's whole history.

import { clearAnalyses, listAnalyses } from "@/lib/analysesRepo";
import { getCurrentUser } from "@/lib/auth";
import { fail, notSignedIn, ok, serverError } from "@/lib/http";
import { MAX_QUERY_LENGTH, SENTIMENTS, type HistoryView, type Sentiment } from "@/lib/types";

export async function GET(request: Request) {
  // Validate the URL parameters. Anything unexpected is rejected, not guessed.
  const params = new URL(request.url).searchParams;
  const query = params.get("q") ?? "";
  const sentiment = params.get("sentiment") ?? "All";
  const sort = params.get("sort") ?? "newest";

  if (query.length > MAX_QUERY_LENGTH) {
    return fail(`Search text must be at most ${MAX_QUERY_LENGTH} characters.`, 400);
  }
  if (sentiment !== "All" && !SENTIMENTS.includes(sentiment as Sentiment)) {
    return fail("sentiment must be All, Positive, Negative or Neutral.", 400);
  }
  if (sort !== "newest" && sort !== "oldest") {
    return fail("sort must be newest or oldest.", 400);
  }

  try {
    const user = await getCurrentUser();
    if (!user) return notSignedIn();
    const view = { query, sentiment, sort } as HistoryView;
    return ok(await listAnalyses(user.id, view));
  } catch (err) {
    return serverError(err, "Loading history failed");
  }
}

export async function DELETE() {
  try {
    const user = await getCurrentUser();
    if (!user) return notSignedIn();
    return ok({ deleted: await clearAnalyses(user.id) });
  } catch (err) {
    return serverError(err, "Clearing history failed");
  }
}
