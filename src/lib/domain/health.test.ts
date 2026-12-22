import { describe, expect, it } from "vitest";

import { buildHealthPayload, healthHttpStatus } from "./health";

describe("health payload", () => {
  it("reports ok with database connectivity and release metadata", () => {
    const payload = buildHealthPayload({
      dbOk: true,
      version: "0.1.0",
      commit: "abc123",
      release: "abc123-20261224120000",
      node: "v24.24.0",
    });
    expect(payload).toEqual({
      status: "ok",
      db: "ok",
      version: "0.1.0",
      commit: "abc123",
      release: "abc123-20261224120000",
      node: "v24.24.0",
    });
    expect(healthHttpStatus(payload)).toBe(200);
  });

  it("reports an error and 503 when the database check fails", () => {
    const payload = buildHealthPayload({
      dbOk: false,
      commit: "  ",
      release: undefined,
      node: "v24.24.0",
    });
    expect(payload.status).toBe("error");
    expect(payload.db).toBe("error");
    expect(payload.commit).toBeNull();
    expect(payload.release).toBeNull();
    expect(healthHttpStatus(payload)).toBe(503);
  });
});
