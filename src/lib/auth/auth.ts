import { PrismaAdapter } from "@auth/prisma-adapter";
import type { PrismaClient, RoleName } from "@prisma/client";
import NextAuth, { type NextAuthConfig } from "next-auth";
import Credentials from "next-auth/providers/credentials";
import Google from "next-auth/providers/google";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import { authConfig, buildJwtToken, buildSessionFromToken } from "./auth.config";
import {
  assignDefaultUserRole,
  authorizeCredentials,
  getGoogleOAuthConfig,
} from "./credentials";
import { fetchUserRolesFromDatabase } from "./rbac";

const lazyPrismaClient = new Proxy({} as PrismaClient, {
  get(_target, prop, receiver) {
    const client = getPrismaClient();
    const value = Reflect.get(client, prop, receiver);
    return typeof value === "function" ? value.bind(client) : value;
  },
});

export function createServerAuthConfig(
  rawEnv: Record<string, string | undefined> = process.env,
): NextAuthConfig {
  const googleConfig = getGoogleOAuthConfig(rawEnv);

  const providers: NextAuthConfig["providers"] = [
    Credentials({
      id: "credentials",
      name: "Email and Password",
      credentials: {
        email: { label: "Email", type: "email" },
        password: { label: "Password", type: "password" },
      },
      async authorize(credentials) {
        return authorizeCredentials(credentials);
      },
    }),
  ];

  if (googleConfig) {
    providers.push(
      Google({
        clientId: googleConfig.clientId,
        clientSecret: googleConfig.clientSecret,
        allowDangerousEmailAccountLinking: false,
      }),
    );
  }

  return {
    ...authConfig,
    adapter: PrismaAdapter(lazyPrismaClient),
    providers,
    events: {
      async createUser({ user }) {
        if (user.id) {
          await assignDefaultUserRole(user.id);
        }
      },
    },
    callbacks: {
      async jwt({ token, user, account }) {
        let resolvedRoles: RoleName[] | undefined;

        if (user) {
          if (Array.isArray(user.roles)) {
            resolvedRoles = user.roles;
          } else if (user.id) {
            try {
              let roles = await fetchUserRolesFromDatabase(user.id);
              if (roles.length === 0 && account?.provider === "google") {
                const assigned = await assignDefaultUserRole(user.id);
                if (assigned) {
                  roles = await fetchUserRolesFromDatabase(user.id);
                }
              }
              resolvedRoles = roles;
            } catch {
              resolvedRoles = [];
            }
          }
        }

        return buildJwtToken({ token, user, resolvedRoles });
      },
      session({ session, token }) {
        return buildSessionFromToken({ session, token });
      },
    },
  };
}

export const { handlers, auth, signIn, signOut } = NextAuth(() =>
  createServerAuthConfig(),
);
