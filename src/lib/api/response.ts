import { NextResponse } from "next/server";
import type { AppErrorCode } from "@/lib/errors/app-error";

export interface ApiPaginationMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export interface ApiSuccessBody<T> {
  success: true;
  data: T;
  meta: {
    requestId: string;
    pagination?: ApiPaginationMeta;
  };
}

export interface ApiErrorBody {
  success: false;
  error: {
    code: AppErrorCode | string;
    message: string;
    details: unknown[];
  };
  meta: {
    requestId: string;
  };
}

export function apiSuccess<T>(
  data: T,
  options: {
    requestId: string;
    status?: number;
    pagination?: ApiPaginationMeta;
    headers?: HeadersInit;
  },
): NextResponse<ApiSuccessBody<T>> {
  const headers = new Headers(options.headers);
  headers.set("x-request-id", options.requestId);

  return NextResponse.json(
    {
      success: true,
      data,
      meta: {
        requestId: options.requestId,
        ...(options.pagination ? { pagination: options.pagination } : {}),
      },
    },
    {
      status: options.status ?? 200,
      headers,
    },
  );
}

export function apiError(options: {
  code: AppErrorCode | string;
  message: string;
  details?: unknown[];
  requestId: string;
  status?: number;
  headers?: HeadersInit;
}): NextResponse<ApiErrorBody> {
  const headers = new Headers(options.headers);
  headers.set("x-request-id", options.requestId);

  return NextResponse.json(
    {
      success: false,
      error: {
        code: options.code,
        message: options.message,
        details: options.details ?? [],
      },
      meta: {
        requestId: options.requestId,
      },
    },
    {
      status: options.status ?? 500,
      headers,
    },
  );
}
