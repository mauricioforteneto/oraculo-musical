import { NextResponse } from "next/server";
import { authConfigured } from "@/lib/auth";
import { sameOriginFormRequest } from "@/lib/access";
import { googleAuthorizationUrl } from "@/lib/google-oauth";
import { cookieNames, cookieOptions, createOAuthTransaction, OAUTH_MAX_AGE_SECONDS } from "@/lib/session";

export const runtime = "nodejs";

export async function POST(request: Request) {
  const origin = process.env.APP_ORIGIN;
  if (!sameOriginFormRequest(request, origin)) return new Response("Origem não permitida", { status: 403 });
  if (!authConfigured()) return new Response("Acesso não configurado", { status: 503 });
  // state (CSRF), nonce (ID token replay) and PKCE verifier live only in a short, signed, HttpOnly cookie.
  const { transaction, token, codeChallenge } = createOAuthTransaction(process.env.AUTH_SESSION_SECRET!);
  let url: string;
  try {
    url = googleAuthorizationUrl({ redirectUri: new URL("/auth/callback", origin).toString(), state: transaction.state, nonce: transaction.nonce, codeChallenge });
  } catch {
    return NextResponse.redirect(new URL("/login?error=oauth", origin), 303);
  }
  const response = NextResponse.redirect(url, 303);
  response.cookies.set(cookieNames(origin).oauth, token, cookieOptions(origin, OAUTH_MAX_AGE_SECONDS));
  return response;
}
