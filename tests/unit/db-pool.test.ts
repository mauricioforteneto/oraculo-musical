import { describe, expect, it } from "vitest";
import { poolConfig } from "../../src/lib/db/pool";

const env = (values: Record<string, string>) => values as unknown as NodeJS.ProcessEnv;
const PEM = "-----BEGIN CERTIFICATE-----\\nMIIB\\n-----END CERTIFICATE-----";
describe("configuração do pool", () => {
  it("sem CA mantém a URL como está", () => {
    expect(poolConfig("read", env({ DATABASE_READ_URL: "postgresql://u:p@db.example/x" }))).toEqual({ connectionString: "postgresql://u:p@db.example/x", max: 4, idleTimeoutMillis: 10_000 });
  });
  it("com DATABASE_CA_CERT verifica certificado e host", () => {
    const config = poolConfig("sync", env({ DATABASE_SYNC_URL: "postgresql://u:p@db.example/x", DATABASE_CA_CERT: PEM }));
    expect(config.ssl).toEqual({ ca: "-----BEGIN CERTIFICATE-----\nMIIB\n-----END CERTIFICATE-----", rejectUnauthorized: true });
    expect(config.max).toBe(2);
  });
  it("recusa CA junto com sslmode na URL, que anularia a verificação", () => {
    expect(() => poolConfig("read", env({ DATABASE_READ_URL: "postgresql://u:p@db.example/x?sslmode=require", DATABASE_CA_CERT: PEM }))).toThrow("DATABASE_TLS_CONFIG_CONFLICT");
  });
  it("URL ausente continua falhando fechada", () => {
    expect(() => poolConfig("read", env({}))).toThrow("DATABASE_READ_NOT_CONFIGURED");
  });
});
