import { NextRequest } from "next/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { POST as registerRoute } from "@/app/api/v1/auth/register/route";
import { resetServerEnvCacheForTests } from "@/config/env";
import { rateLimiter } from "@/infrastructure/cache/rate-limiter";
import {
  resetPrismaClientForTests,
  setPrismaClientForTests,
  type PrismaClient,
} from "@/infrastructure/database/prisma";
import { withApiHandler } from "@/lib/api/with-api-handler";
import {
  requireAdmin,
  requireAdminOrEditor,
  requireAuth,
  requireRole,
  withAdminGuard,
} from "@/lib/auth/rbac";
import {
  registerUser,
  type RegisterPrismaLike,
  type RegisterTxClient,
} from "@/lib/auth/register";
import * as passwordModule from "@/lib/auth/password";
import { AppError } from "@/lib/errors/app-error";

function createFakeRegisterPrisma(tx: {
  roleFindUnique?: RegisterTxClient["role"]["findUnique"];
  userFindUnique?: RegisterTxClient["user"]["findUnique"];
  userCreate?: RegisterTxClient["user"]["create"];
  userRoleCreate?: RegisterTxClient["userRole"]["create"];
}): RegisterPrismaLike {
  const client: RegisterTxClient = {
    role: {
      findUnique:
        tx.roleFindUnique ??
        vi
          .fn<RegisterTxClient["role"]["findUnique"]>()
          .mockResolvedValue({ id: "role-1", name: "USER" }),
    },
    user: {
      findUnique:
        tx.userFindUnique ??
        vi.fn<RegisterTxClient["user"]["findUnique"]>().mockResolvedValue(null),
      create:
        tx.userCreate ?? vi.fn<RegisterTxClient["user"]["create"]>(),
    },
    userRole: {
      create:
        tx.userRoleCreate ??
        vi.fn<RegisterTxClient["userRole"]["create"]>().mockResolvedValue({}),
    },
  };

  return {
    $transaction: async (fn) => fn(client),
  };
}

describe("Category C: User Registration & Security", () => {
  afterEach(() => {
    resetPrismaClientForTests();
    resetServerEnvCacheForTests();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it("registers a new user atomically with scrypt hash and default USER role", async () => {
    const createUser = vi.fn().mockResolvedValue({
      id: "new-user-1",
      name: "Budi Santoso",
      email: "budi@knowvia.local",
      preferredLanguage: "id",
      createdAt: new Date("2026-12-14T12:00:00.000Z"),
    });
    const createUserRole = vi.fn().mockResolvedValue({});

    const fakePrisma = createFakeRegisterPrisma({
      userCreate: createUser,
      userRoleCreate: createUserRole,
    });

    const result = await registerUser(
      {
        name: "Budi Santoso",
        email: "  BUDI@Knowvia.Local ",
        password: "StrongPassword#1",
      },
      { prisma: fakePrisma },
    );

    expect(result.email).toBe("budi@knowvia.local");
    expect(result.roles).toEqual(["USER"]);
    expect(result).not.toHaveProperty("passwordHash");

    const createPayload = createUser.mock.calls[0]?.[0]?.data;
    expect(createPayload.passwordHash).toMatch(
      /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/,
    );
    expect(createUserRole).toHaveBeenCalledWith({
      data: { userId: "new-user-1", roleId: "role-1" },
    });
  });

  it("rejects duplicate email with 409 CONFLICT and rejects role mass assignment", async () => {
    const txCreate = vi.fn();
    const fakePrisma = createFakeRegisterPrisma({
      userFindUnique: vi.fn().mockResolvedValue({ id: "existing-user" }),
      userCreate: txCreate,
    });

    await expect(
      registerUser(
        {
          name: "Existing",
          email: "existing@knowvia.local",
          password: "StrongPassword#1",
        },
        { prisma: fakePrisma },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", statusCode: 409 });
    expect(txCreate).not.toHaveBeenCalled();

    await expect(
      registerUser(
        {
          name: "Attacker",
          email: "attacker@knowvia.local",
          password: "StrongPassword#1",
          role: "ADMIN",
        },
        { prisma: fakePrisma },
      ),
    ).rejects.toThrow();
  });

  it("fails safely if default USER role is missing from database", async () => {
    const createUser = vi.fn();
    const fakePrisma = createFakeRegisterPrisma({
      roleFindUnique: vi.fn().mockResolvedValue(null),
      userCreate: createUser,
    });

    await expect(
      registerUser(
        {
          name: "New User",
          email: "new@knowvia.local",
          password: "StrongPassword#1",
        },
        { prisma: fakePrisma },
      ),
    ).rejects.toMatchObject({ code: "INTERNAL_ERROR", statusCode: 500 });
    expect(createUser).not.toHaveBeenCalled();
  });

  it("returns 429 RATE_LIMITED and 503 SERVICE_UNAVAILABLE from POST /api/v1/auth/register when rate limiter blocks", async () => {
    vi.spyOn(rateLimiter, "consume").mockResolvedValueOnce({
      allowed: false,
      limit: 10,
      remaining: 0,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 60,
      degraded: false,
    });

    const req = new NextRequest("http://localhost:3000/api/v1/auth/register", {
      method: "POST",
      headers: { "content-type": "application/json", "x-forwarded-for": "1.2.3.4" },
      body: JSON.stringify({
        name: "Test User",
        email: "test@knowvia.local",
        password: "Password123!",
      }),
    });

    const limitedRes = await registerRoute(req, {
      params: Promise.resolve({}),
    });
    expect(limitedRes.status).toBe(429);
    const limitedJson = (await limitedRes.json()) as {
      error?: { code?: string };
    };
    expect(limitedJson.error?.code).toBe("RATE_LIMITED");

    vi.spyOn(rateLimiter, "consume").mockResolvedValueOnce({
      allowed: false,
      limit: 10,
      remaining: 0,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 60,
      degraded: true,
    });

    const degradedRes = await registerRoute(req, {
      params: Promise.resolve({}),
    });
    expect(degradedRes.status).toBe(503);
  });

  it("maps P2002 race conditions to 409 CONFLICT and preserves atomic rollback when userRole creation fails", async () => {
    const p2002Prisma: RegisterPrismaLike = {
      $transaction: async () => {
        throw Object.assign(new Error("Unique constraint failed"), {
          code: "P2002",
        });
      },
    };

    await expect(
      registerUser(
        {
          name: "Race User",
          email: "race@knowvia.local",
          password: "StrongPassword#1",
        },
        { prisma: p2002Prisma },
      ),
    ).rejects.toMatchObject({ code: "CONFLICT", statusCode: 409 });

    const roleFailPrisma = createFakeRegisterPrisma({
      userCreate: vi.fn().mockResolvedValue({
        id: "rolled-back-user",
        name: "Fail Role User",
        email: "failrole@knowvia.local",
        preferredLanguage: "id",
        createdAt: new Date("2026-12-14T12:00:00.000Z"),
      }),
      userRoleCreate: vi
        .fn()
        .mockRejectedValue(new Error("FK constraint failure")),
    });

    await expect(
      registerUser(
        {
          name: "Fail Role User",
          email: "failrole@knowvia.local",
          password: "StrongPassword#1",
        },
        { prisma: roleFailPrisma },
      ),
    ).rejects.toThrow("FK constraint failure");
  });

  it("hashes password before starting transaction and returns sanitized 500 if transaction acquisition fails (P2028)", async () => {
    vi.stubGlobal("window", undefined);
    vi.stubEnv("NODE_ENV", "test");
    vi.stubEnv(
      "DATABASE_URL",
      "postgresql://knowvia:knowvia_dev_password@127.0.0.1:5432/knowvia?schema=public",
    );
    vi.stubEnv("POSTGRES_PASSWORD", "knowvia_dev_password");
    vi.stubEnv("REDIS_URL", "redis://127.0.0.1:6379");
    vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:9000");
    vi.stubEnv("S3_ACCESS_KEY_ID", "knowvia_minio_dev");
    vi.stubEnv("S3_SECRET_ACCESS_KEY", "knowvia_minio_dev_secret");
    vi.stubEnv(
      "AUTH_SECRET",
      "knowvia-local-dev-auth-secret-change-in-production-32ch",
    );

    vi.spyOn(rateLimiter, "consume").mockResolvedValueOnce({
      allowed: true,
      limit: 10,
      remaining: 9,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 60,
      degraded: false,
    });

    const callOrder: string[] = [];
    const origHash = passwordModule.hashPassword;
    vi.spyOn(passwordModule, "hashPassword").mockImplementation(async (pw) => {
      callOrder.push("hashPassword");
      return origHash(pw);
    });

    const p2028Error = Object.assign(
      new Error(
        "Transaction API error: Unable to start a transaction in the given time.",
      ),
      { code: "P2028" },
    );

    setPrismaClientForTests({
      $transaction: vi.fn().mockImplementation(async () => {
        callOrder.push("$transaction");
        throw p2028Error;
      }),
    } as unknown as PrismaClient);

    const secretPassword = "VerySecretPassword#99";
    const req = new NextRequest("http://localhost:3000/api/v1/auth/register", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-forwarded-for": "10.0.0.1",
      },
      body: JSON.stringify({
        name: "Timeout Test",
        email: "timeout@knowvia.local",
        password: secretPassword,
      }),
    });

    const res = await registerRoute(req, { params: Promise.resolve({}) });
    expect(callOrder).toEqual(["hashPassword", "$transaction"]);
    expect(res.status).toBe(500);
    expect(res.headers.get("x-request-id")).toBeTruthy();

    const bodyText = await res.text();
    expect(bodyText).toContain("INTERNAL_ERROR");
    expect(bodyText).not.toContain(secretPassword);
    expect(bodyText).not.toContain("scrypt$");
    expect(bodyText).not.toContain("knowvia_dev_password");
  });
});

describe("Category E: DB-Verified RBAC & Admin Route Guards", () => {
  it("requires authentication before role verification", async () => {
    await expect(
      requireAuth({ getSession: async () => null }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED", statusCode: 401 });
  });

  it("re-queries database roles and rejects stale JWT ADMIN claims when DB has only USER", async () => {
    const findMany = vi
      .fn()
      .mockResolvedValue([{ role: { name: "USER" } }]);

    const staleAdminSession = {
      expires: "2027-01-01T00:00:00.000Z",
      user: {
        id: "demoted-user-1",
        email: "demoted@knowvia.local",
        name: "Demoted",
        roles: ["ADMIN" as const],
      },
    };

    await expect(
      requireAdmin({
        getSession: async () => staleAdminSession,
        prisma: { userRole: { findMany } },
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN", statusCode: 403 });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: "demoted-user-1" } }),
    );
  });

  it("allows ADMIN and EDITOR appropriately via DB verification and fails closed on DB error", async () => {
    const editorSession = {
      expires: "2027-01-01T00:00:00.000Z",
      user: {
        id: "editor-1",
        email: "editor@knowvia.local",
        name: "Editor",
        roles: ["EDITOR" as const],
      },
    };

    const editorAuth = await requireAdminOrEditor({
      getSession: async () => editorSession,
      prisma: {
        userRole: {
          findMany: vi.fn().mockResolvedValue([{ role: { name: "EDITOR" } }]),
        },
      },
    });
    expect(editorAuth.roles).toEqual(["EDITOR"]);

    await expect(
      requireRole(["ADMIN"], {
        getSession: async () => editorSession,
        prisma: {
          userRole: {
            findMany: vi.fn().mockRejectedValue(new Error("DB unreachable")),
          },
        },
      }),
    ).rejects.toBeInstanceOf(AppError);

    const guarded = withApiHandler(
      withAdminGuard(
        async (_req, ctx) =>
          Response.json({ ok: true, userId: ctx.auth.userId }),
        {
          deps: {
            getSession: async () => ({
              ...editorSession,
              user: { ...editorSession.user, id: "admin-1", roles: ["ADMIN"] },
            }),
            prisma: {
              userRole: {
                findMany: vi
                  .fn()
                  .mockResolvedValue([{ role: { name: "ADMIN" } }]),
              },
            },
          },
        },
      ),
    );

    const okResponse = await guarded(
      new NextRequest("http://localhost:3000/api/v1/admin/ping"),
      { params: Promise.resolve({}) },
    );
    expect(okResponse.status).toBe(200);
  });

  it("enforces full role permission matrix across USER, EDITOR, ADMIN and rejects unauthenticated/tampered requests", async () => {
    const buildGuardedRoute = (
      sessionUser: { id: string; roles: Array<"USER" | "EDITOR" | "ADMIN"> } | null,
      dbRoles: Array<"USER" | "EDITOR" | "ADMIN">,
      allowedRoles?: readonly ("USER" | "EDITOR" | "ADMIN")[],
    ) =>
      withApiHandler(
        withAdminGuard(
          async (_req, ctx) =>
            Response.json({ ok: true, userId: ctx.auth.userId, roles: ctx.auth.roles }),
          {
            allowedRoles,
            deps: {
              getSession: async () =>
                sessionUser
                  ? {
                      expires: "2027-01-01T00:00:00.000Z",
                      user: {
                        id: sessionUser.id,
                        email: `${sessionUser.id}@knowvia.local`,
                        name: sessionUser.id,
                        roles: sessionUser.roles,
                      },
                    }
                  : null,
              prisma: {
                userRole: {
                  findMany: vi
                    .fn()
                    .mockResolvedValue(dbRoles.map((name) => ({ role: { name } }))),
                },
              },
            },
          },
        ),
      );

    // 1. Unauthenticated -> 401
    const unauthRes = await buildGuardedRoute(null, [])(
      new NextRequest("http://localhost:3000/api/v1/admin/users"),
      { params: Promise.resolve({}) },
    );
    expect(unauthRes.status).toBe(401);

    // 2. USER -> 403 on both ADMIN and EDITORIAL routes
    const userAdminRes = await buildGuardedRoute(
      { id: "u-1", roles: ["USER"] },
      ["USER"],
      ["ADMIN"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/users"), {
      params: Promise.resolve({}),
    });
    expect(userAdminRes.status).toBe(403);

    const userEditorialRes = await buildGuardedRoute(
      { id: "u-1", roles: ["USER"] },
      ["USER"],
      ["ADMIN", "EDITOR"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/deep-dives"), {
      params: Promise.resolve({}),
    });
    expect(userEditorialRes.status).toBe(403);

    // 3. EDITOR -> 200 on EDITORIAL, 403 on ADMIN
    const editorEditorialRes = await buildGuardedRoute(
      { id: "e-1", roles: ["EDITOR"] },
      ["EDITOR"],
      ["ADMIN", "EDITOR"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/deep-dives"), {
      params: Promise.resolve({}),
    });
    expect(editorEditorialRes.status).toBe(200);

    const editorAdminRes = await buildGuardedRoute(
      { id: "e-1", roles: ["EDITOR"] },
      ["EDITOR"],
      ["ADMIN"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/users"), {
      params: Promise.resolve({}),
    });
    expect(editorAdminRes.status).toBe(403);

    // 4. ADMIN -> 200 on both EDITORIAL and ADMIN
    const adminEditorialRes = await buildGuardedRoute(
      { id: "a-1", roles: ["ADMIN"] },
      ["ADMIN"],
      ["ADMIN", "EDITOR"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/deep-dives"), {
      params: Promise.resolve({}),
    });
    expect(adminEditorialRes.status).toBe(200);

    const adminOnlyRes = await buildGuardedRoute(
      { id: "a-1", roles: ["ADMIN"] },
      ["ADMIN"],
      ["ADMIN"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/users"), {
      params: Promise.resolve({}),
    });
    expect(adminOnlyRes.status).toBe(200);

    // 5. Tampered JWT/session claims cannot escalate privilege
    const tamperedUserRes = await buildGuardedRoute(
      { id: "u-1", roles: ["ADMIN", "EDITOR"] },
      ["USER"],
      ["ADMIN", "EDITOR"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/deep-dives"), {
      params: Promise.resolve({}),
    });
    expect(tamperedUserRes.status).toBe(403);

    const tamperedEditorRes = await buildGuardedRoute(
      { id: "e-1", roles: ["ADMIN"] },
      ["EDITOR"],
      ["ADMIN"],
    )(new NextRequest("http://localhost:3000/api/v1/admin/users"), {
      params: Promise.resolve({}),
    });
    expect(tamperedEditorRes.status).toBe(403);
  });

  it("reflects immediate DB role revocation/promotion without waiting for JWT expiry and fails closed (503) on DB error", async () => {
    const dynamicFindMany = vi
      .fn()
      .mockResolvedValueOnce([{ role: { name: "ADMIN" } }])
      .mockResolvedValueOnce([{ role: { name: "USER" } }])
      .mockResolvedValueOnce([{ role: { name: "EDITOR" } }])
      .mockRejectedValueOnce(new Error("PostgreSQL connection refused"));

    const staticUnexpiredSession = {
      expires: "2027-01-01T00:00:00.000Z",
      user: {
        id: "ephemeral-user-1",
        email: "ephemeral@knowvia.local",
        name: "Ephemeral",
        roles: ["ADMIN" as const],
      },
    };

    const adminRoute = withApiHandler(
      withAdminGuard(async (_req, ctx) => Response.json({ roles: ctx.auth.roles }), {
        allowedRoles: ["ADMIN"],
        deps: {
          getSession: async () => staticUnexpiredSession,
          prisma: { userRole: { findMany: dynamicFindMany } },
        },
      }),
    );

    const editorialRoute = withApiHandler(
      withAdminGuard(async (_req, ctx) => Response.json({ roles: ctx.auth.roles }), {
        allowedRoles: ["ADMIN", "EDITOR"],
        deps: {
          getSession: async () => staticUnexpiredSession,
          prisma: { userRole: { findMany: dynamicFindMany } },
        },
      }),
    );

    const first = await adminRoute(
      new NextRequest("http://localhost:3000/api/v1/admin/users"),
      { params: Promise.resolve({}) },
    );
    expect(first.status).toBe(200);

    // Same unexpired JWT, DB downgraded to USER -> 403 immediately
    const second = await adminRoute(
      new NextRequest("http://localhost:3000/api/v1/admin/users"),
      { params: Promise.resolve({}) },
    );
    expect(second.status).toBe(403);

    // Same session, DB updated to EDITOR -> 200 on editorial guard
    const third = await editorialRoute(
      new NextRequest("http://localhost:3000/api/v1/admin/deep-dives"),
      { params: Promise.resolve({}) },
    );
    expect(third.status).toBe(200);

    // DB failure -> fail-closed 503 SERVICE_UNAVAILABLE even when JWT says ADMIN
    const fourth = await adminRoute(
      new NextRequest("http://localhost:3000/api/v1/admin/users"),
      { params: Promise.resolve({}) },
    );
    expect(fourth.status).toBe(503);
    const fourthJson = (await fourth.json()) as { error?: { code?: string } };
    expect(fourthJson.error?.code).toBe("SERVICE_UNAVAILABLE");
  });

  it("rejects HTTP POST /api/v1/auth/register payloads attempting to inject role or roles (400 VALIDATION_ERROR)", async () => {
    vi.spyOn(rateLimiter, "consume").mockResolvedValue({
      allowed: true,
      limit: 10,
      remaining: 9,
      resetAt: new Date(Date.now() + 60_000),
      retryAfterSeconds: 60,
      degraded: false,
    });

    for (const extraField of [{ role: "ADMIN" }, { roles: ["ADMIN"] }]) {
      const req = new NextRequest("http://localhost:3000/api/v1/auth/register", {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-forwarded-for": "127.0.0.1",
        },
        body: JSON.stringify({
          name: "Privilege Escalator",
          email: "escalator@knowvia.local",
          password: "StrongPassword#1",
          ...extraField,
        }),
      });

      const res = await registerRoute(req, { params: Promise.resolve({}) });
      expect(res.status).toBe(400);
      const json = (await res.json()) as { error?: { code?: string } };
      expect(json.error?.code).toBe("VALIDATION_ERROR");
    }
  });
});
