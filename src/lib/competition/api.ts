import { SeasonError } from "@/lib/seasons/context";
import { ownerSession } from "@/lib/auth";
import { sameOrigin } from "@/lib/access";
import { competitionFailure } from "./service";

export const noStore = { "Cache-Control": "private, no-store, max-age=0" };
export async function ownerForCompetition(request: Request) {
  if (!sameOrigin(request.headers.get("origin"), process.env.APP_ORIGIN)) return { response: Response.json({ error: "ORIGIN_REJECTED" }, { status: 403, headers: noStore }) };
  const { access, userId } = await ownerSession();
  if (access === "unconfigured") return { response: Response.json({ error: "AUTH_NOT_CONFIGURED" }, { status: 401, headers: noStore }) };
  if (access !== "allowed") return { response: Response.json({ error: access === "forbidden" ? "FORBIDDEN" : "UNAUTHENTICATED" }, { status: access === "forbidden" ? 403 : 401, headers: noStore }) };
  return { userId: userId! };
}
export function competitionResponse(error: unknown) {
  if (error instanceof SeasonError) return Response.json({ error: error.code }, {status: ["SOURCE_CONFIGURATION_INVALID","SOURCE_NOT_CONFIGURED"].includes(error.code) ? 503 : 400, headers:noStore});
  const { code, status } = competitionFailure(error);
  return Response.json({ error: code }, { status, headers: noStore });
}
