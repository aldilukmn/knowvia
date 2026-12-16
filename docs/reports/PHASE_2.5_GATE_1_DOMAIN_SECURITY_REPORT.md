# Knowvia Phase 2.5 — Gate 1 Domain & Security Report

**Date:** 2026-12-16  
**Branch:** `phase/2.5-personal-research-workspace`  
**Specification Reference:** `docs/architecture/PHASE_2.5_TECHNICAL_PLANNING_SPECIFICATION_v1.1.md` (§5–§10, §13, §15)

---

## 1. Deliverables Implemented

1. **Same-Origin Mutation Guard (`src/lib/api/same-origin.ts`)**
   - Added `assertSameOriginMutationRequest(req, options)` supporting `POST`, `PATCH`, and `DELETE` fail-closed against configured `NEXT_PUBLIC_APP_URL`.
   - Kept `assertSameOriginPostRequest` as a backward-compatible wrapper preserving all existing Phase 2.3/2.4D behavior.
   - Ignores untrusted `Host` / `X-Forwarded-Host` headers and rejects missing `Origin`/`Referer`, `Origin: null`, cross-origin requests, and disallowed HTTP methods with `403 FORBIDDEN`.

2. **Streaming Bounded JSON Body Parser (`src/lib/api/request-body.ts`)**
   - `GENERAL_WORKSPACE_MAX_BODY_BYTES = 65_536` (64 KiB) for bookmarks, collections, collection items, and reading history.
   - `NOTES_WORKSPACE_MAX_BODY_BYTES = 262_144` (256 KiB) for `POST /api/v1/workspace/notes` and `PATCH /api/v1/workspace/notes/[id]` so valid 20,000-character multi-byte UTF-8 notes never fail JSON serialization overhead.
   - Performs `Content-Length` pre-check and incremental `ReadableStream` byte counting prior to `JSON.parse()`, rejecting oversized payloads with `413 PAYLOAD_TOO_LARGE` and malformed JSON or headers with `400 VALIDATION_ERROR`.

3. **Reading History Fail-Open Rate Limit (`src/lib/api/rate-limit.ts`)**
   - Added `enforceReadingHistoryRateLimit` (`failMode: "open"`, 120 req/min keyed by `userId` + client IP) so Redis degradation never blocks reading UX.

4. **Owner-Scoped Audit Redaction & Granular Workspace Actions (`src/lib/research/files/audit-log.service.ts`)**
   - Added strictly the 4 approved workspace audit actions:
     - `WORKSPACE_COLLECTION_CREATED`
     - `WORKSPACE_COLLECTION_DELETED`
     - `WORKSPACE_COLLECTION_VISIBILITY_REJECTED`
     - `WORKSPACE_READING_HISTORY_CLEARED`
   - Added redaction for `content`, `noteContent`, `description`, `originalFilename`, and `filename`.

5. **Workspace Domain Layer (`src/lib/research/workspace/`)**
   - `workspace.types.ts`: Zod validation (`perPage <= 50`, zero product quotas, strict single-target XOR for bookmarks/notes/history, `name <= 150`, `description <= 2,000`, `content <= 20,000` NFC normalized, mandatory `expectedUpdatedAt` ISO-8601 on note updates) and DTO contracts.
   - `workspace.repository.ts`: Owner-scoped Prisma repository reusing `upsertBookmark` and `upsertReadingHistory`, enforcing `visibility: "PRIVATE"` queries, atomic `updateMany` optimistic concurrency checks on `Note`, `PAPER`-only `CollectionItem` membership, and strict `USER_UPLOAD` + `scanStatus IN ("PENDING", "CLEAN")` scoping for My Uploaded PDFs without exposing `storageKey` or signed URLs.
   - `workspace.service.ts` & `index.ts`: Orchestrates input validation, opaque `404` non-owner isolation, `400` rejection + audit on `visibility: "PUBLIC"`, `409 CONFLICT` on stale `expectedUpdatedAt`, and PII-free Pino logging.

---

## 2. Verification Results

| Check | Scope | Result |
|---|---|---|
| `pnpm typecheck` | Repository-wide TypeScript strict check | **PASS** (0 errors) |
| `pnpm lint` | Repository-wide ESLint check | **PASS** (0 errors, 0 warnings) |
| `pnpm test` | Full unit suite (46 files, 235 tests incl. `tests/unit/workspace-domain.test.ts` 9/9) | **PASS** (46/46 files, 235/235 tests) |
| `pnpm exec vitest run --config vitest.integration.config.ts tests/integration/workspace-domain.pg.test.ts` | Live PostgreSQL 16 concurrent/owner/SQL-XOR/AuditLog tests | **PASS** (4/4 tests) |

**Gate 1 Status:** **PASS** — Ready to proceed to WS-2 / Gate 2 (Authenticated Workspace REST APIs & Privacy Headers).
