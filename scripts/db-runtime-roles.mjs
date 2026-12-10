// Cria (ou atualiza) os logins do runtime no destino: oraculo_web -> oraculo_reader,
// oraculo_importer -> oraculo_sync. A senha vai ao servidor já como verificador
// SCRAM-SHA-256: o texto puro não aparece em logs de comando do PostgreSQL.
// Depois confere, entrando com cada login, que o leitor só lê e o sincronizador
// não altera originais. Uso: node scripts/db-runtime-roles.mjs
import { createHash, createHmac, pbkdf2Sync, randomBytes } from "node:crypto";
import pg from "pg";
import { connection, fail } from "./lib/pg-connection.mjs";

const target = connection("DATABASE_TARGET_URL", "TARGET_CA_CERT");
const logins = [
  { role: "oraculo_web", group: "oraculo_reader", password: process.env.RUNTIME_READ_PASSWORD },
  { role: "oraculo_importer", group: "oraculo_sync", password: process.env.RUNTIME_SYNC_PASSWORD },
];
for (const { role, password } of logins) {
  // ASCII without quotes or spaces: no SASLprep ambiguity and safe in a connection URL.
  if (!password || !/^[A-Za-z0-9_\-.~]{24,128}$/.test(password)) {
    fail(`Senha de ${role} ausente ou fraca: use 24 a 128 caracteres [A-Za-z0-9_-.~] (ex.: openssl rand -hex 24).`);
  }
}
if (logins[0].password === logins[1].password) fail("Use senhas diferentes para leitura e sincronização.");

function scram(password) {
  const salt = randomBytes(16), iterations = 4096;
  const salted = pbkdf2Sync(password, salt, iterations, 32, "sha256");
  const storedKey = createHash("sha256").update(createHmac("sha256", salted).update("Client Key").digest()).digest();
  const serverKey = createHmac("sha256", salted).update("Server Key").digest();
  return `SCRAM-SHA-256$${iterations}:${salt.toString("base64")}$${storedKey.toString("base64")}:${serverKey.toString("base64")}`;
}

const admin = new pg.Client(target.client);
let database;
try {
  await admin.connect();
  database = (await admin.query("SELECT current_database() AS d")).rows[0].d;
  const groups = (await admin.query("SELECT count(*)::int AS n FROM pg_roles WHERE rolname IN ('oraculo_reader','oraculo_sync') AND NOT rolcanlogin")).rows[0].n;
  if (groups !== 2) throw new Error("GROUPS_MISSING");
  await admin.query("BEGIN");
  for (const { role, group, password } of logins) {
    const exists = (await admin.query("SELECT 1 FROM pg_roles WHERE rolname=$1", [role])).rowCount > 0;
    const attributes = `LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD ${admin.escapeLiteral(scram(password))}`;
    await admin.query(`${exists ? "ALTER" : "CREATE"} ROLE ${admin.escapeIdentifier(role)} WITH ${attributes}`);
    await admin.query(`GRANT ${admin.escapeIdentifier(group)} TO ${admin.escapeIdentifier(role)}`);
    await admin.query(`GRANT CONNECT ON DATABASE ${admin.escapeIdentifier(database)} TO ${admin.escapeIdentifier(role)}`);
    console.log(`${exists ? "Atualizado" : "Criado"}: ${role} (membro de ${group})`);
  }
  await admin.query("COMMIT");
} catch (error) {
  await admin.query("ROLLBACK").catch(() => {});
  await admin.end().catch(() => {});
  fail(error?.message === "GROUPS_MISSING"
    ? "Papéis oraculo_reader/oraculo_sync ausentes: rode as migrações no destino antes."
    : "Logins não criados: conexão, certificado CA ou permissão de administrador. Nada foi confirmado.");
}
await admin.end();

// Prove each login works and holds only its intended privileges.
const checks = {
  oraculo_web: "SELECT has_table_privilege('oraculo.albums','SELECT') AS can_read, NOT has_table_privilege('oraculo.albums','INSERT') AND NOT has_table_privilege('oraculo.sync_runs','INSERT') AS read_only",
  oraculo_importer: "SELECT has_table_privilege('oraculo.albums','SELECT') AS can_read, NOT has_table_privilege('oraculo.original_evaluations','UPDATE') AND NOT has_table_privilege('oraculo.original_evaluations','DELETE') AS read_only",
};
let ok = true;
for (const { role, password } of logins) {
  const client = new pg.Client({ ...target.client, user: role, password, database });
  try {
    await client.connect();
    const { can_read, read_only } = (await client.query(checks[role])).rows[0];
    const good = can_read && read_only;
    ok &&= good;
    console.log(`${good ? "OK" : "FALHOU"}: login ${role} ${role === "oraculo_web" ? "lê e não escreve" : "lê e não altera originais"}`);
  } catch {
    ok = false;
    console.error(`FALHOU: login ${role} não conectou.`);
  } finally { await client.end().catch(() => {}); }
}
process.exitCode = ok ? 0 : 1;
