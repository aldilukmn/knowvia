# Knowvia Phase 2.5 — Gate 2 API Implementation & Privacy Headers Report

**Date:** 2026-12-16  
**Branch:** `phase/2.5-personal-research-workspace`  
**Specification Reference:** `docs/architecture/PHASE_2.5_TECHNICAL_PLANNING_SPECIFICATION_v1.1.md` (§8, §11, §12, §14, §15)

---

## 1. Deliverables Implemented

1. **Workspace HTTP Wrapper (`src/lib/research/workspace/workspace-http.ts`)**
   - Attaches private no-store/privacy headers on all `/api/v1/workspace/*` responses (both `2xx` and error envelopes):
     - `Cache-Control: private, no-store, no-cache, must-revalidate`
     - `Pragma: no-cache`
     - `Vary: Cookie`
     - `X-Robots-Tag: noindex, nofollow`
     - `X-Content-Type-Options: nosniff`
   - Maps database connection unavailability (`PrismaClientInitializationError`, `P1001`, `P1002`, `P1008`, `P1017`) cleanly to `503 SERVICE_UNAVAILABLE`.

2. **Authenticated REST Endpoints (`src/app/api/v1/workspace/`)**
   - `GET /summary`
   - `GET /target-state`
   - `GET / POST / DELETE /bookmarks` & `DELETE /bookmarks/[id]`
   - `GET / POST /collections`, `GET / PATCH / DELETE /collections/[id]`, `POST /collections/[id]/items`, `DELETE /collections/[id]/items/[paperId]`
   - `GET / POST /notes` (`256 KiB` body ceiling), `PATCH / DELETE /notes/[id]` (`256 KiB` body ceiling + `expectedUpdatedAt` `409 CONFLICT`)
   - `GET / POST / DELETE /reading-history` (`failMode: "open"` Redis rate limit on `POST`, honest `503` on DB failure), `DELETE /reading-history/[id]`
   - `GET /files` (strictly `USER_UPLOAD`, `scanStatus IN ("PENDING", "CLEAN")`, omits `storageKey` and signed URLs)

3. **Crawler & Header Hardening**
   - Updated `src/app/robots.ts` to disallow `/id/my-research` and `/en/my-research` alongside `/collections`, `/bookmarks`, and `/admin/`.
   - Updated `next.config.ts` to emit `X-Robots-Tag: noindex, nofollow` for `/[locale]/my-research`, `/[locale]/collections`, `/[locale]/collections/*`, and `/[locale]/bookmarks`.

---

## 2. Verification Results

| Check | Scope | Result |
|---|---|---|
| `pnpm typecheck` | Repository-wide TypeScript check | **PASS** (0 errors) |
| `pnpm lint` | Repository-wide ESLint check | **PASS** (0 errors, 0 warnings) |
| `tests/unit/workspace-routes.test.ts` | Auth 401, Same-Origin 403, 64 KiB vs 256 KiB 413, 404/409, 503 vs fail-open, privacy headers, file field redaction, robots disallow | **PASS** (4/4 tests) |
| `tests/unit/seo-core.test.ts` + `tests/unit/sitemap-completeness.test.ts` | SEO & sitemap regression check | **PASS** (8/8 tests) |

**Gate 2 Status:** **PASS** — Ready to proceed to WS-3 / Gate 3 (Contextual Reader Actions & Notes Panels).
