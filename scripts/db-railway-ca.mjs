// Obtém a CA própria do Postgres do Railway para as conexões seguintes usarem verify-full.
// Esta é a ÚNICA conexão sem verificar o certificado (cifrada, confiança no primeiro uso):
// por isso confere que a CA lida assina o certificado apresentado e cobre o host, e
// imprime a impressão digital para você comparar, se tiver um shell no serviço.
// A CA é pública (só a chave privada é secreta). Uso: node scripts/db-railway-ca.mjs
import { createHash, X509Certificate } from "node:crypto";
import { dirname } from "node:path/posix";
import pg from "pg";
import { fail } from "./lib/pg-connection.mjs";

let url;
try { url = new URL(process.env.DATABASE_TARGET_URL ?? ""); if (!url.hostname || !url.username) throw new Error(); }
catch { fail("Configure DATABASE_TARGET_URL (URL pública do Postgres no Railway, usuário postgres)."); }

const client = new pg.Client({
  host: url.hostname, port: Number(url.port || 5432), database: decodeURIComponent(url.pathname.slice(1)) || "railway",
  user: decodeURIComponent(url.username), password: decodeURIComponent(url.password),
  ssl: { rejectUnauthorized: false }, connectionTimeoutMillis: 15_000,
});
try {
  await client.connect();
  const peer = client.connection.stream.getPeerCertificate?.(true);
  if (!peer?.raw) throw new Error("NO_TLS");
  const server = new X509Certificate(peer.raw);
  const settings = (await client.query("SELECT current_setting('ssl_ca_file') AS ca, current_setting('ssl_cert_file') AS cert, current_setting('data_directory') AS data")).rows[0];
  const candidates = [settings.ca, settings.cert && `${dirname(settings.cert)}/root.crt`, "/var/lib/postgresql/data/certs/root.crt"]
    .filter(Boolean).map(path => path.startsWith("/") ? path : `${settings.data}/${path}`);
  let found;
  for (const path of [...new Set(candidates)]) {
    try {
      const pem = (await client.query("SELECT pg_read_file($1) AS pem", [path])).rows[0].pem;
      const ca = new X509Certificate(pem);
      if (ca.ca && server.verify(ca.publicKey)) { found = { pem, ca }; break; }
    } catch { /* next candidate */ }
  }
  if (!found) throw new Error("CA_NOT_FOUND");
  if (!server.checkHost(url.hostname)) throw new Error("HOST_NOT_COVERED");
  const fingerprint = createHash("sha256").update(found.ca.raw).digest("hex").match(/../g).join(":").toUpperCase();
  console.log(`CA encontrada; assina o certificado do servidor, que cobre ${url.hostname}.`);
  console.log(`Validade da CA até: ${found.ca.validTo}`);
  console.log(`SHA-256: ${fingerprint}\n`);
  console.log("Copie o bloco abaixo inteiro para o segredo RAILWAY_CA_CERT:\n");
  console.log(found.pem.trim());
} catch (error) {
  const reasons = {
    NO_TLS: "O servidor não ofereceu TLS.",
    CA_NOT_FOUND: "CA não encontrada ou sem permissão para lê-la (requer o usuário postgres).",
    HOST_NOT_COVERED: "O certificado do servidor não cobre este host. Use o domínio do TCP proxy do Railway.",
  };
  fail(reasons[error?.message] ?? "Não foi possível conectar ao Postgres do Railway.");
} finally { await client.end().catch(() => {}); }
