import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import {
  checkSystemHealth,
  handleHealthRequest,
} from "@/lib/api/health";
import { apiSuccess } from "@/lib/api/response";
import { withApiHandler } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";

describe("API Foundation & Health Endpoint (Phase 1.5)", () => {
  it("wraps success, ZodError, AppError, and unexpected errors in standard v1 envelope", async () => {
    const okHandler = withApiHandler(async (_req, ctx) =>
      apiSuccess({ ok: true }, { requestId: ctx.requestId }),
    );
    const emptyCtx = { params: Promise.resolve({}) };
    const okRes = await okHandler(
      new NextRequest("http://localhost:3000/api/v1/test", {
        headers: { "x-request-id": "req-fixed-001" },
      }),
      emptyCtx,
    );
    expect(okRes.status).toBe(200);
    expect(okRes.headers.get("x-request-id")).toBe("req-fixed-001");
    expect(await okRes.json()).toEqual({
      success: true,
      data: { ok: true },
      meta: { requestId: "req-fixed-001" },
    });

    const zodHandler = withApiHandler(async () => {
      z.object({ email: z.string().email() }).parse({ email: "not-email" });
      return apiSuccess({}, { requestId: "unused" });
    });
    const zodRes = await zodHandler(
      new NextRequest("http://localhost:3000/api/v1/test"),
      emptyCtx,
    );
    expect(zodRes.status).toBe(400);
    const zodBody = await zodRes.json();
    expect(zodBody.success).toBe(false);
    expect(zodBody.error.code).toBe("VALIDATION_ERROR");
    expect(zodBody.error.details[0].path).toBe("email");
    expect(typeof zodBody.meta.requestId).toBe("string");

    const appErrHandler = withApiHandler(async () => {
      throw new AppError("CONFLICT", "Paper is referenced in a Deep Dive.");
    });
    const appErrRes = await appErrHandler(
      new NextRequest("http://localhost:3000/api/v1/test"),
      emptyCtx,
    );
    expect(appErrRes.status).toBe(409);
    expect((await appErrRes.json()).error.code).toBe("CONFLICT");

    const crashHandler = withApiHandler(async () => {
      throw new Error("postgresql://secret:pass@db:5432 crashed");
    });
    const crashRes = await crashHandler(
      new NextRequest("http://localhost:3000/api/v1/test"),
      emptyCtx,
    );
    expect(crashRes.status).toBe(500);
    const crashBody = await crashRes.json();
    expect(crashBody.error.code).toBe("INTERNAL_ERROR");
    expect(crashBody.error.message).not.toContain("postgresql://");
    expect(crashBody.error.message).not.toContain("secret");
  });

  it("reports healthy DB & Redis (200) and fails safely (503) when either service is down", async () => {
    const checkDbOk = vi.fn().mockResolvedValue(true);
    const checkRedisOk = vi.fn().mockResolvedValue(true);

    const status = await checkSystemHealth({
      checkDb: checkDbOk,
      checkRedis: checkRedisOk,
    });
    expect(status).toEqual({ db: "ok", redis: "ok" });

    const req = new NextRequest("http://localhost:3000/api/v1/health");
    const healthyRes = await handleHealthRequest(
      req,
      { requestId: "req-health-1" },
      { checkDb: checkDbOk, checkRedis: checkRedisOk },
    );
    expect(healthyRes.status).toBe(200);
    expect(await healthyRes.json()).toEqual({
      success: true,
      data: { db: "ok", redis: "ok" },
      meta: { requestId: "req-health-1" },
    });

    const dbDownWrapped = withApiHandler((r, ctx) =>
      handleHealthRequest(r, ctx, {
        checkDb: vi.fn().mockRejectedValue(new Error("ECONNREFUSED")),
        checkRedis: vi.fn().mockResolvedValue(true),
      }),
    );
    const dbDownRes = await dbDownWrapped(req, { params: Promise.resolve({}) });
    expect(dbDownRes.status).toBe(503);
    const dbDownBody = await dbDownRes.json();
    expect(dbDownBody.success).toBe(false);
    expect(dbDownBody.error.code).toBe("SERVICE_UNAVAILABLE");
    expect(dbDownBody.error.details).toEqual([{ db: "error", redis: "ok" }]);

    const redisDownWrapped = withApiHandler((r, ctx) =>
      handleHealthRequest(r, ctx, {
        checkDb: vi.fn().mockResolvedValue(true),
        checkRedis: vi.fn().mockResolvedValue(false),
      }),
    );
    const redisDownRes = await redisDownWrapped(req, { params: Promise.resolve({}) });
    expect(redisDownRes.status).toBe(503);
    const redisDownBody = await redisDownRes.json();
    expect(redisDownBody.error.details).toEqual([{ db: "ok", redis: "error" }]);
  });
});
