# Knowvia Phase 2.5 — Gate 3 Contextual Reader Actions & Notes Panels Report

**Date:** 2026-12-16  
**Branch:** `phase/2.5-personal-research-workspace`  
**Specification Reference:** `docs/architecture/PHASE_2.5_TECHNICAL_PLANNING_SPECIFICATION_v1.1.md` (§5, §10, §15–§17)

---

## 1. Deliverables Implemented

1. **Contextual Actions (`src/components/workspace/workspace-item-actions.tsx`)**
   - Bilingual ID/EN action toolbar for `PAPER` and `DEEP_DIVE` targets.
   - Guests see a calm Sign-In CTA linking to `/login?callbackUrl=...` with zero `/api/v1/workspace/*` fetches.
   - Signed-in users get:
     - Mount-deduplicated, non-blocking `POST /api/v1/workspace/reading-history` recording.
     - Bookmark toggle (`POST`/`DELETE /api/v1/workspace/bookmarks`).
     - Collection picker dialog restricted **strictly to canonical `PAPER` targets** (never rendered on `DEEP_DIVE` views) with `PRIVATE` membership checkboxes and inline `PRIVATE` collection quick-create.
     - Smooth-scroll jump action to the private Notes section.

2. **Private Target-Level Notes Panel (`src/components/workspace/workspace-notes-panel.tsx`)**
   - Bilingual Markdown notes panel anchored at `#workspace-notes-panel` using `SafeMarkdown` (zero raw HTML / XSS protection).
   - Supports create (`20,000` char counter), edit with `expectedUpdatedAt` optimistic concurrency, conflict detection banner (`409 CONFLICT`) with non-destructive "Reload Latest Version", and delete.

3. **Reader & Bilingual Dictionary Integration**
   - Integrated `WorkspaceItemActions` and `WorkspaceNotesPanel` into `src/components/papers/paper-detail-view.tsx`, `src/components/deep-dive/deep-dive-reader.tsx`, and `src/app/[locale]/deep-dive/[slug]/page.tsx` without altering `PaperDocumentWorkspace`, `PdfReaderPanel`, or `EvidencePopover`.
   - Added complete mirrored `workspace.*` translations in `messages/id.json` and `messages/en.json`.

---

## 2. Verification Results

| Check | Scope | Result |
|---|---|---|
| `pnpm typecheck` | Repository-wide TypeScript check | **PASS** (0 errors) |
| `pnpm lint` | Repository-wide ESLint check | **PASS** (0 errors, 0 warnings) |
| `tests/unit/workspace-reader-ui.test.tsx` | Guest isolation, history dedup, Paper-only collection picker, SafeMarkdown, `409` reload | **PASS** (4/4 tests) |
| `paper-document-workspace.test.tsx`, `block-renderer.test.tsx`, `evidence-popover.test.tsx` | Existing Paper workspace & Deep Dive reader regression tests | **PASS** (11/11 tests) |

**Gate 3 Status:** **PASS** — Ready to proceed to WS-4 / Gate 4 (Workspace Pages & Navigation).
