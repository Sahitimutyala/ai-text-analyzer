// Our AI endpoint: POST /api/analyze   body: { text }
//
// This code runs ONLY on the server, never in the browser, so the OpenAI key
// and the database connection stay secret.
//
// Steps: 1. who is signed in?  2. read + validate the text  3. ask the AI
//        4. save the result in PostgreSQL  5. reply with { result, saved }

import { createAnalysis } from "@/lib/analysesRepo";
import { AnalysisError, analyzeText, currentModel } from "@/lib/analyzer";
import { getCurrentUser } from "@/lib/auth";
import { DatabaseError } from "@/lib/db";
import { fail, notSignedIn, ok, readJson, serverError } from "@/lib/http";
import { MAX_TEXT_LENGTH, type AnalyzeResponse, type PublicUser } from "@/lib/types";

export async function POST(request: Request) {
  // 1. Only signed-in users can analyze. This also stops strangers from
  //    spending our OpenAI credit by calling this URL directly.
  let user: PublicUser | null;
  try {
    user = await getCurrentUser();
  } catch (err) {
    return serverError(err, "Checking the session failed");
  }
  if (!user) return notSignedIn();

  // 2. Parse and validate. Never trust the browser: someone could call this
  //    endpoint directly (for example with curl), skipping the page's checks.
  const body = await readJson(request);
  if (!body) return fail("Request body must be valid JSON.", 400);
  const text = body.text;
  if (typeof text !== "string" || text.trim().length === 0) {
    return fail("Please enter some text to analyze.", 400);
  }
  if (text.length > MAX_TEXT_LENGTH) {
    return fail(`Text is too long. Please keep it under ${MAX_TEXT_LENGTH} characters.`, 400);
  }
  const cleanText = text.trim();

  // 3. Analyze. AnalysisError messages are written to be shown to users.
  let result;
  try {
    result = await analyzeText(cleanText);
  } catch (err) {
    if (err instanceof AnalysisError) return fail(err.message, 500);
    console.error("Analysis failed:", err);
    return fail("Something went wrong while analyzing your text. Please try again.", 500);
  }

  // 4. Save to the database. If saving fails, the user still gets the result
  //    they waited for (the AI part keeps working); the page shows a small note.
  const response: AnalyzeResponse = { result, saved: null };
  try {
    response.saved = await createAnalysis(user.id, cleanText, result, currentModel());
  } catch (err) {
    console.error("Saving the analysis failed:", err);
    response.historyError =
      err instanceof DatabaseError
        ? "This result couldn't be saved to your history because the database is unavailable."
        : "This result couldn't be saved to your history.";
  }

  // 5. Reply.
  return ok(response);
}
