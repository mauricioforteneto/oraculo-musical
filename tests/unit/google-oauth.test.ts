import { afterEach, describe, expect, it, vi } from "vitest";
import { googleAuthorizationUrl } from "../../src/lib/google-oauth";

afterEach(() => vi.unstubAllEnvs());
describe("URL de autorização Google", () => {
  it("pede somente openid, com PKCE S256, state, nonce e callback exato", () => {
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "client.apps.googleusercontent.com");
    vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "synthetic-secret");
    const url = new URL(googleAuthorizationUrl({ redirectUri: "https://music.example/auth/callback", state: "st", nonce: "nc", codeChallenge: "ch" }));
    expect(url.origin).toBe("https://accounts.google.com");
    const params = Object.fromEntries(url.searchParams);
    expect(params).toMatchObject({
      client_id: "client.apps.googleusercontent.com", redirect_uri: "https://music.example/auth/callback", response_type: "code",
      scope: "openid", state: "st", nonce: "nc", code_challenge: "ch", code_challenge_method: "S256", prompt: "select_account", access_type: "online",
    });
    expect(url.toString()).not.toMatch(/drive|synthetic-secret/i);
  });
});
