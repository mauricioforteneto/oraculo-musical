// Mostra a versão major dos dois servidores e recusa destino mais antigo que a
// origem. No GitHub Actions, publica `major` (a do destino) para instalar o
// cliente PostgreSQL da mesma versão. Uso: node scripts/db-versions.mjs
import { appendFileSync } from "node:fs";
import pg from "pg";
import { connection, fail } from "./lib/pg-connection.mjs";

async function major(side) {
  const client = new pg.Client(side.client);
  try {
    await client.connect();
    return Math.floor(Number((await client.query("SELECT current_setting('server_version_num') AS v")).rows[0].v) / 10000);
  } finally { await client.end().catch(() => {}); }
}

let source, target;
try {
  [source, target] = await Promise.all([
    major(connection("DATABASE_SOURCE_URL", "SOURCE_CA_CERT")),
    major(connection("DATABASE_TARGET_URL", "TARGET_CA_CERT")),
  ]);
} catch { fail("Não foi possível ler as versões: conexão ou certificado CA (verify-full)."); }
console.log(`PostgreSQL: origem ${source}, destino ${target}`);
if (target < source) fail("O destino é mais antigo que a origem. Crie o Postgres do Railway com a mesma versão ou uma mais nova.");
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `major=${target}\n`);
