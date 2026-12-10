// Compara origem (Supabase) e destino (Railway) somente com leitura:
// tabelas, colunas, restrições, migrações aplicadas, permissões dos papéis
// do app e, por tabela, contagem e hash do conteúdo. Não imprime linhas.
// Uso: npm run db:compare  (lê .env.migration.local)
import pg from "pg";
import { connection, NORMALIZE } from "./lib/pg-connection.mjs";

const SCHEMAS = ["oraculo", "oraculo_migrations"];
const ROLES = ["oraculo_reader", "oraculo_sync"];
const sides = { origem: connection("DATABASE_SOURCE_URL", "SOURCE_CA_CERT"), destino: connection("DATABASE_TARGET_URL", "TARGET_CA_CERT") };
if (sides.origem.host === sides.destino.host && sides.origem.env.PGPORT === sides.destino.env.PGPORT && sides.origem.env.PGDATABASE === sides.destino.env.PGDATABASE) {
  console.error("Origem e destino apontam para o mesmo banco.");
  process.exit(1);
}

async function inspect(side) {
  const client = new pg.Client(side.client);
  await client.connect();
  try {
    // One read-only snapshot: concurrent writes cannot produce a half-copied view.
    await client.query("BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY");
    await client.query(NORMALIZE);
    const version = (await client.query("SELECT current_setting('server_version_num')::int AS v")).rows[0].v;
    const tables = (await client.query(
      `SELECT table_schema||'.'||table_name AS name FROM information_schema.tables
       WHERE table_schema = ANY($1) AND table_type='BASE TABLE' ORDER BY 1`, [SCHEMAS])).rows.map(r => r.name);
    const columns = (await client.query(
      `SELECT table_schema||'.'||table_name||'.'||column_name||' '||data_type||' '||is_nullable||' '||coalesce(column_default,'') AS c
       FROM information_schema.columns WHERE table_schema = ANY($1) ORDER BY table_schema,table_name,ordinal_position`, [SCHEMAS])).rows.map(r => r.c);
    const constraints = (await client.query(
      `SELECT n.nspname||'.'||t.relname||' '||c.contype::text||' '||pg_get_constraintdef(c.oid) AS c
       FROM pg_constraint c JOIN pg_class t ON t.oid=c.conrelid JOIN pg_namespace n ON n.oid=t.relnamespace
       WHERE n.nspname = ANY($1) AND c.contype <> 'n' ORDER BY 1`, [SCHEMAS])).rows.map(r => r.c);
    // contype 'n' (NOT NULL, PostgreSQL 18+) is already covered by is_nullable above.
    const indexes = (await client.query(
      `SELECT schemaname||'.'||tablename||' '||regexp_replace(indexdef,'INDEX \\S+ ON','INDEX ON') AS i FROM pg_indexes
       WHERE schemaname = ANY($1) ORDER BY 1`, [SCHEMAS])).rows.map(r => r.i);
    const grants = (await client.query(
      `SELECT grantee||' '||table_schema||'.'||table_name||' '||privilege_type AS g FROM information_schema.role_table_grants
         WHERE grantee = ANY($1) AND table_schema = ANY($2)
       UNION SELECT grantee||' '||table_schema||'.'||table_name||'('||column_name||') '||privilege_type
         FROM information_schema.column_privileges WHERE grantee = ANY($1) AND table_schema = ANY($2)
           AND NOT EXISTS (SELECT 1 FROM information_schema.role_table_grants t WHERE t.grantee=column_privileges.grantee
             AND t.table_schema=column_privileges.table_schema AND t.table_name=column_privileges.table_name AND t.privilege_type=column_privileges.privilege_type)
       ORDER BY 1`, [ROLES, SCHEMAS])).rows.map(r => r.g);
    const roles = (await client.query("SELECT rolname||' login='||rolcanlogin AS r FROM pg_roles WHERE rolname = ANY($1) ORDER BY 1", [ROLES])).rows.map(r => r.r);
    const content = {};
    for (const table of tables) {
      const [schema, name] = table.split(".");
      const quoted = `${client.escapeIdentifier(schema)}.${client.escapeIdentifier(name)}`;
      // The runner records applied_at when it runs on each server; compare only name + checksum there.
      const row = table === "oraculo_migrations.applied" ? "(t.name, t.sha256)::text" : "t::text";
      const { rows } = await client.query(
        `SELECT count(*)::int AS n, md5(coalesce(string_agg(${row}, E'\\n' ORDER BY ${row}), '')) AS h FROM ${quoted} t`);
      content[table] = rows[0];
    }
    await client.query("ROLLBACK");
    return { version, tables, columns, constraints, indexes, grants, roles, content };
  } finally { await client.end(); }
}

function diff(label, a, b) {
  const onlyA = a.filter(x => !b.includes(x)), onlyB = b.filter(x => !a.includes(x));
  if (!onlyA.length && !onlyB.length) { console.log(`OK   ${label} (${a.length})`); return true; }
  console.log(`DIFERE ${label}: ${onlyA.length} só na origem, ${onlyB.length} só no destino`);
  const LIMIT = 10;
  for (const x of onlyA.slice(0, LIMIT)) console.log(`  só na origem:  ${x}`);
  for (const x of onlyB.slice(0, LIMIT)) console.log(`  só no destino: ${x}`);
  if (onlyA.length > LIMIT || onlyB.length > LIMIT) console.log("  …");
  return false;
}

let source, target;
try {
  [source, target] = await Promise.all([inspect(sides.origem), inspect(sides.destino)]);
} catch {
  console.error("Comparação não concluída: conexão, certificado CA ou permissão de leitura. Nenhuma alteração foi feita.");
  process.exit(1);
}
console.log(`PostgreSQL: origem ${Math.floor(source.version / 10000)}, destino ${Math.floor(target.version / 10000)}`);
let ok = [
  diff("tabelas", source.tables, target.tables),
  diff("colunas", source.columns, target.columns),
  diff("restrições", source.constraints, target.constraints),
  diff("índices", source.indexes, target.indexes),
  diff("papéis do app", source.roles, target.roles),
  diff("permissões dos papéis do app", source.grants, target.grants),
].every(Boolean);
console.log("\nConteúdo por tabela (contagem origem → destino):");
for (const table of source.tables) {
  const a = source.content[table], b = target.content[table];
  const same = b && a.n === b.n && a.h === b.h;
  ok &&= Boolean(same);
  console.log(`${same ? "OK  " : "DIFERE"} ${table}: ${a.n} → ${b ? b.n : "ausente"}${b && a.n === b.n && !same ? " (mesma contagem, conteúdo diferente)" : ""}`);
}
console.log(ok ? "\nOrigem e destino são equivalentes." : "\nHá diferenças. Não trocar a aplicação para o destino.");
process.exitCode = ok ? 0 : 1;
