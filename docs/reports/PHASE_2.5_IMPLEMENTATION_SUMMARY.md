# Knowvia Phase 2.5 — Implementation Summary

**Project:** Knowvia — *A pathway to knowledge.*  
**Phase:** 2.5 — Personal Research Workspace & Research Workflow  
**Branch:** `phase/2.5-personal-research-workspace`  
**Implementation Period:** 2026-12-16  
**Authoritative Spec:** `docs/architecture/PHASE_2.5_TECHNICAL_PLANNING_SPECIFICATION_v1.1.md`

---

## 1. Architecture & Module Overview

Phase 2.5 activates Knowvia's dormant PostgreSQL workspace tables (`Bookmark`, `Collection`, `CollectionItem`, `Note`, `ReadingHistory`, and owner-scoped `PaperFile` uploads) within the existing Modular Monolith—requiring **zero schema migrations**, **zero new queues**, and **zero additional npm dependencies**.

### Backend & Security Foundation
- **Same-Origin Mutation Verification (`src/lib/api/same-origin.ts`):** Generalized `assertSameOriginMutationRequest` for `POST`, `PATCH`, and `DELETE` against configured `NEXT_PUBLIC_APP_URL`, keeping `assertSameOriginPostRequest` backward compatible.
- **Endpoint-Specific Streaming Body Limits (`src/lib/api/request-body.ts`):** `readBoundedJsonBody` enforces `64 KiB` (`65,536` bytes) on general workspace routes and `256 KiB` (`262,144` bytes) on Notes `POST`/`PATCH` routes using `Content-Length` pre-checks and streaming byte counting.
- **Resilient Rate Limiting (`src/lib/api/rate-limit.ts`):** Added `failMode: "open"` `enforceReadingHistoryRateLimit` for background reading tracking alongside fail-closed (`503`) `enforceAuthenticatedMutationRateLimit` for explicit user mutations.
- **Privacy-Preserving Auditing (`src/lib/research/files/audit-log.service.ts`):** Added 4 workspace audit events (`WORKSPACE_COLLECTION_CREATED`, `WORKSPACE_COLLECTION_DELETED`, `WORKSPACE_COLLECTION_VISIBILITY_REJECTED`, `WORKSPACE_READING_HISTORY_CLEARED`) and key redaction (`content`, `noteContent`, `description`, `originalFilename`, `filename`).
- **Workspace Domain & HTTP Layer (`src/lib/research/workspace/`):**
  - `workspace.types.ts` — Zod validation schemas (`perPage <= 50`, target XOR, `20,000` char NFC notes, `expectedUpdatedAt`) and DTOs.
  - `workspace.repository.ts` — Owner-scoped Prisma persistence reusing `upsertBookmark` & `upsertReadingHistory`, `PRIVATE`-only collection enforcement, atomic Note `updateMany` optimistic concurrency, and active `USER_UPLOAD` file inventory queries.
  - `workspace.service.ts` — Validation, opaque `404` non-owner error normalization, `409 CONFLICT` reporting, and PII-free Pino logging.
  - `workspace-http.ts` — `withWorkspaceApiHandler` enforcing `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Vary: Cookie`, `X-Robots-Tag: noindex, nofollow`, and `503` mapping for DB outages.

### REST API Endpoints (`src/app/api/v1/workspace/`)
- `GET /summary`
- `GET /target-state`
- `GET / POST / DELETE /bookmarks` & `DELETE /bookmarks/[id]`
- `GET / POST /collections`, `GET / PATCH / DELETE /collections/[id]`, `POST /collections/[id]/items`, `DELETE /collections/[id]/items/[paperId]`
- `GET / POST /notes`, `PATCH / DELETE /notes/[id]`
- `GET / POST / DELETE /reading-history`, `DELETE /reading-history/[id]`
- `GET /files`

### Frontend & Discovery Integration
- **Contextual Reader Components:** `WorkspaceItemActions` (mount-deduplicated non-blocking reading history, bookmark toggle, strictly `PAPER`-only `PRIVATE` collection dialog) and `WorkspaceNotesPanel` (`SafeMarkdown`, `409 CONFLICT` reload banner) integrated into `PaperDetailView`, `DeepDiveReader`, and `/[locale]/deep-dive/[slug]/page.tsx`.
- **Auth-Gated SSR Workspace Routes:** `/[locale]/my-research` (Hub + Overview/History/Notes/Uploaded PDFs tabs), `/[locale]/collections`, `/[locale]/collections/[id]`, and `/[locale]/bookmarks` with `buildNoIndexPageMetadata()`, `robots.ts` disallow rules, and `next.config.ts` `X-Robots-Tag` headers.
- **Activated Navigation & Bilingual Parity:** Activated `/my-research`, `/collections`, and `/bookmarks` links in `SiteHeader` and `SiteFooter` while keeping 3 desktop primary links and preserving `Research Lab` / `Admin Studio` `Coming soon` badges. Added mirrored `workspace.*` translations in `messages/id.json` and `messages/en.json`.
