import type { RoleName } from "@prisma/client";
import type { Session } from "next-auth";
import type { NextRequest } from "next/server";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import type { ApiHandlerContext } from "@/lib/api/with-api-handler";
import { AppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";

export interface RbacPrismaLike {
  userRole: {
    findMany(args: {
      where: { userId: string };
      select: { role: { select: { name: true } } };
    }): Promise<Array<{ role: { name: RoleName } | null }>>;
  };
}

export interface RbacDeps {
  prisma?: RbacPrismaLike;
  getSession?: () => Promise<Session | null>;
}

export interface AuthenticatedContext {
  userId: string;
  session: Session;
}

export interface AuthorizedContext extends AuthenticatedContext {
  roles: RoleName[];
}

async function resolveDefaultSession(): Promise<Session | null> {
  const { auth } = await import("./auth");
  return auth();
}

/**
 * Reads authoritative role assignments directly from PostgreSQL `UserRole -> Role`.
 * Fails closed (`SERVICE_UNAVAILABLE`) on any database failure rather than falling back to JWT claims.
 */
export async function fetchUserRolesFromDatabase(
  userId: string,
  prisma: RbacPrismaLike = getPrismaClient(),
): Promise<RoleName[]> {
  if (!userId || typeof userId !== "string") {
    return [];
  }

  try {
    const records = await prisma.userRole.findMany({
      where: { userId },
      select: {
        role: {
          select: {
            name: true,
          },
        },
      },
    });

    const roles = new Set<RoleName>();
    for (const record of records) {
      if (record.role?.name) {
        roles.add(record.role.name);
      }
    }
    return Array.from(roles);
  } catch (error) {
    logger.error(
      {
        event: "auth.rbac_db_lookup_failed",
        errorName: error instanceof Error ? error.name : "UnknownError",
      },
      "Database role lookup failed; failing closed",
    );
    throw new AppError(
      "SERVICE_UNAVAILABLE",
      "Unable to verify permissions at this time.",
      { statusCode: 503, cause: error },
    );
  }
}

/**
 * Requires an active authenticated Auth.js session with a non-empty `user.id`.
 */
export async function requireAuth(
  deps?: RbacDeps,
): Promise<AuthenticatedContext> {
  const getSession = deps?.getSession ?? resolveDefaultSession;
  const session = await getSession();

  if (!session?.user?.id) {
    throw new AppError("UNAUTHORIZED", "Authentication is required.", {
      statusCode: 401,
    });
  }

  return {
    userId: session.user.id,
    session,
  };
}

/**
 * Enforces role-based authorization using live database roles (ignoring JWT role claims).
 */
export async function requireRole(
  allowedRoles: readonly RoleName[],
  deps?: RbacDeps,
): Promise<AuthorizedContext> {
  const { userId, session } = await requireAuth(deps);
  const roles = await fetchUserRolesFromDatabase(userId, deps?.prisma);

  const hasPermission = roles.some((role) => allowedRoles.includes(role));
  if (!hasPermission) {
    throw new AppError(
      "FORBIDDEN",
      "You do not have permission to perform this action.",
      { statusCode: 403 },
    );
  }

  return {
    userId,
    roles,
    session,
  };
}

export async function requireAdmin(deps?: RbacDeps): Promise<AuthorizedContext> {
  return requireRole(["ADMIN"], deps);
}

export async function requireAdminOrEditor(
  deps?: RbacDeps,
): Promise<AuthorizedContext> {
  return requireRole(["ADMIN", "EDITOR"], deps);
}

/**
 * Reusable guard wrapper for `/api/v1/admin/*` handlers inside `withApiHandler`.
 * Always verifies roles against PostgreSQL before invoking the handler.
 */
export function withAdminGuard<
  TParams extends Record<string, string | string[]> = Record<string, string>,
>(
  handler: (
    request: NextRequest,
    context: ApiHandlerContext<TParams> & { auth: AuthorizedContext },
  ) => Promise<Response>,
  options?: {
    allowedRoles?: readonly RoleName[];
    deps?: RbacDeps;
  },
) {
  const allowedRoles = options?.allowedRoles ?? (["ADMIN"] as const);

  return async (
    request: NextRequest,
    context: ApiHandlerContext<TParams>,
  ): Promise<Response> => {
    const authContext = await requireRole(allowedRoles, options?.deps);
    return handler(request, { ...context, auth: authContext });
  };
}
