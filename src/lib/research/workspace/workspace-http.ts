import type { NextRequest } from "next/server";
import { AppError, isAppError } from "@/lib/errors/app-error";
import { apiSuccess } from "@/lib/api/response";
import {
  type ApiHandlerContext,
  type NextRouteContext,
  withApiHandler,
} from "@/lib/api/with-api-handler";
import { WorkspaceService } from "./workspace.service";

export const WORKSPACE_PRIVATE_HEADERS: Readonly<Record<string, string>> = {
  "Cache-Control": "private, no-store, no-cache, must-revalidate",
  Pragma: "no-cache",
  Vary: "Cookie",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
};

const DB_UNAVAILABLE_CODES = new Set([
  "P1001",
  "P1002",
  "P1008",
  "P1017",
  "ECONNREFUSED",
  "ETIMEDOUT",
]);

function isDatabaseUnavailableError(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const name = "name" in error ? String((error as { name?: unknown }).name) : "";
  if (name === "PrismaClientInitializationError") {
    return true;
  }
  const code = "code" in error ? String((error as { code?: unknown }).code) : "";
  return DB_UNAVAILABLE_CODES.has(code);
}

/**
 * Wraps `withApiHandler` for `/api/v1/workspace/*` routes so every success
 * and error response carries private `no-store` + `noindex, nofollow` headers
 * and database connection outages fail honestly with HTTP 503.
 */
export function withWorkspaceApiHandler<
  TParams extends Record<string, string | string[]> = Record<string, string>,
>(
  handler: (
    req: NextRequest,
    context: ApiHandlerContext<TParams>,
  ) => Promise<Response>,
) {
  const baseHandler = withApiHandler<TParams>(async (req, context) => {
    try {
      return await handler(req, context);
    } catch (error) {
      if (!isAppError(error) && isDatabaseUnavailableError(error)) {
        throw new AppError(
          "SERVICE_UNAVAILABLE",
          "Workspace database service is temporarily unavailable.",
          { statusCode: 503, cause: error },
        );
      }
      throw error;
    }
  });

  return async (
    req: NextRequest,
    routeCtx: NextRouteContext<TParams>,
  ): Promise<Response> => {
    const response = await baseHandler(req, routeCtx);
    for (const [header, value] of Object.entries(WORKSPACE_PRIVATE_HEADERS)) {
      response.headers.set(header, value);
    }
    return response;
  };
}

export function createWorkspaceService(): WorkspaceService {
  return new WorkspaceService();
}

export function workspaceJsonSuccess<T>(
  data: T,
  options: {
    requestId: string;
    status?: number;
    pagination?: {
      page: number;
      perPage: number;
      totalCount: number;
    };
  },
) {
  return apiSuccess(data, {
    requestId: options.requestId,
    status: options.status ?? 200,
    ...(options.pagination
      ? {
          pagination: {
            page: options.pagination.page,
            limit: options.pagination.perPage,
            total: options.pagination.totalCount,
            totalPages: Math.max(
              1,
              Math.ceil(
                options.pagination.totalCount / options.pagination.perPage,
              ),
            ),
          },
        }
      : {}),
    headers: WORKSPACE_PRIVATE_HEADERS,
  });
}

export function extractQueryParams(
  req: NextRequest,
  allowedKeys: readonly string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const key of allowedKeys) {
    const raw = req.nextUrl.searchParams.get(key);
    if (raw !== null && raw.trim() !== "") {
      out[key] = raw;
    }
  }
  return out;
}
