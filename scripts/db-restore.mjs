// Restaura os DADOS do esquema oraculo de um backup criptografado (npm run db:backup)
// em um banco novo, já migrado com npm run db:migrate. Uma única transação:
// esvazia as tabelas (apenas linhas-semente das migrações) e carrega o backup.
// Qualquer erro desfaz tudo. Recusa destino que já tenha dados reais.
// Uso: npm run db:restore  (lê .env.migration.local)
import { spawn } from "node:child_process";
import { access, readdir, readFile, stat } from "node:fs/promises";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { resolve } from "node:path";
import pg from "pg";
import { connection, fail, root } from "./lib/pg-connection.mjs";

const target = connection("DATABASE_TARGET_URL", "TARGET_CA_CERT");
if (process.env.RESTORE_TARGET_CONFIRM !== target.host) {
  fail(`Confirme o destino: defina RESTORE_TARGET_CONFIRM com o host exato de DATABASE_TARGET_URL. Nada foi feito.`);
}
const backupFile = process.env.RESTORE_BACKUP_FILE ? resolve(process.env.RESTORE_BACKUP_FILE) : undefined;
const keyFile = resolve(process.env.BACKUP_PASSPHRASE_FILE ?? resolve(homedir(), ".config/oraculo-musical/backup-passphrase"));
try {
  if (!backupFile?.endsWith(".dump.gpg")) throw new Error();
  await access(backupFile);
  const key = await stat(keyFile);
  if (!key.isFile() || (key.mode & 0o077)) throw new Error();
} catch { fail("Defina RESTORE_BACKUP_FILE (arquivo .dump.gpg) e confira o arquivo de senha privado (chmod 600)."); }

// Seed rows inserted by migrations 0006/0007; every other table must be empty.
const SEED_TABLES = new Set(["oraculo.artwork_provider_gate", "oraculo.artwork_provider_limits"]);
const client = new pg.Client(target.client);
let tables, dependencies;
try {
  await client.connect();
  const directory = resolve(root, "db/migrations");
  const expected = [];
  for (const name of (await readdir(directory)).filter(n => /^\d+_.+\.sql$/.test(n)).sort()) {
    expected.push(`${name} ${createHash("sha256").update(await readFile(resolve(directory, name), "utf8")).digest("hex")}`);
  }
  const applied = (await client.query("SELECT name||' '||sha256 AS m FROM oraculo_migrations.applied ORDER BY name")).rows.map(r => r.m);
  if (applied.join("\n") !== expected.join("\n")) {
    await client.end();
    fail("O destino não tem exatamente as migrações do repositório. Rode npm run db:migrate no destino antes. Nada foi feito.");
  }
  tables = (await client.query(
    `SELECT format('%I.%I', schemaname, tablename) AS quoted, schemaname||'.'||tablename AS name
     FROM pg_tables WHERE schemaname='oraculo' ORDER BY 2`)).rows;
  dependencies = (await client.query(
    `SELECT DISTINCT cn.nspname||'.'||c.relname AS child, pn.nspname||'.'||p.relname AS parent
     FROM pg_constraint f JOIN pg_class c ON c.oid=f.conrelid JOIN pg_namespace cn ON cn.oid=c.relnamespace
     JOIN pg_class p ON p.oid=f.confrelid JOIN pg_namespace pn ON pn.oid=p.relnamespace
     WHERE f.contype='f' AND cn.nspname='oraculo' AND f.conrelid<>f.confrelid`)).rows;
  for (const table of tables) {
    if (SEED_TABLES.has(table.name)) continue;
    const { rows } = await client.query(`SELECT EXISTS (SELECT 1 FROM ${table.quoted}) AS used`);
    if (rows[0].used) {
      await client.end();
      fail(`O destino já tem dados (${table.name}). Restauração recusada para não sobrescrever nada.`);
    }
  }
  await client.end();
} catch {
  await client.end().catch(() => {});
  fail("Não foi possível inspecionar o destino: conexão, certificado CA ou permissão. Nada foi feito.");
}

const toolsDir = resolve(root, ".private/tools/pg17/usr/lib/postgresql/17/bin");
const tool = async (name, override) => process.env[override] ?? await access(resolve(toolsDir, name)).then(() => resolve(toolsDir, name), () => name);
const libEnv = { LD_LIBRARY_PATH: [resolve(root, ".private/tools/pg17/usr/lib/x86_64-linux-gnu"), process.env.LD_LIBRARY_PATH].filter(Boolean).join(":") };
const clean = { ...process.env };
for (const name of ["DATABASE_TARGET_URL", "DATABASE_SOURCE_URL", "DATABASE_MIGRATION_URL"]) delete clean[name];

const decrypt = spawn("gpg", ["--batch", "--quiet", "--pinentry-mode", "loopback", "--passphrase-file", keyFile, "--decrypt", backupFile],
  { env: clean, stdio: ["ignore", "pipe", "pipe"] });
// pg_restore only converts the archive to SQL (no connection); psql applies it in one transaction.
const restore = spawn(await tool("pg_restore", "PG_RESTORE_BIN"), ["--data-only", "--schema=oraculo", "--no-owner", "--no-acl", "--file=-"],
  { env: { ...clean, ...libEnv }, stdio: ["pipe", "pipe", "pipe"] });
const apply = spawn(await tool("psql", "PSQL_BIN"), ["-X", "-q", "-v", "ON_ERROR_STOP=1", "-f", "-"],
  { env: { ...clean, ...libEnv, ...target.env }, stdio: ["pipe", "ignore", "pipe"] });

for (const child of [decrypt, restore, apply]) child.stderr.resume(); // never echo connection details
restore.stdin.on("error", () => {});
apply.stdin.on("error", () => {});
decrypt.stdout.pipe(restore.stdin);
// pg_restore emits table data alphabetically, which violates foreign keys
// (albums before sources). The SQL stays in memory only and is replayed
// parents-first; foreign keys remain enforced, so no superuser is needed.
const chunks = [];
restore.stdout.on("data", (chunk) => chunks.push(chunk));

function parentsFirst() {
  const order = [], visiting = new Set(), done = new Set();
  const visit = (name) => {
    if (done.has(name)) return;
    if (visiting.has(name)) throw new Error("FK_CYCLE");
    visiting.add(name);
    for (const edge of dependencies) if (edge.child === name) visit(edge.parent);
    visiting.delete(name); done.add(name); order.push(name);
  };
  for (const table of tables) visit(table.name);
  return order;
}

function reorder(sql) {
  const lines = sql.split("\n");
  const blocks = new Map(), head = [], tail = [];
  for (let i = 0; i < lines.length; i++) {
    const copy = /^COPY ([a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*) \(.*\) FROM stdin;$/.exec(lines[i]);
    if (!copy) { (blocks.size ? tail : head).push(lines[i]); continue; }
    const end = lines.indexOf("\\.", i);
    if (end < 0 || blocks.has(copy[1])) throw new Error("UNEXPECTED_ARCHIVE");
    blocks.set(copy[1], lines.slice(i, end + 1).join("\n"));
    head.push(...tail.splice(0)); // comments between blocks carry no state
    i = end;
  }
  const order = parentsFirst();
  if ([...blocks.keys()].some(name => !order.includes(name))) throw new Error("UNKNOWN_TABLE");
  return [head.join("\n"), ...order.filter(name => blocks.has(name)).map(name => blocks.get(name)), tail.join("\n")].join("\n");
}

const exit = (child) => new Promise((done) => { child.on("error", () => done(false)); child.on("close", (code) => done(code === 0)); });
const applied = exit(apply);
const [decrypted, converted] = await Promise.all([exit(decrypt), exit(restore)]);
let ordered = false;
if (decrypted && converted) {
  try {
    const sql = reorder(Buffer.concat(chunks).toString("utf8"));
    ordered = true;
    // Explicit BEGIN; COMMIT is sent only after the whole archive was decrypted and converted.
    // Any psql error (ON_ERROR_STOP) or a missing COMMIT rolls everything back.
    apply.stdin.write(`BEGIN;\nSET LOCAL lock_timeout='10s';\nTRUNCATE ${tables.map(t => t.quoted).join(", ")};\n`);
    apply.stdin.write(sql);
    apply.stdin.end("\nCOMMIT;\n");
  } catch { apply.stdin.end(); }
} else apply.stdin.end();
chunks.length = 0;
const results = [decrypted, converted, ordered, await applied];
if (results.every(Boolean)) {
  console.log("Dados restaurados no destino em uma transação. Agora rode npm run db:compare.");
} else {
  console.error(`Restauração não concluída (${["gpg", "pg_restore", "ordenação", "psql"].filter((_, i) => !results[i]).join(", ")}). Nada foi confirmado no destino.`);
  process.exitCode = 1;
}
