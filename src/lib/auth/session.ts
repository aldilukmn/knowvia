import type { RoleName } from "@prisma/client";
import type { Session } from "next-auth";
import { auth } from "./auth";

export interface SessionUserSummary {
  id: string;
  name: string | null;
  email: string;
  image: string | null;
  roles: RoleName[];
}

/**
 * Safely reads the active Auth.js v5 session on the server without throwing
 * on public routes when unauthenticated or when optional runtime secrets are absent.
 */
export async function getOptionalSession(): Promise<Session | null> {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return null;
    }
    return session;
  } catch {
    return null;
  }
}

/**
 * Maps the verified Auth.js session onto a least-privilege header/footer summary
 * (`id`, `name`, `email`, `image`, `roles`). Never returns hashes or tokens.
 */
export async function getHeaderSessionUser(): Promise<SessionUserSummary | null> {
  const session = await getOptionalSession();
  if (!session?.user?.id) {
    return null;
  }

  return {
    id: session.user.id,
    name: session.user.name ?? null,
    email: session.user.email ?? "",
    image: session.user.image ?? null,
    roles: Array.isArray(session.user.roles) ? session.user.roles : [],
  };
}
