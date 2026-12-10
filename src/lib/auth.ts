import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { ownerAccess, type Access } from "./access";
import { cookieNames, readSessionToken, sessionSecretValid } from "./session";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Direct Google login (OpenID Connect). OWNER_GOOGLE_SUB authenticates the
// owner; OWNER_USER_ID stays the internal UUID already recorded in
// requested_by / frozen_by / selected_by, so history keeps the same actor.
export function authConfigured() {
  return Boolean(process.env.APP_ORIGIN && process.env.GOOGLE_OAUTH_CLIENT_ID && process.env.GOOGLE_OAUTH_CLIENT_SECRET
    && sessionSecretValid(process.env.AUTH_SESSION_SECRET) && process.env.OWNER_GOOGLE_SUB?.trim()
    && UUID.test(process.env.OWNER_USER_ID ?? ""));
}

export type OwnerCheck = { access: Access; userId?: string };

// Each page and handler authorizes independently; the proxy only sets headers.
export async function ownerSession(): Promise<OwnerCheck> {
  if (!authConfigured()) return { access: "unconfigured" };
  const jar = await cookies();
  const session = readSessionToken(process.env.AUTH_SESSION_SECRET!, jar.get(cookieNames(process.env.APP_ORIGIN).session)?.value);
  const access = ownerAccess(process.env.OWNER_GOOGLE_SUB, session?.sub);
  return access === "allowed" ? { access, userId: process.env.OWNER_USER_ID! } : { access };
}

export async function requireOwner() {
  const { access, userId } = await ownerSession();
  if (access !== "allowed") redirect(access === "forbidden" ? "/login?error=access" : "/login");
  return { id: userId! };
}
