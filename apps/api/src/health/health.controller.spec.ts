import { describe, expect, it } from "vitest";
import { HealthController } from "./health.controller";

describe("HealthController", () => {
  it("returns ok liveness payload", () => {
    const controller = new HealthController();
    const res = controller.liveness();
    expect(res.status).toBe("ok");
    expect(res.service).toBe("aikodx-api");
    expect(typeof res.timestamp).toBe("string");
  });

  it("returns ready payload", () => {
    const controller = new HealthController();
    const res = controller.readiness();
    expect(res.status).toBe("ready");
  });
});
