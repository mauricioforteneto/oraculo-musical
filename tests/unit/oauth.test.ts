import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const deps = vi.hoisted(() => ({ jar: new Map<string, string>(), authUrl: vi.fn(), exchange: vi.fn() }));
vi.mock("next/headers", () => ({ cookies: async () => ({ get: (name: string) => deps.jar.has(name) ? { name, value: deps.jar.get(name) } : undefined }) }));
vi.mock("@/lib/google-oauth", () => ({ googleAuthorizationUrl: deps.authUrl, exchangeGoogleCode: deps.exchange }));
import { POST as login } from "../../src/app/auth/login/route";
import { GET as callback } from "../../src/app/auth/callback/route";
import { POST as logout } from "../../src/app/auth/logout/route";
import { ownerSession } from "../../src/lib/auth";
import { createOAuthTransaction, createSessionToken, readSessionToken } from "../../src/lib/session";

const SECRET = "s".repeat(48);
const OWNER_UUID = "00000000-0000-4000-8000-0000000000aa";
const post = (path: string, origin = "https://music.example") => new Request(`https://music.example${path}`, { method: "POST", headers: { origin } });
const setCookie = (response: Response, name: string) => response.headers.getSetCookie().find(value => value.startsWith(`${name}=`));
const cookieValue = (header: string | undefined) => header?.split(";")[0].split("=").slice(1).join("=");

beforeEach(() => {
  vi.stubEnv("APP_ORIGIN", "https://music.example");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_ID", "client.apps.googleusercontent.com");
  vi.stubEnv("GOOGLE_OAUTH_CLIENT_SECRET", "synthetic-secret");
  vi.stubEnv("AUTH_SESSION_SECRET", SECRET);
  vi.stubEnv("OWNER_GOOGLE_SUB", "1000");
  vi.stubEnv("OWNER_USER_ID", OWNER_UUID);
  vi.clearAllMocks(); deps.jar.clear();
  deps.authUrl.mockReturnValue("https://accounts.google.com/o/oauth2/v2/auth?synthetic");
});
afterEach(() => vi.unstubAllEnvs());

// Simulates the browser carrying the transaction cookie from /auth/login to /auth/callback.
async function startLogin() {
  const response = await login(post("/auth/login"));
  const value = cookieValue(setCookie(response, "__Host-oraculo-oauth"))!;
  deps.jar.set("__Host-oraculo-oauth", value);
  const { state, nonce } = deps.authUrl.mock.calls.at(-1)![0];
  return { response, state, nonce };
}

describe("login Google direto (OIDC + PKCE)", () => {
  it("inicia com callback fixo, PKCE S256, state e nonce em cookie __Host- assinado", async () => {
    const { response, state, nonce } = await startLogin();
    expect(response.status).toBe(303);
    expect(response.headers.get("location")).toBe("https://accounts.google.com/o/oauth2/v2/auth?synthetic");
    const input = deps.authUrl.mock.calls[0][0];
    expect(input.redirectUri).toBe("https://music.example/auth/callback");
    expect(input.codeChallenge).toMatch(/^[\w-]{43}$/);
    expect(state).toMatch(/^[\w-]{43}$/); expect(nonce).toMatch(/^[\w-]{43}$/);
    const header = setCookie(response, "__Host-oraculo-oauth")!;
    for (const flag of ["HttpOnly", "Secure", "Path=/", "Max-Age=600"]) expect(header).toContain(flag);
    expect(header.toLowerCase()).toContain("samesite=lax");
    expect(header).not.toContain(input.codeChallenge);
  });
  it("não inicia fluxo a partir de origem estrangeira nem sem configuração", async () => {
    expect((await login(post("/auth/login", "https://evil.example"))).status).toBe(403);
    vi.stubEnv("AUTH_SESSION_SECRET", "curto");
    expect((await login(post("/auth/login"))).status).toBe(503);
    expect(deps.authUrl).not.toHaveBeenCalled();
  });
  it("cancelamento, código ausente, state divergente ou cookie ausente não trocam código", async () => {
    const { state } = await startLogin();
    for (const query of ["", "?error=access_denied", `?error=denied&code=abc&state=${state}`, "?code=abc", "?code=abc&state=forjado"]) {
      expect((await callback(new Request("https://music.example/auth/callback" + query))).headers.get("location")).toBe("https://music.example/login?error=oauth");
    }
    deps.jar.clear();
    expect((await callback(new Request(`https://music.example/auth/callback?code=abc&state=${state}`))).headers.get("location")).toContain("error=oauth");
    expect(deps.exchange).not.toHaveBeenCalled();
  });
  it("transação assinada com outro segredo ou expirada é rejeitada", async () => {
    const foreign = createOAuthTransaction("x".repeat(48));
    deps.jar.set("__Host-oraculo-oauth", foreign.token);
    expect((await callback(new Request(`https://music.example/auth/callback?code=abc&state=${foreign.transaction.state}`))).headers.get("location")).toContain("error=oauth");
    const expired = createOAuthTransaction(SECRET, Math.floor(Date.now() / 1000) - 3600);
    deps.jar.set("__Host-oraculo-oauth", expired.token);
    expect((await callback(new Request(`https://music.example/auth/callback?code=abc&state=${expired.transaction.state}`))).headers.get("location")).toContain("error=oauth");
    expect(deps.exchange).not.toHaveBeenCalled();
  });
  it("falha na troca ou nonce divergente não dá acesso", async () => {
    const { state, nonce } = await startLogin();
    deps.exchange.mockRejectedValueOnce(new Error("invalid_grant"));
    let response = await callback(new Request(`https://music.example/auth/callback?code=bad&state=${state}`));
    expect(response.headers.get("location")).toContain("error=oauth");
    deps.exchange.mockResolvedValueOnce({ sub: "1000", nonce: nonce + "x" });
    response = await callback(new Request(`https://music.example/auth/callback?code=ok&state=${state}`));
    expect(response.headers.get("location")).toContain("error=oauth");
    expect(setCookie(response, "__Host-oraculo-session")).toBeUndefined();
  });
  it("outra conta Google não recebe sessão", async () => {
    const { state, nonce } = await startLogin();
    deps.exchange.mockResolvedValue({ sub: "2000", nonce });
    const response = await callback(new Request(`https://music.example/auth/callback?code=ok&state=${state}`));
    expect(response.headers.get("location")).toBe("https://music.example/login?error=access");
    expect(setCookie(response, "__Host-oraculo-session")).toBeUndefined();
  });
  it("dono recebe sessão, verifier é enviado na troca e next/Host externos são ignorados", async () => {
    const { state, nonce } = await startLogin();
    deps.exchange.mockResolvedValue({ sub: "1000", nonce });
    const response = await callback(new Request(`https://evil.example/auth/callback?code=ok&state=${state}&next=https://evil.example`, { headers: { "x-forwarded-host": "evil.example" } }));
    expect(response.headers.get("location")).toBe("https://music.example/");
    const { codeVerifier, redirectUri, code } = deps.exchange.mock.calls[0][0];
    expect({ code, redirectUri }).toEqual({ code: "ok", redirectUri: "https://music.example/auth/callback" });
    expect(codeVerifier).toMatch(/^[\w-]{43}$/);
    const header = setCookie(response, "__Host-oraculo-session")!;
    for (const flag of ["HttpOnly", "Secure", "Path=/"]) expect(header).toContain(flag);
    expect(readSessionToken(SECRET, cookieValue(header))?.sub).toBe("1000");
    expect(setCookie(response, "__Host-oraculo-oauth")).toContain("Max-Age=0");
    // The session maps to the existing internal UUID, preserving recorded actors.
    deps.jar.set("__Host-oraculo-session", cookieValue(header)!);
    expect(await ownerSession()).toEqual({ access: "allowed", userId: OWNER_UUID });
  });
  it("configuração ausente permanece fechada", async () => {
    vi.stubEnv("OWNER_GOOGLE_SUB", "");
    expect((await callback(new Request("https://music.example/auth/callback?code=ok"))).status).toBe(503);
    expect(deps.exchange).not.toHaveBeenCalled();
  });
});

describe("sessão do proprietário", () => {
  it("sem cookie, cookie adulterado ou de outra conta não autoriza", async () => {
    expect(await ownerSession()).toEqual({ access: "unauthenticated" });
    const token = createSessionToken(SECRET, "1000");
    deps.jar.set("__Host-oraculo-session", token.slice(0, -2) + (token.endsWith("AA") ? "BB" : "AA"));
    expect(await ownerSession()).toEqual({ access: "unauthenticated" });
    deps.jar.set("__Host-oraculo-session", createSessionToken(SECRET, "2000"));
    expect(await ownerSession()).toEqual({ access: "forbidden" });
  });
  it("trocar AUTH_SESSION_SECRET ou OWNER_GOOGLE_SUB invalida sessões antigas", async () => {
    deps.jar.set("__Host-oraculo-session", createSessionToken(SECRET, "1000"));
    vi.stubEnv("AUTH_SESSION_SECRET", "n".repeat(48));
    expect((await ownerSession()).access).toBe("unauthenticated");
    vi.stubEnv("AUTH_SESSION_SECRET", SECRET); vi.stubEnv("OWNER_GOOGLE_SUB", "3000");
    expect((await ownerSession()).access).toBe("forbidden");
  });
  it("sessão expirada não autoriza", async () => {
    deps.jar.set("__Host-oraculo-session", createSessionToken(SECRET, "1000", Math.floor(Date.now() / 1000) - 15 * 24 * 3600));
    expect((await ownerSession()).access).toBe("unauthenticated");
  });
  it("OWNER_USER_ID precisa ser o UUID interno", async () => {
    vi.stubEnv("OWNER_USER_ID", "owner");
    expect(await ownerSession()).toEqual({ access: "unconfigured" });
  });
  it("logout exige origem e apaga o cookie", async () => {
    expect((await logout(post("/auth/logout", "https://evil.example"))).status).toBe(403);
    const response = await logout(post("/auth/logout"));
    expect(response.headers.get("location")).toBe("https://music.example/login");
    expect(setCookie(response, "__Host-oraculo-session")).toContain("Max-Age=0");
  });
  it("origem http local usa cookie sem __Host- e sem Secure", async () => {
    vi.stubEnv("APP_ORIGIN", "http://localhost:3000");
    const response = await login(post("/auth/login", "http://localhost:3000"));
    const header = setCookie(response, "oraculo-oauth")!;
    expect(header).toBeDefined(); expect(header).not.toContain("Secure");
  });
});
