// Descobre o "sub" (identificador estável) da conta Google do dono para OWNER_GOOGLE_SUB.
// Uso local, com `npm run dev` parado: npm run auth:owner-sub
// Escuta temporariamente em APP_ORIGIN/auth/callback (o mesmo redirect cadastrado no
// cliente OAuth), faz um login com PKCE e imprime o sub somente neste terminal.
import { createServer } from "node:http";
import { createHash, randomBytes } from "node:crypto";
import { CodeChallengeMethod, OAuth2Client } from "google-auth-library";

const { APP_ORIGIN, GOOGLE_OAUTH_CLIENT_ID: clientId, GOOGLE_OAUTH_CLIENT_SECRET: clientSecret } = process.env;
let origin;
try { origin = new URL(APP_ORIGIN ?? ""); } catch { /* handled below */ }
if (!origin || origin.protocol !== "http:" || !["localhost", "127.0.0.1"].includes(origin.hostname) || !clientId || !clientSecret) {
  console.error("Configure em .env.local: APP_ORIGIN local (http://localhost:3000), GOOGLE_OAUTH_CLIENT_ID e GOOGLE_OAUTH_CLIENT_SECRET.");
  process.exit(1);
}

const redirectUri = new URL("/auth/callback", origin).toString();
const oauth = new OAuth2Client({ clientId, clientSecret, redirectUri });
const random = () => randomBytes(32).toString("base64url");
const state = random(), nonce = random(), verifier = random();
const url = oauth.generateAuthUrl({
  scope: ["openid", "email"], access_type: "online", prompt: "select_account", state, nonce,
  code_challenge: createHash("sha256").update(verifier).digest("base64url"), code_challenge_method: CodeChallengeMethod.S256,
});

const server = createServer(async (request, response) => {
  const params = new URL(request.url ?? "/", origin).searchParams;
  if (!request.url?.startsWith("/auth/callback")) { response.writeHead(404).end(); return; }
  const finish = (status, message, code = 0) => {
    response.writeHead(status, { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" }).end(message);
    server.close(); process.exitCode = code;
  };
  if (params.get("state") !== state || !params.get("code")) return finish(400, "Login cancelado ou inválido. Feche esta aba.", 1);
  try {
    const { tokens } = await oauth.getToken({ code: params.get("code"), codeVerifier: verifier, redirect_uri: redirectUri });
    const payload = (await oauth.verifyIdToken({ idToken: tokens.id_token, audience: clientId })).getPayload();
    if (!payload?.sub || payload.nonce !== nonce) throw new Error();
    console.log(`\nConta: ${payload.email ?? "(sem e-mail)"}${payload.email_verified ? " (verificado)" : ""}`);
    console.log(`OWNER_GOOGLE_SUB=${payload.sub}\n`);
    console.log("Copie a linha acima para .env.local e para as variáveis do serviço. Não a coloque no Git.");
    finish(200, "Pronto. Volte ao terminal e feche esta aba.");
  } catch {
    finish(502, "Não foi possível validar o login. Veja o terminal.", 1);
    console.error("Troca do código ou validação do ID token falhou. Confira client ID/secret e o redirect cadastrado.");
  }
});
server.on("error", () => { console.error(`Não foi possível escutar em ${origin.host}. Pare o npm run dev e tente de novo.`); process.exit(1); });
server.listen(Number(origin.port || 80), origin.hostname === "localhost" ? "127.0.0.1" : origin.hostname, () => {
  console.log(`Abra no navegador e entre com a conta do dono:\n\n${url}\n\nAguardando ${redirectUri} (5 minutos)…`);
});
setTimeout(() => { console.error("Tempo esgotado."); process.exit(1); }, 5 * 60_000).unref();
