import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { authConfigured } from "@/lib/auth";
import { ownerAccess } from "@/lib/access";
import { exchangeGoogleCode } from "@/lib/google-oauth";
import { cookieNames, cookieOptions, createSessionToken, readOAuthTransaction, SESSION_MAX_AGE_SECONDS } from "@/lib/session";

export const runtime = "nodejs";

export async function GET(request: Request) {
  const origin = process.env.APP_ORIGIN;
  if (!origin || !authConfigured()) return new Response("Acesso não configurado", { status: 503 });
  const names = cookieNames(origin);
  const secret = process.env.AUTH_SESSION_SECRET!;
  // Never trust next, Host or forwarded headers for the redirect destination.
  const done = (path: string, session?: string) => {
    const response = NextResponse.redirect(new URL(path, origin), 303);
    response.cookies.set(names.oauth, "", cookieOptions(origin, 0));
    if (session) response.cookies.set(names.session, session, cookieOptions(origin, SESSION_MAX_AGE_SECONDS));
    return response;
  };
  const params = new URL(request.url).searchParams;
  const code = params.get("code");
  if (params.has("error") || !code || code.length > 4096) return done("/login?error=oauth");
  const transaction = readOAuthTransaction(secret, (await cookies()).get(names.oauth)?.value, params.get("state"));
  if (!transaction) return done("/login?error=oauth");

  let identity;
  try {
    identity = await exchangeGoogleCode({ redirectUri: new URL("/auth/callback", origin).toString(), code, codeVerifier: transaction.verifier });
  } catch {
    return done("/login?error=oauth");
  }
  if (identity.nonce !== transaction.nonce) return done("/login?error=oauth");
  // Another Google account never receives a session cookie.
  if (ownerAccess(process.env.OWNER_GOOGLE_SUB, identity.sub) !== "allowed") return done("/login?error=access");
  return done("/", createSessionToken(secret, identity.sub));
}
