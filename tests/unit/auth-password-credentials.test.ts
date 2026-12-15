import { afterEach, describe, expect, it, vi } from "vitest";
import { createServerAuthConfig } from "@/lib/auth/auth";
import { buildJwtToken, buildSessionFromToken } from "@/lib/auth/auth.config";
import {
  assignDefaultUserRole,
  authorizeCredentials,
  getGoogleOAuthConfig,
  isGoogleOAuthConfigured,
} from "@/lib/auth/credentials";
import { hashPassword, verifyPassword } from "@/lib/auth/password";
import { sanitizeCallbackUrl } from "@/lib/auth/redirect";

describe("Category A: Password Hashing (crypto.scrypt)", () => {
  it("hashes passwords with random 16-byte salt and scrypt format", async () => {
    const first = await hashPassword("KnowviaResearch#2026");
    const second = await hashPassword("KnowviaResearch#2026");

    expect(first).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(second).toMatch(/^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
    expect(first).not.toBe(second);
  });

  it("verifies matching passwords and rejects incorrect or malformed hashes safely", async () => {
    const stored = await hashPassword("ValidAcademicPass1!");

    expect(await verifyPassword("ValidAcademicPass1!", stored)).toBe(true);
    expect(await verifyPassword("WrongPassword1!", stored)).toBe(false);
    expect(await verifyPassword("", stored)).toBe(false);
    expect(await verifyPassword("ValidAcademicPass1!", null)).toBe(false);
    expect(await verifyPassword("ValidAcademicPass1!", undefined)).toBe(false);
    expect(await verifyPassword("ValidAcademicPass1!", "bcrypt$abc$def")).toBe(
      false,
    );
    expect(await verifyPassword("ValidAcademicPass1!", "malformed-string")).toBe(
      false,
    );
  });
});

describe("Category B: Credentials Provider Authentication", () => {
  it("normalizes email and authenticates valid credentials without returning passwordHash", async () => {
    const passwordHash = await hashPassword("SecretPass123!");
    const findUnique = vi.fn().mockResolvedValue({
      id: "user-123",
      name: "Dr. Nadia",
      email: "nadia@knowvia.local",
      image: null,
      passwordHash,
      userRoles: [{ role: { name: "EDITOR" } }],
    });

    const user = await authorizeCredentials(
      { email: "  NADIA@Knowvia.Local  ", password: "SecretPass123!" },
      { prisma: { user: { findUnique } } },
    );

    expect(findUnique).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { email: "nadia@knowvia.local" },
      }),
    );
    expect(user).toEqual({
      id: "user-123",
      name: "Dr. Nadia",
      email: "nadia@knowvia.local",
      image: null,
      roles: ["EDITOR"],
    });
    expect(user).not.toHaveProperty("passwordHash");
  });

  it("returns identical null for unknown user, OAuth-only user (null passwordHash), and wrong password", async () => {
    const passwordHash = await hashPassword("RealPass123!");

    const unknownResult = await authorizeCredentials(
      { email: "missing@knowvia.local", password: "RealPass123!" },
      { prisma: { user: { findUnique: vi.fn().mockResolvedValue(null) } } },
    );

    const oauthOnlyResult = await authorizeCredentials(
      { email: "google@knowvia.local", password: "RealPass123!" },
      {
        prisma: {
          user: {
            findUnique: vi.fn().mockResolvedValue({
              id: "oauth-1",
              name: "Google User",
              email: "google@knowvia.local",
              image: null,
              passwordHash: null,
              userRoles: [{ role: { name: "USER" } }],
            }),
          },
        },
      },
    );

    const wrongPasswordResult = await authorizeCredentials(
      { email: "reader@knowvia.local", password: "WrongPassword!" },
      {
        prisma: {
          user: {
            findUnique: vi.fn().mockResolvedValue({
              id: "user-2",
              name: "Reader",
              email: "reader@knowvia.local",
              image: null,
              passwordHash,
              userRoles: [{ role: { name: "USER" } }],
            }),
          },
        },
      },
    );

    expect(unknownResult).toBeNull();
    expect(oauthOnlyResult).toBeNull();
    expect(wrongPasswordResult).toBeNull();
  });

  it("ignores Auth.js v5 transport keys (csrfToken, callbackUrl) when authorizing credentials", async () => {
    const passwordHash = await hashPassword("SecretPass123!");
    const findUnique = vi.fn().mockResolvedValue({
      id: "user-authjs-1",
      name: "Ajeng",
      email: "ajeng@knowvia.local",
      image: null,
      passwordHash,
      userRoles: [{ role: { name: "USER" } }],
    });

    const user = await authorizeCredentials(
      {
        email: "ajeng@knowvia.local",
        password: "SecretPass123!",
        csrfToken: "csrf-token-123",
        callbackUrl: "http://localhost:3000/id",
        redirect: "false",
        json: "true",
      },
      { prisma: { user: { findUnique } } },
    );

    expect(user).toEqual({
      id: "user-authjs-1",
      name: "Ajeng",
      email: "ajeng@knowvia.local",
      image: null,
      roles: ["USER"],
    });
    expect(user).not.toHaveProperty("passwordHash");
  });
});

describe("Category D: Google OAuth Conditional Configuration & Default Role", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("disables Google provider cleanly when credentials are missing or incomplete", () => {
    expect(getGoogleOAuthConfig({})).toBeNull();
    expect(isGoogleOAuthConfigured({ AUTH_GOOGLE_ID: "only-id" })).toBe(false);

    const configWithoutGoogle = createServerAuthConfig({});
    expect(configWithoutGoogle.providers).toHaveLength(1);
  });

  it("enables Google provider with allowDangerousEmailAccountLinking=false when configured", () => {
    const env = {
      AUTH_GOOGLE_ID: "google-client-id-123",
      AUTH_GOOGLE_SECRET: "google-client-secret-456",
    };

    expect(isGoogleOAuthConfigured(env)).toBe(true);
    const configWithGoogle = createServerAuthConfig(env);
    expect(configWithGoogle.providers).toHaveLength(2);

    const googleProvider = configWithGoogle.providers[1] as {
      id?: string;
      options?: { allowDangerousEmailAccountLinking?: boolean };
    };
    expect(googleProvider.id).toBe("google");
    expect(googleProvider.options?.allowDangerousEmailAccountLinking).toBe(false);
  });

  it("idempotently assigns default USER role to newly created OAuth users", async () => {
    const upsert = vi.fn().mockResolvedValue({});
    const findUnique = vi.fn().mockResolvedValue({ id: "role-user-id" });

    const assigned = await assignDefaultUserRole("oauth-user-1", {
      prisma: {
        role: { findUnique },
        userRole: { upsert },
      },
    });

    expect(assigned).toBe(true);
    expect(upsert).toHaveBeenCalledWith({
      where: {
        userId_roleId: {
          userId: "oauth-user-1",
          roleId: "role-user-id",
        },
      },
      update: {},
      create: {
        userId: "oauth-user-1",
        roleId: "role-user-id",
      },
    });
  });
});

describe("Category F: JWT, Session Least Privilege & Open Redirect Defense", () => {
  it("strips sensitive fields from JWT tokens and Session objects", () => {
    const dirtyInputUser = {
      id: "user-99",
      name: "Researcher",
      email: "researcher@knowvia.local",
      roles: ["USER", "INVALID_ROLE" as never],
      passwordHash: "scrypt$leak$leak",
      accessToken: "oauth-secret-access",
      refreshToken: "oauth-secret-refresh",
    };

    const jwt = buildJwtToken({
      token: {
        accessToken: "stale-secret",
        passwordHash: "stale-hash",
      } as never,
      user: dirtyInputUser as never,
    });

    expect(jwt.userId).toBe("user-99");
    expect(jwt.roles).toEqual(["USER"]);
    expect(jwt).not.toHaveProperty("passwordHash");
    expect(jwt).not.toHaveProperty("accessToken");
    expect(jwt).not.toHaveProperty("refreshToken");

    const session = buildSessionFromToken({
      session: {
        expires: "2027-01-01T00:00:00.000Z",
        user: { id: "", name: null, email: "", roles: [] },
      },
      token: jwt,
    });

    expect(session.user.id).toBe("user-99");
    expect(session.user.roles).toEqual(["USER"]);
    expect(session.user).not.toHaveProperty("passwordHash");
    expect(session.user).not.toHaveProperty("accessToken");
  });

  it("blocks external, protocol-relative, backslash, and script redirect targets", () => {
    expect(sanitizeCallbackUrl("/en/library?q=climate#top", "/id")).toBe(
      "/en/library?q=climate#top",
    );
    expect(sanitizeCallbackUrl("https://evil.example/phish", "/id")).toBe("/id");
    expect(sanitizeCallbackUrl("//evil.example/phish", "/id")).toBe("/id");
    expect(sanitizeCallbackUrl("/\\evil.example", "/en")).toBe("/en");
    expect(sanitizeCallbackUrl("javascript:alert(1)", "/id")).toBe("/id");
    expect(sanitizeCallbackUrl("", "/id")).toBe("/id");
  });
});
