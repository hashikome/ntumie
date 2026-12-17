import { describe, expect, it } from "bun:test";
import { PrismaService } from "src/database/prisma.service";
import { HealthService } from "./health.service";
import { RedisQueueReadinessService } from "./redis-queue-readiness.service";

const up = { ping: async () => {}, teamMember: { count: async () => 1 } };
const down = {
  ping: async () => {
    throw new Error("down");
  },
};

function service(prisma: object, redis: object) {
  return new HealthService(
    prisma as unknown as PrismaService,
    redis as unknown as RedisQueueReadinessService,
  );
}

describe("HealthService", () => {
  it("liveness never touches dependencies", () => {
    expect(service(down, down).health()).toEqual({ status: "ok" });
  });

  it("is ready when both dependencies answer", async () => {
    const readiness = await service(up, up).readiness();
    expect(readiness.status).toBe("ready");
    expect(readiness.dependencies).toEqual({ postgres: "ready", redisQueue: "ready" });
  });

  it("degrades — not fails — when only the queue Redis is down", async () => {
    const readiness = await service(up, down).readiness();
    expect(readiness.status).toBe("degraded");
    expect(readiness.dependencies.redisQueue).toBe("unavailable");
  });

  it("serves with no admin, and says how to make one", async () => {
    const none = { ...up, teamMember: { count: async () => 0 } };
    const readiness = await service(none, up).readiness();
    expect(readiness).toMatchObject({
      status: "ready",
      admin: "missing",
      adminHint: "no admin: run bootstrap-admin EMAIL",
    });
    expect((await service(up, up).readiness()).admin).toBe("present");
  });

  it("is unavailable when the authoritative store is down", async () => {
    const readiness = await service(down, up).readiness();
    expect(readiness.status).toBe("unavailable");
  });
});
