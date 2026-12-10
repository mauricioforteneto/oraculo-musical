import "server-only";
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Signed, HttpOnly cookies. No server-side session store: rotating
// AUTH_SESSION_SECRET or OWNER_GOOGLE_SUB invalidates every existing session.
export const SESSION_MAX_AGE_SECONDS = 14 * 24 * 60 * 60;
export const OAUTH_MAX_AGE_SECONDS = 10 * 60;
const MIN_SECRET_LENGTH = 32;

type Purpose = "session" | "oauth";
export type SessionPayload = { v: 1; sub: string; iat: number; exp: number };
export type OAuthTransaction = { v: 1; state: string; verifier: string; nonce: string; exp: number };

export function sessionSecretValid(secret: string | undefined): secret is string {
  return typeof secret === "string" && secret.length >= MIN_SECRET_LENGTH;
}

const encode = (value: Buffer | string) => Buffer.from(value).toString("base64url");
const mac = (secret: string, purpose: Purpose, body: string) =>
  createHmac("sha256", secret).update(`oraculo.${purpose}.v1.`).update(body).digest();

function seal(secret: string, purpose: Purpose, value: object): string {
  const body = encode(JSON.stringify(value));
  return `${body}.${encode(mac(secret, purpose, body))}`;
}

function open(secret: string, purpose: Purpose, token: string | undefined, now: number): Record<string, unknown> | null {
  if (!token || token.length > 2048) return null;
  const [body, signature, extra] = token.split(".");
  if (!body || !signature || extra !== undefined) return null;
  const expected = mac(secret, purpose, body);
  const actual = Buffer.from(signature, "base64url");
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
  try {
    const value = JSON.parse(Buffer.from(body, "base64url").toString("utf8"));
    if (!value || typeof value !== "object" || value.v !== 1 || typeof value.exp !== "number" || value.exp <= now) return null;
    return value;
  } catch { return null; }
}

const nowSeconds = () => Math.floor(Date.now() / 1000);

export function createSessionToken(secret: string, sub: string, now = nowSeconds()): string {
  return seal(secret, "session", { v: 1, sub, iat: now, exp: now + SESSION_MAX_AGE_SECONDS } satisfies SessionPayload);
}

export function readSessionToken(secret: string, token: string | undefined, now = nowSeconds()): SessionPayload | null {
  const value = open(secret, "session", token, now);
  if (!value || typeof value.sub !== "string" || !value.sub || typeof value.iat !== "number" || value.iat > now + 60) return null;
  return value as SessionPayload;
}

const random = () => randomBytes(32).toString("base64url");

export function createOAuthTransaction(secret: string, now = nowSeconds()) {
  const transaction: OAuthTransaction = { v: 1, state: random(), verifier: random(), nonce: random(), exp: now + OAUTH_MAX_AGE_SECONDS };
  return {
    transaction,
    token: seal(secret, "oauth", transaction),
    codeChallenge: createHash("sha256").update(transaction.verifier).digest("base64url"),
  };
}

export function readOAuthTransaction(secret: string, token: string | undefined, state: string | null, now = nowSeconds()): OAuthTransaction | null {
  const value = open(secret, "oauth", token, now);
  if (!value || !state || typeof value.state !== "string" || typeof value.verifier !== "string" || typeof value.nonce !== "string") return null;
  const expected = Buffer.from(value.state);
  const actual = Buffer.from(state);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
  return value as OAuthTransaction;
}

// __Host- requires Secure, Path=/ and no Domain: the cookie cannot be set by a sibling subdomain.
export function cookieNames(origin: string | undefined) {
  const secure = secureOrigin(origin);
  return { session: secure ? "__Host-oraculo-session" : "oraculo-session", oauth: secure ? "__Host-oraculo-oauth" : "oraculo-oauth", secure };
}

export function secureOrigin(origin: string | undefined): boolean {
  try { return new URL(origin ?? "").protocol === "https:"; } catch { return false; }
}

export function cookieOptions(origin: string | undefined, maxAge: number) {
  return { httpOnly: true, sameSite: "lax" as const, secure: secureOrigin(origin), path: "/", maxAge };
}
