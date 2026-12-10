import "server-only";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";

// Identity only: no Drive or other Google API scopes, and no token is kept.
// The Drive sync uses its own service account, unrelated to this login.
function client(redirectUri: string) {
  return new OAuth2Client({
    clientId: process.env.GOOGLE_OAUTH_CLIENT_ID,
    clientSecret: process.env.GOOGLE_OAUTH_CLIENT_SECRET,
    redirectUri,
  });
}

export function googleAuthorizationUrl(input: { redirectUri: string; state: string; nonce: string; codeChallenge: string }): string {
  return client(input.redirectUri).generateAuthUrl({
    scope: ["openid"],
    access_type: "online",
    prompt: "select_account",
    state: input.state,
    nonce: input.nonce,
    code_challenge: input.codeChallenge,
    code_challenge_method: CodeChallengeMethod.S256,
  });
}

export type GoogleIdentity = { sub: string; nonce?: string };

// Exchanges the code with the PKCE verifier and validates the ID token
// signature, issuer, audience and expiry against Google's published keys.
export async function exchangeGoogleCode(input: { redirectUri: string; code: string; codeVerifier: string }): Promise<GoogleIdentity> {
  const oauth = client(input.redirectUri);
  const { tokens } = await oauth.getToken({ code: input.code, codeVerifier: input.codeVerifier, redirect_uri: input.redirectUri });
  if (!tokens.id_token) throw new Error("GOOGLE_ID_TOKEN_MISSING");
  const ticket = await oauth.verifyIdToken({ idToken: tokens.id_token, audience: process.env.GOOGLE_OAUTH_CLIENT_ID! });
  const payload = ticket.getPayload();
  if (!payload?.sub) throw new Error("GOOGLE_ID_TOKEN_INVALID");
  return { sub: payload.sub, nonce: payload.nonce };
}
