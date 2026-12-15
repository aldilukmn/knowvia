import { randomUUID } from "node:crypto";
import type { NextRequest } from "next/server";
import type { Logger } from "pino";
import { ZodError } from "zod";
import { isAppError } from "@/lib/errors/app-error";
import { logger } from "@/lib/logger";
import { apiError } from "./response";

export interface ApiHandlerContext<
  TParams extends Record<string, string | string[]> = Record<string, string>,
> {
  requestId: string;
  log: Logger;
  params: TParams;
}

export type NextRouteContext<
  TParams extends Record<string, string | string[]> = Record<string, string>,
> = {
  params: Promise<TParams>;
};

export type ApiRouteHandler<
  TParams extends Record<string, string | string[]> = Record<string, string>,
> = (
  req: NextRequest,
  context: ApiHandlerContext<TParams>,
) => Promise<Response>;

function resolveRequestId(req: NextRequest): string {
  const incoming = req.headers.get("x-request-id")?.trim();
  if (incoming && incoming.length > 0 && incoming.length <= 128) {
    return incoming;
  }
  return randomUUID();
}

export function withApiHandler<
  TParams extends Record<string, string | string[]> = Record<string, string>,
>(handler: ApiRouteHandler<TParams>) {
  return async (
    req: NextRequest,
    routeCtx: NextRouteContext<TParams>,
  ): Promise<Response> => {
    const requestId = resolveRequestId(req);
    const log = logger.child({
      requestId,
      method: req.method,
      path: req.nextUrl?.pathname ?? "/",
    });

    try {
      const resolvedParams = await routeCtx.params;

      const response = await handler(req, {
        requestId,
        log,
        params: resolvedParams,
      });

      if (!response.headers.has("x-request-id")) {
        response.headers.set("x-request-id", requestId);
      }

      return response;
    } catch (error) {
      if (error instanceof ZodError) {
        const details = error.issues.map((issue) => ({
          path: issue.path.join("."),
          message: issue.message,
        }));
        log.warn({ details }, "API request validation failed");
        return apiError({
          code: "VALIDATION_ERROR",
          message: "Invalid request payload or query parameters.",
          details,
          requestId,
          status: 400,
        });
      }

      if (isAppError(error)) {
        if (error.statusCode >= 500) {
          log.error(
            { code: error.code, statusCode: error.statusCode },
            error.message,
          );
        } else {
          log.warn(
            { code: error.code, statusCode: error.statusCode },
            error.message,
          );
        }

        return apiError({
          code: error.code,
          message: error.message,
          details: error.details,
          requestId,
          status: error.statusCode,
        });
      }

      const errorCode =
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        typeof (error as { code?: unknown }).code === "string"
          ? (error as { code: string }).code
          : undefined;

      log.error(
        {
          errorName: error instanceof Error ? error.name : "UnknownError",
          errorMessage: error instanceof Error ? error.message : String(error),
          ...(errorCode ? { errorCode } : {}),
        },
        "Unhandled API error",
      );

      return apiError({
        code: "INTERNAL_ERROR",
        message: "An unexpected internal error occurred.",
        details: [],
        requestId,
        status: 500,
      });
    }
  };
}
