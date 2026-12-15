import type { LanguageCode, RoleName } from "@prisma/client";
import { getPrismaClient } from "@/infrastructure/database/prisma";
import { AppError } from "@/lib/errors/app-error";
import { hashPassword } from "./password";
import { registerSchema } from "./validation";

export interface RegisterTxClient {
  role: {
    findUnique(args: {
      where: { name: RoleName };
      select: { id: true; name: true };
    }): Promise<{ id: string; name: RoleName } | null>;
  };
  user: {
    findUnique(args: {
      where: { email: string };
      select: { id: true };
    }): Promise<{ id: string } | null>;
    create(args: {
      data: {
        name: string;
        email: string;
        passwordHash: string;
        preferredLanguage: LanguageCode;
      };
      select: {
        id: true;
        name: true;
        email: true;
        preferredLanguage: true;
        createdAt: true;
      };
    }): Promise<{
      id: string;
      name: string | null;
      email: string;
      preferredLanguage: LanguageCode;
      createdAt: Date;
    }>;
  };
  userRole: {
    create(args: {
      data: { userId: string; roleId: string };
    }): Promise<unknown>;
  };
}

export interface RegisterPrismaLike {
  $transaction<T>(fn: (tx: RegisterTxClient) => Promise<T>): Promise<T>;
}

export interface RegisteredUserResult {
  id: string;
  name: string | null;
  email: string;
  preferredLanguage: LanguageCode;
  roles: RoleName[];
  createdAt: Date;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Registers a new credential user and assigns the default `USER` role atomically.
 * Fails if the `USER` role does not exist or if the normalized email is already taken.
 */
export async function registerUser(
  rawInput: unknown,
  deps?: { prisma?: RegisterPrismaLike },
): Promise<RegisteredUserResult> {
  const input = registerSchema.parse(rawInput);
  // Hash password outside the DB transaction so CPU-bound scrypt never holds a pool connection open.
  const passwordHash = await hashPassword(input.password);

  const executeTransaction = <T>(
    fn: (tx: RegisterTxClient) => Promise<T>,
  ): Promise<T> => {
    if (deps?.prisma) {
      return deps.prisma.$transaction(fn);
    }
    return getPrismaClient().$transaction((tx) => fn(tx));
  };

  try {
    return await executeTransaction(async (tx) => {
      const defaultRole = await tx.role.findUnique({
        where: { name: "USER" },
        select: { id: true, name: true },
      });

      if (!defaultRole) {
        throw new AppError(
          "INTERNAL_ERROR",
          "Default USER role is not provisioned in database.",
          { statusCode: 500 },
        );
      }

      const existing = await tx.user.findUnique({
        where: { email: input.email },
        select: { id: true },
      });

      if (existing) {
        throw new AppError(
          "CONFLICT",
          "An account with this email already exists.",
          { statusCode: 409 },
        );
      }

      const createdUser = await tx.user.create({
        data: {
          name: input.name,
          email: input.email,
          passwordHash,
          preferredLanguage: input.preferredLanguage ?? "id",
        },
        select: {
          id: true,
          name: true,
          email: true,
          preferredLanguage: true,
          createdAt: true,
        },
      });

      await tx.userRole.create({
        data: {
          userId: createdUser.id,
          roleId: defaultRole.id,
        },
      });

      return {
        id: createdUser.id,
        name: createdUser.name,
        email: createdUser.email,
        preferredLanguage: createdUser.preferredLanguage,
        roles: [defaultRole.name],
        createdAt: createdUser.createdAt,
      };
    });
  } catch (error) {
    if (isUniqueConstraintError(error)) {
      throw new AppError(
        "CONFLICT",
        "An account with this email already exists.",
        { statusCode: 409, cause: error },
      );
    }
    throw error;
  }
}
