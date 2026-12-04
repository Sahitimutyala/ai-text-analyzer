// DELETE /api/analyses/<id>
// Deletes one saved analysis, but only if it belongs to the signed-in user.

import { deleteAnalysis } from "@/lib/analysesRepo";
import { getCurrentUser } from "@/lib/auth";
import { fail, notSignedIn, ok, serverError } from "@/lib/http";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function DELETE(_request: Request, ctx: RouteContext<"/api/analyses/[id]">) {
  const { id } = await ctx.params;
  // Not a uuid → it can't be a real id. Answer 404 without asking the database.
  if (!UUID.test(id)) return fail("Analysis not found.", 404);

  try {
    const user = await getCurrentUser();
    if (!user) return notSignedIn();
    // Same 404 for "doesn't exist" and "belongs to someone else": don't reveal which.
    if (!(await deleteAnalysis(user.id, id))) return fail("Analysis not found.", 404);
    return ok({ deleted: id });
  } catch (err) {
    return serverError(err, "Deleting an analysis failed");
  }
}
