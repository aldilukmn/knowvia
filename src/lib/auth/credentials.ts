import type { RoleName } from "@prisma/client";
import type { User } from "next-auth";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import { logger } from "@/lib/logger";
import { verifyPassword } from "./password";
import { loginSchema } from "./validation";

export interface GoogleOAuthConfig {
  clientId: string;
  clientSecret: string;
}

export interface CredentialsPrismaLike {
  user: {
    findUnique(args: {
      where: { email: string };
      select: {
        id: true;
        name: true;
        email: true;
        image: true;
        passwordHash: true;
        userRoles: { select: { role: { select: { name: true } } } };
      };
    }): Promise<{
      id: string;
      name: string | null;
      email: string;
      image: string | null;
      passwordHash: string | null;
      userRoles: Array<{ role: { name: RoleName } | null }>;
    } | null>;
  };
}

export interface DefaultRolePrismaLike {
  role: {
    findUnique(args: {
      where: { name: RoleName };
      select: { id: true };
    }): Promise<{ id: string } | null>;
  };
  userRole: {
    upsert(args: {
      where: { userId_roleId: { userId: string; roleId: string } };
      update: Record<string, never>;
      create: { userId: string; roleId: string };
    }): Promise<unknown>;
  };
}

/**
 * Resolves Google OAuth credentials from standard Auth.js v5 env vars (`AUTH_GOOGLE_*`)
 * with fallback to `GOOGLE_CLIENT_*`. Returns `null` unless both ID and secret are present.
 */
export function getGoogleOAuthConfig(
  rawEnv: Record<string, string | undefined> = process.env,
): GoogleOAuthConfig | null {
  const authGoogleId = rawEnv.AUTH_GOOGLE_ID?.trim();
  const authGoogleSecret = rawEnv.AUTH_GOOGLE_SECRET?.trim();
  if (authGoogleId && authGoogleSecret) {
    return {
      clientId: authGoogleId,
      clientSecret: authGoogleSecret,
    };
  }

  const legacyId = rawEnv.GOOGLE_CLIENT_ID?.trim();
  const legacySecret = rawEnv.GOOGLE_CLIENT_SECRET?.trim();
  if (legacyId && legacySecret) {
    return {
      clientId: legacyId,
      clientSecret: legacySecret,
    };
  }

  return null;
}

export function isGoogleOAuthConfigured(
  rawEnv: Record<string, string | undefined> = process.env,
): boolean {
  return getGoogleOAuthConfig(rawEnv) !== null;
}

/**
 * Authenticates email/password credentials against PostgreSQL using constant-time scrypt verification.
 * Returns `null` identically for unknown emails, OAuth-only accounts without `passwordHash`, and invalid passwords.
 */
export async function authorizeCredentials(
  rawCredentials: unknown,
  deps?: { prisma?: CredentialsPrismaLike },
): Promise<(User & { id: string; roles: RoleName[] }) | null> {
  // Auth.js v5 forwards transport keys (csrfToken, callbackUrl, etc.) into authorize();
  // extract only credential fields before validating with loginSchema.strict().
  const candidate =
    typeof rawCredentials === "object" && rawCredentials !== null
      ? {
          email: (rawCredentials as Record<string, unknown>).email,
          password: (rawCredentials as Record<string, unknown>).password,
        }
      : rawCredentials;

  const parsed = loginSchema.safeParse(candidate);
  if (!parsed.success) {
    return null;
  }

  try {
    const queryArgs = {
      where: { email: parsed.data.email },
      select: {
        id: true,
        name: true,
        email: true,
        image: true,
        passwordHash: true,
        userRoles: {
          select: {
            role: {
              select: {
                name: true,
              },
            },
          },
        },
      },
    } as const;

    const user = deps?.prisma
      ? await deps.prisma.user.findUnique(queryArgs)
      : await getPrismaClient().user.findUnique({
          where: { email: parsed.data.email },
          select: {
            id: true,
            name: true,
            email: true,
            image: true,
            passwordHash: true,
            userRoles: {
              select: {
                role: {
                  select: {
                    name: true,
                  },
                },
              },
            },
          },
        });

    if (!user || !user.passwordHash) {
      return null;
    }

    const valid = await verifyPassword(parsed.data.password, user.passwordHash);
    if (!valid) {
      return null;
    }

    const roles: RoleName[] = user.userRoles
      .map((entry) => entry.role?.name)
      .filter((roleName): roleName is RoleName => Boolean(roleName));

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      image: user.image,
      roles,
    };
  } catch (error) {
    logger.error(
      {
        event: "auth.credentials_lookup_failed",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Credentials authentication lookup failed",
    );
    return null;
  }
}

/**
 * Idempotently assigns the default `USER` role to newly created OAuth users.
 */
export async function assignDefaultUserRole(
  userId: string,
  deps?: { prisma?: DefaultRolePrismaLike },
): Promise<boolean> {
  if (!userId || typeof userId !== "string") {
    return false;
  }

  const userRoleRecord = deps?.prisma
    ? await deps.prisma.role.findUnique({
        where: { name: "USER" },
        select: { id: true },
      })
    : await getPrismaClient().role.findUnique({
        where: { name: "USER" },
        select: { id: true },
      });

  if (!userRoleRecord) {
    logger.error(
      { event: "auth.default_role_missing", roleName: "USER" },
      "Cannot assign default USER role because the Role record does not exist",
    );
    return false;
  }

  if (deps?.prisma) {
    await deps.prisma.userRole.upsert({
      where: {
        userId_roleId: {
          userId,
          roleId: userRoleRecord.id,
        },
      },
      update: {},
      create: {
        userId,
        roleId: userRoleRecord.id,
      },
    });
  } else {
    await getPrismaClient().userRole.upsert({
      where: {
        userId_roleId: {
          userId,
          roleId: userRoleRecord.id,
        },
      },
      update: {},
      create: {
        userId,
        roleId: userRoleRecord.id,
      },
    });
  }

  return true;
}
