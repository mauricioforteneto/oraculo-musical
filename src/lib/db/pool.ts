import "server-only";
import pg, { type Pool, type PoolConfig } from "pg";

type DatabaseRole = "read" | "sync";
type PoolStore = Partial<Record<DatabaseRole, Pool>>;
const globalPools = globalThis as typeof globalThis & { __oraculoPools?: PoolStore };

// DATABASE_CA_CERT (PEM, \n escaped or literal) verifies the server certificate
// and hostname (verify-full) without a CA file in the container. Do not combine
// with sslmode in the URL: pg lets URL parameters replace this ssl object.
export function poolConfig(role: DatabaseRole, environment: NodeJS.ProcessEnv = process.env): PoolConfig {
  const key = role === "read" ? "DATABASE_READ_URL" : "DATABASE_SYNC_URL";
  const connectionString = environment[key];
  if (!connectionString) throw new Error(role === "read" ? "DATABASE_READ_NOT_CONFIGURED" : "DATABASE_SYNC_NOT_CONFIGURED");
  const ca = environment.DATABASE_CA_CERT?.replace(/\\n/g, "\n").trim();
  if (ca && /[?&]ssl(mode|rootcert)?=/i.test(connectionString)) throw new Error("DATABASE_TLS_CONFIG_CONFLICT");
  return {
    connectionString, max: role === "sync" ? 2 : 4, idleTimeoutMillis: 10_000,
    ...(ca ? { ssl: { ca, rejectUnauthorized: true } } : {}),
  };
}

export function databasePool(role: DatabaseRole): Pool {
  const pools = globalPools.__oraculoPools ?? (globalPools.__oraculoPools = {});
  if (!pools[role]) pools[role] = new pg.Pool(poolConfig(role));
  return pools[role]!;
}
