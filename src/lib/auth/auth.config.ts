import type { RoleName } from "@prisma/client";
import type { NextAuthConfig, Session, User } from "next-auth";
import type { JWT } from "next-auth/jwt";

const KNOWN_ROLES = new Set<RoleName>(["USER", "EDITOR", "ADMIN"]);

function sanitizeRoles(rawRoles: unknown): RoleName[] {
  if (!Array.isArray(rawRoles)) {
    return [];
  }
  const unique = new Set<RoleName>();
  for (const role of rawRoles) {
    if (typeof role === "string" && KNOWN_ROLES.has(role as RoleName)) {
      unique.add(role as RoleName);
    }
  }
  return Array.from(unique);
}

/**
 * Least-privilege JWT builder. Keeps only minimal identity and UI-display roles,
 * never persisting password hashes or OAuth provider tokens into the token payload.
 */
export function buildJwtToken({
  token,
  user,
  resolvedRoles,
}: {
  token: JWT;
  user?: User;
  resolvedRoles?: RoleName[];
}): JWT {
  const userId =
    (typeof user?.id === "string" && user.id.length > 0 ? user.id : undefined) ??
    (typeof token.userId === "string" && token.userId.length > 0
      ? token.userId
      : undefined) ??
    (typeof token.sub === "string" && token.sub.length > 0 ? token.sub : undefined);

  const roles =
    resolvedRoles !== undefined
      ? sanitizeRoles(resolvedRoles)
      : user?.roles !== undefined
        ? sanitizeRoles(user.roles)
        : sanitizeRoles(token.roles);

  const nextToken: JWT = {
    sub: userId ?? token.sub,
    userId,
    name: user?.name ?? token.name ?? null,
    email: user?.email ?? token.email ?? null,
    picture: user?.image ?? token.picture ?? null,
    roles,
  };

  if (typeof token.iat === "number") {
    nextToken.iat = token.iat;
  }
  if (typeof token.exp === "number") {
    nextToken.exp = token.exp;
  }
  if (typeof token.jti === "string") {
    nextToken.jti = token.jti;
  }

  return nextToken;
}

/**
 * Maps verified JWT claims onto `session.user` with strict field allowlisting.
 */
export function buildSessionFromToken({
  session,
  token,
}: {
  session: Session;
  token: JWT;
}): Session {
  const userId =
    (typeof token.userId === "string" && token.userId.length > 0
      ? token.userId
      : undefined) ??
    (typeof token.sub === "string" && token.sub.length > 0 ? token.sub : "");

  return {
    expires: session.expires,
    user: {
      id: userId,
      name: token.name ?? session.user?.name ?? null,
      email: token.email ?? session.user?.email ?? "",
      image:
        typeof token.picture === "string"
          ? token.picture
          : (session.user?.image ?? null),
      roles: sanitizeRoles(token.roles),
    },
  };
}

/**
 * Edge-safe Auth.js v5 configuration (no Prisma, Node `crypto`, or DB imports).
 */
export const authConfig: NextAuthConfig = {
  session: {
    strategy: "jwt",
  },
  pages: {
    signIn: "/id/login",
  },
  providers: [],
  callbacks: {
    jwt({ token, user }) {
      return buildJwtToken({ token, user });
    },
    session({ session, token }) {
      return buildSessionFromToken({ session, token });
    },
  },
};
