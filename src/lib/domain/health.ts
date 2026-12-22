export type HealthPayload = {
  status: "ok" | "error";
  db: "ok" | "error";
  version: string | null;
  commit: string | null;
  release: string | null;
  node: string | null;
};

export type HealthInput = {
  dbOk: boolean;
  version?: string | null;
  commit?: string | null;
  release?: string | null;
  node?: string | null;
};

function clean(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Pure health payload builder shared by /api/health and tests. */
export function buildHealthPayload(input: HealthInput): HealthPayload {
  return {
    status: input.dbOk ? "ok" : "error",
    db: input.dbOk ? "ok" : "error",
    version: clean(input.version),
    commit: clean(input.commit),
    release: clean(input.release),
    node: clean(input.node),
  };
}

export function healthHttpStatus(payload: HealthPayload): number {
  return payload.status === "ok" ? 200 : 503;
}
