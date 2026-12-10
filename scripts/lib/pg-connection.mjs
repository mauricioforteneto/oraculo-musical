// Conexões administrativas com TLS verificado (verify-full) contra uma CA local.
// Nunca imprime a URL, a senha ou erros brutos que possam conter credenciais.
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

export const root = resolve(import.meta.dirname, "../..");

export function fail(message) {
  console.error(message);
  process.exit(1);
}

export function connection(urlVariable, caVariable) {
  const raw = process.env[urlVariable];
  if (!raw) fail(`Configure ${urlVariable} em .env.migration.local.`);
  let url;
  try {
    url = new URL(raw);
    if (!["postgres:", "postgresql:"].includes(url.protocol) || !url.hostname || !url.username) throw new Error();
  } catch { fail(`${urlVariable} inválida.`); }
  const caPath = process.env[caVariable] ? resolve(process.env[caVariable]) : undefined;
  let ca;
  try { ca = readFileSync(caPath ?? ""); } catch { fail(`Configure ${caVariable} com o certificado CA do servidor (arquivo em .private/).`); }
  const fields = {
    host: url.hostname,
    port: Number(url.port || 5432),
    database: decodeURIComponent(url.pathname.slice(1)) || "postgres",
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
  };
  return {
    host: fields.host,
    // node-postgres: rejectUnauthorized + hostname check = verify-full.
    client: { ...fields, ssl: { ca, rejectUnauthorized: true, servername: fields.host }, connectionTimeoutMillis: 15_000 },
    // libpq (psql, pg_restore, pg_dump).
    env: {
      PGHOST: fields.host, PGPORT: String(fields.port), PGDATABASE: fields.database, PGUSER: fields.user, PGPASSWORD: fields.password,
      PGSSLMODE: "verify-full", PGSSLROOTCERT: caPath, PGCONNECT_TIMEOUT: "15",
    },
  };
}

// Same textual representation on both servers, whatever their defaults.
export const NORMALIZE = "SET TimeZone='UTC'; SET DateStyle='ISO, MDY'; SET IntervalStyle='postgres'; SET extra_float_digits=3; SET bytea_output='hex'";
