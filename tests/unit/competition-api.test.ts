import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { ownerSession, previewFreeze, confirmFreeze } = vi.hoisted(() => ({ ownerSession: vi.fn(), previewFreeze: vi.fn(), confirmFreeze: vi.fn() }));
vi.mock("@/lib/auth", () => ({ ownerSession }));
vi.mock("@/lib/competition/service", () => ({ previewFreeze, confirmFreeze, competitionFailure: () => ({ code: "COMPETITION_FAILED", status: 503 }) }));

import { POST as preview } from "../../src/app/api/competition/preview/route";
import { POST as freeze } from "../../src/app/api/competition/freeze/route";

const request = (path: string, origin: string | null, body: unknown) => new Request(`http://localhost:3000${path}`, {
  method: "POST", headers: { ...(origin ? { Origin: origin } : {}), "Content-Type": "application/json" }, body: JSON.stringify(body),
});
beforeEach(() => { vi.stubEnv("APP_ORIGIN", "http://localhost:3000"); ownerSession.mockResolvedValue({ access: "allowed", userId: "owner-id" }); });
afterEach(() => { vi.clearAllMocks(); vi.unstubAllEnvs(); });

describe("rotas privadas da competição", () => {
  it("bloqueia origem ausente ou divergente antes de consultar autenticação", async () => {
    for (const origin of [null, "http://evil.test"]) {
      expect((await preview(request("/api/competition/preview", origin, { mode: "initial" }))).status).toBe(403);
      expect((await freeze(request("/api/competition/freeze", origin, {}))).status).toBe(403);
    }
    expect(ownerSession).not.toHaveBeenCalled();
  });
  it("nega outra conta e não executa a prévia", async () => {
    ownerSession.mockResolvedValue({ access: "forbidden" });
    const response = await preview(request("/api/competition/preview", "http://localhost:3000", { mode: "initial" }));
    expect(response.status).toBe(403);
    expect(previewFreeze).not.toHaveBeenCalled();
  });
  it("aceita apenas proprietário e inclui no-store", async () => {
    previewFreeze.mockResolvedValue({ mode: "initial", canConfirm: false });
    const response = await preview(request("/api/competition/preview", "http://localhost:3000", { mode: "initial" }));
    expect(response.status).toBe(200);
    expect(response.headers.get("Cache-Control")).toContain("no-store");
    expect(previewFreeze).toHaveBeenCalledWith("initial",expect.objectContaining({year:2026,format:"legacy-2026"}));
  });
});
