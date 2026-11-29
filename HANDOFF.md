# SlopNotes Pass A/B Handoff (`phase2/core-app`)

**Scope completed:** Pass A (frontier architecture & root-cause pass) and Pass B
(feature/port parity) on branch `phase2/core-app` in `slopnotes_app/`.
**Important:** Pass A/B are verified locally and in a real PC browser, and the
SideStore IPA workflow publishes a new build. **This is NOT a final pass until
Ishaan completes the real iPad gate.** See
[Final Device & PC Gate](#final-device--pc-gate) and
[Pass B delivery status](#8-pass-b-delivery-status) below.

---

## 1. Build 13 Blank Editor Root Causes & Fixes

Opening a page or notebook in Build 13 could go blank or hang indefinitely due to four compounding defects:

1. **`CanvasRulerOverlay` ParentDataWidget crash (`slopnotes_app/lib/widgets/canvas_ruler.dart`)**
   - **Root cause:** `CanvasRulerOverlay.build()` returned a `Positioned(...)` widget directly inside a `StatelessWidget` instead of having the parent `Stack` wrap it in `Positioned`. Whenever the ruler overlay was toggled or mounted, Flutter threw `Incorrect use of ParentDataWidget`.
   - **Fix:** `CanvasRulerOverlay` now returns a `SizedBox.expand` / `IgnorePointer` / `CustomPaint` tree, and `EditorScreen` wraps it in `Positioned.fill(...)`.

2. **Unbounded world box & unvalidated viewport in `ContinuousCanvas` (`slopnotes_app/lib/widgets/continuous_canvas.dart`, `slopnotes_app/lib/models/viewport_transform.dart`)**
   - **Root cause:** The outer `Stack` passed viewport-clamped loose constraints to `Transform -> SizedBox(width: _worldWidth, height: _worldHeight)` without `OverflowBox`. Persisted `lastViewport` coordinates were restored verbatim without checking for `NaN`/`Infinity`, out-of-range zoom, or offscreen translation. Two-finger pinch divided `dist / math.max(20.0, dist)`, and `_zoomAroundFocal` did not clamp offsets.
   - **Fix:**
     - Wrapped the world canvas in `OverflowBox(alignment: Alignment.topLeft, minWidth: 0, maxWidth: double.infinity, minHeight: 0, maxHeight: double.infinity)`.
     - Added `PersistedViewport.isValid` and `sanitizeViewportTransform(...)` so any null, `NaN`/`Infinity`, out-of-range scale, or offscreen viewport automatically resets to a clean fit-width transform.
     - Updated `_ensureSanitizedViewport` to post-frame-update `controller.scaleNotifier` so `ValueListenableBuilder` never mutates during `LayoutBuilder`.
     - Fixed two-finger pinch scale ratio and offset clamping, and added PC mouse drag-pan + `Ctrl+Wheel` zoom.

3. **`EditorScreen` synchronous `initState` mutation, missing timeout/error recovery, and hidden paper (`slopnotes_app/lib/screens/editor_screen.dart`)**
   - **Root cause:** `initState()` triggered `setState()` synchronously during load, `loadPagePayload()` had no timeout or error boundary (hanging on a spinner if corrupted/slow), and the paper surface was hidden behind a bare `CircularProgressIndicator` while loading. `onViewportChanged` also called full-screen `setState(() {})`.
   - **Fix:**
     - Paper surface & editor chrome (top pill, `Fit` zoom control, back button) render immediately on open (within 1s, never blank).
     - Added `_loadGeneration` cancellation guard + 6-second timeout + explicit error state showing `Retry` and `Return Home` buttons.
     - Switched zoom pill updates to `ValueListenableBuilder<double>` on `ContinuousCanvasController.scaleNotifier`.

4. **`main.dart` root swap & empty/deleted `lastPageId` (`slopnotes_app/lib/main.dart`)**
   - **Root cause:** Swapping `MaterialApp(home: ...)` directly on navigation could lose state, and `_openNotebook()` failed to open anything if `lastPageId` had been deleted or a notebook had zero active pages.
   - **Fix:** Replaced direct `home:` swapping with `_SlopNotesRouter`, and added fallback in `_openNotebook()` to pick the first active page (or auto-create a fresh page if none remain).

---

## 2. Files Changed & Added

### Modified
- `slopnotes_app/analysis_options.yaml`
- `slopnotes_app/pubspec.yaml`, `slopnotes_app/pubspec.lock` (added `web: ^1.1.0`)
- `slopnotes_app/lib/main.dart`
- `slopnotes_app/lib/models/settings.dart` (`syncApiUrl`, `syncUserEmail`)
- `slopnotes_app/lib/models/viewport_transform.dart` (`sanitizeViewportTransform`)
- `slopnotes_app/lib/models/workspace.dart` (`PersistedViewport.worldX/isValid`, `PagePrintout.blobId/canonicalPdfBlobId/storageKey/pageRange/webMeta`, `updatedAtHlc`, `webExtra`, `order`)
- `slopnotes_app/lib/theme/slop_theme.dart` (Liquid Glass tokens, `Plus Jakarta Sans` / `Newsreader`, Fuchsia/Velvet Obsidian/Ruby default)
- `slopnotes_app/lib/docs/document_importer.dart` & `slopnotes_app/lib/docs/office_renderer.dart` (migrated off `dart:io`)
- `slopnotes_app/lib/services/pdf_exporter.dart`, `preview_store.dart`, `settings_store.dart`, `todo_store.dart`, `workspace_store.dart` (migrated onto `PlatformStorage`)
- `slopnotes_app/lib/screens/dashboard_screen.dart`, `editor_screen.dart`, `library_screen.dart`
- `slopnotes_app/lib/widgets/canvas_ruler.dart`, `continuous_canvas.dart`, `settings_studio_dialog.dart`
- `slopnotes_app/test/office_parsers_test.dart`, `theme_and_settings_test.dart`, `ui_parity_widget_test.dart`, `workspace_store_test.dart`

### Added
- `slopnotes_app/lib/services/platform_storage.dart`
- `slopnotes_app/lib/services/platform_storage_io.dart`
- `slopnotes_app/lib/services/platform_storage_web.dart`
- `slopnotes_app/lib/services/platform_storage_memory.dart`
- `slopnotes_app/lib/services/file_reader.dart`, `file_reader_io.dart`, `file_reader_web.dart`
- `slopnotes_app/lib/sync/hlc.dart` (`HlcTimestamp`, `HlcClock`)
- `slopnotes_app/lib/sync/web_schema_mapper.dart`
- `slopnotes_app/lib/sync/migration_service.dart` (`MigrationCounts`, `MigrationReport`, `MigrationService`)
- `slopnotes_app/lib/sync/sync_engine.dart` (`SyncEngine`)
- `slopnotes_app/lib/widgets/liquid_glass.dart` (`SlopDeskBackground`, `SlopGlassSurface`, `SlopGlassCard`, `SlopGlassPill`, `SlopOrbButton`, `SlopGlassModal`, `SlopGlassTextField`)
- `slopnotes_app/lib/widgets/new_notebook_modal.dart` (`showNewNotebookModal`)
- `slopnotes_app/web/index.html`, `slopnotes_app/web/manifest.json`
- `slopnotes_app/test/editor_navigation_test.dart`
- `slopnotes_app/test/sync_and_migration_test.dart`

---

## 3. Architecture Decisions

- **Cross-Platform Persistence (`PlatformStorage`) & Safe Web Coexistence:**
  - All `dart:io` file access was replaced with `PlatformStorage` (`PlatformStorageIo` on iOS/desktop, `WebPlatformStorage` on Web, `MemoryPlatformStorage` in tests).
  - `WebPlatformStorage` uses `package:web/web.dart` (zero `dart:js_interop` imports) with a dedicated `slopnotes_flutter_v1:` `localStorage` namespace + in-memory binary cache and `<a download>` export. **Legacy website IndexedDB data, `src/notes/`, `notes-web/`, `public-notes/`, and `worker-notes/` are untouched.**
- **Local-First Sync & Migration Pipeline:**
  - `MigrationService.importWebBackupJson` imports `SlopnotesBackupSnapshot` / legacy worker JSON into `WorkspaceStore`, `PreviewStore`, `TodoStore`, and `SettingsStore`, preserving notebooks, sections, pages, printouts (`blobId`, `canonicalPdfBlobId`, `pageRange`, `webMeta`), vector ink in page coordinates, text boxes, vector/accounting shapes, outlines, settings, previews, last-viewed position, and to-dos.
  - Dirty local pages trigger `WorkspaceStore.createConflictCopy(...)` instead of silent overwrite.
  - `SyncEngine` uses `HlcClock` (`<millis_hex_12>:<counter_hex_4>:<nodeId>`), dirty-checks per entity, debounces writes (`3.5s` debounce / `15s` max wait), avoids polling/full reloads, flushes blobs via `/api/blobs/:id`, and syncs deltas via `POST /api/sync`. Local ink saves atomically on every stroke.
- **Liquid Glass System & Reference Parity:**
  - `SlopTokens` + `liquid_glass.dart` provide blur (`BackdropFilter`), translucency, top highlight, inner border, shadow, background glow, and circular `SlopOrbButton` controls.
  - Default theme: **Fuchsia** surface (`Velvet Obsidian` `#1B0A18`), **Ruby** accent (`#F43F5E`), **Plus Jakarta Sans** typography, dark-mode readable contrast (`>= 4.5:1`, no white-on-white text).
  - `NewNotebookModal` matches the old site: preview card with `NO` badge, `Untitled Notebook`, `1 sec · 1 page`, `TITLE`, `CODE (OPTIONAL)`, `FOLDER (OPTIONAL)`, `COVER JEWEL` swatches, `Cancel`, `Create Notebook`.

---

## 4. Exact Remaining Tasks for Weaker Model (Pass B — Mechanical Only)

Do **not** redesign `PlatformStorage`, `SyncEngine`, `MigrationService`, or `ContinuousCanvas` viewport logic. Complete these mechanical polish tasks:

1. **Apply Liquid Glass components screen-by-screen:**
   - Audit `DashboardScreen`, `LibraryScreen`, `EditorScreen` (sidebar, contents drawer, bottom dock, popovers), and `SettingsStudioDialog` to replace any remaining flat/opaque `Container` cards or buttons with `SlopGlassCard`, `SlopGlassPill`, `SlopOrbButton`, and `SlopGlassModal`.
   - Verify no light-on-light / white-on-white text in all 11 surface modes × 6 shades (especially light shades like `Classic Parchment`, `Plain Latte`, `Mint Frost`).
2. **Copy & spacing parity against old site (`src/notes/`):**
   - Match card padding, badge sizes, typography weights, and spacing on Dashboard, Library, and Editor chrome against the old web app.
3. **Migration & Sync UI polish:**
   - Add a clean `MigrationReport` summary dialog/card in `SettingsStudioDialog` displaying `sourceCounts` vs `importedCounts`, `conflictsCreated`, and `missingBlobIds` with a one-tap blob re-fetch button.
   - Surface `SyncStatus` (pending count, last synced time, reconnect banner) cleanly in the top pill / settings header.
4. **Extra tests & docs:**
   - Add widget tests for `LibraryScreen`, `SettingsStudioDialog` sync/migration controls, and `SlopGlassCard`/`SlopOrbButton` rendering across light + dark surface shades.
   - Add a brief PC keyboard-shortcut reference section to `slopnotes_app/README.md` (`Ctrl+Wheel` zoom, `Space`/middle-drag pan, `Ctrl+Z`/`Ctrl+Y` undo/redo, `1–6` tool selection).

---

## 5. Verification Commands

Run inside `slopnotes_app/`:

```bash
flutter analyze
flutter test --concurrency=1 --timeout 20s -r expanded
flutter build web --release
```

Pass A observed results:
- `flutter analyze`: `No issues found!`
- `flutter test --concurrency=1 --timeout 20s -r expanded`: `69` tests passed, `0` failed.
- `flutter build web --release`: `Built build\web` (exit code `0`).

---

## 6. Migration Counts to Verify

When running a real backup migration (AC113, AC116, Law, etc.), verify `MigrationReport.verified == true` and compare `sourceCounts` vs `importedCounts` for all 12 counters:

- `notebooks`
- `sections`
- `pages`
- `printouts`
- `strokes`
- `textBoxes`
- `vectorShapes`
- `accountingShapes`
- `outlines`
- `todos`
- `previews`
- `referencedBlobs` (check `missingBlobIds` is empty after sync/blob fetch)
- Plus `conflictsCreated` (verify no local edits were overwritten)

---

## 7. Known Risks & Final Device Gate

### Known Risks
- **Web binary persistence:** PC web now stores blobs in the dedicated IndexedDB database `slopnotes-flutter-blobs-v1` (with `localStorage` only as a small-blob fallback); server blobs still require `/api/blobs/:id` or re-upload when the local store is cleared.
- **`pdfx` on Web:** Uses `pdfjs-dist@4.6.82` configured in `slopnotes_app/web/index.html`; verify live browser PDF rendering when testing the built `build/web` bundle.
- **iOS CI:** `Flutter iPad IPA` builds on `macos-latest` via GitHub Actions; real-device rendering/Apple Pencil behavior is unverified locally on Windows.

### Final Device & PC Gate (Required Before Calling Complete)
- Real **iPad** (via SideStore `com.slopnotes.spike`) + **PC** (via Flutter Web build):
  1. Open **AC113**, **AC116**, and **Law** from migrated notes (no blank editor).
  2. Write continuously for **30 minutes** with zero blank editor occurrences and zero lost edits.
  3. Verify **two-way sync** between iPad and PC.
  4. Reopen notebooks/pages at their **last viewed position**.
  5. Capture and compare **screenshots** against the old website for visual/Liquid Glass parity.

---

## 8. Pass B delivery status

### Commits on `phase2/core-app`

- `5bd7d6d9d8a84d0bfb42002720dff19566e06dc4` — Pass B native/web parity delivery.
- `90246a13126b1036648cdaa7bded8bfd6a36ab27` — navigator-scoped dialogs and conversion-fallback retry queue fixes (post-review).
- `b0256db`, `3926328` — CI workflow for reproducible release Flutter web bundles.
- `581b16d`, `d0b3144` — CI-generated SideStore source updates for builds 15 and 16 (`[skip ci]`).

### Verified locally / in CI

- `flutter analyze --no-pub`: `No issues found!`
- Full Flutter suite with `flutter test --concurrency=1 --timeout 30s`: **99/99 passed**.
- `npm run test:notes`: **115/115 passed** across 23 files.
- `npm run build:notes`: TypeScript checks, Vite build, and PWA generation passed (non-fatal chunk-size warnings only).
- `npx vitest run src/notes/worker.test.ts`: **8/8 passed**; `/api/convert` rejects unauthenticated requests with `401` and returns `client-fallback` only for an authenticated request when no converter is configured.
- `flutter build web --release`: passed locally and in CI (`Flutter Web Build` run 1). The source `web/sw.js` now declares `slopnotes-shell-v2`; the CI-built bundle downloaded from that run was deployed, and the live `/sw.js` reports `slopnotes-shell-v2`.
- Local canonical-renderer page-count probe (`convertOfficeToCanonicalPdf` + `pdf-lib`): one PPTX (`public-notes/samples/lw1lbs-week1.pptx`) produced **36 pages**; generated DOCX and XLSX fixtures each produced **2 pages**. This is a client-renderer measurement used for fallback testing, not proof of server-side LibreOffice conversion.

### Verified in a real PC browser

Real Google Chrome against the built Flutter web bundle:

- Dashboard, Library, command palette (`Ctrl+K`), and `Ctrl+N` quick note all rendered and responded.
- Editor opened with the full tool dock: Hand, Lasso, Pen, Highlighter, Eraser, Shapes, Text, Accounting Templates, Ruler, Zoom Window, and To-dos.
- `last_route.json` restored the editor route after reload.
- `sw.js` registered and controlled the page; offline reload restored the editor route with `navigator.onLine === false`.
- `slopnotes-flutter-blobs-v1` IndexedDB store existed; importing a test PDF through the real UI wrote one blob that survived reload.
- No runtime console errors beyond the harmless missing `favicon.ico`.
- Live deployment was verified with real fetches and a real Chrome load of `https://slopnotes-app.recall-flashcards.workers.dev` (details under `Deployed` below). The interactive shortcut/editor flows above were exercised against this same bundle on localhost; they were not re-run interactively on the live origin because Flutter semantics did not enable in the headless CDP session there.

### Deployed

- Flutter PC web app: `https://slopnotes-app.recall-flashcards.workers.dev` (Cloudflare Workers static assets via `wrangler.slopnotes-web.toml`), separate from the legacy site `https://slopnotes.pages.dev`.
  - Deployed Worker version: `43cd8478-a43a-4b0e-be3d-fa8a105c0c45` (bundle from `Flutter Web Build` run 1, `https://github.com/DacCram/Slop/actions/runs/46211567472`).
  - Live checks: `/`, `flutter_bootstrap.js`, `main.dart.js`, and `/sw.js` all return `200`; `/sw.js` serves `slopnotes-shell-v2`. Real Chrome loaded the live origin, painted a `1440x900` Flutter canvas, registered `sw.js`, created `slopnotes-flutter-blobs-v1` in IndexedDB, and reported no console/log errors.
  - The earlier live deployment used a manually patched `slopnotes-shell-v2` bundle; the current deployment uses the genuine CI-built bundle from run 1.
- Notes worker/website: `npm run deploy:notes` completed. Live `POST https://slopnotes.recall-flashcards.workers.dev/api/convert` returns `401` unauthenticated, and `/api/auth/pair/start` returned a live short-lived code and `verificationUrl`.
- SideStore iPad build: `Flutter iPad IPA` run 16 (`https://github.com/DacCram/Slop/actions/runs/46211490964`, commit `90246a1`) succeeded (analyze, tests, unsigned IPA, release, source publish). Release: `slopnotes-build-16` — `https://github.com/DacCram/Slop/releases/tag/slopnotes-build-16` (asset `SlopNotes-unsigned-16.ipa`). CI-generated `sidestore/source.json` now advertises version `0.1.16`, build `16` at `https://raw.githubusercontent.com/DacCram/Slop/phase2/core-app/sidestore/source.json`; no manual source edit was made.
- **Server-side Office → PDF conversion is not deployed.** `npx wrangler secret list -c wrangler.notes.toml` returned `[]`, so there is no `CONVERTER_URL`. Authenticated `/api/convert` returns `client-fallback`; Office imports remain explicitly labelled **Fallback preview only** and are queued for retry. No claim is made that PPTX/DOCX/XLSX use canonical server PDFs.

### Local-only / not deployed

- The LibreOffice HTTP converter setup documented in `worker-notes/README.md` is not configured in Cloudflare. Configuring `CONVERTER_URL` remains a separate deployment step.
- The signed-in website approval modal and pairing endpoints are deployed with the worker, but no signed-in real-device pairing session was exercised here.
- The local Chrome profile used for verification is test data only; it is not the production PC user profile.

### Known limitations carried into the real-device gate

- Pairing endpoints are beta: the 6-character pair code is short-lived, but request throttling is not implemented. Use the longer device-code flow for daily setup where possible.
- Section lock is a UI guard only. Its unsalted SHA-256 hash is synced with page metadata and is not content encryption.
- Downloaded printout blobs are checked for non-empty HTTP 200 responses but are not PDF-magic validated before storage; a bad worker/proxy response must be caught by the real migration check.
- Migration verification compares global store totals with `>=` semantics. AC113/AC116/Law counts and blobs must be checked manually on the iPad rather than trusting a green report alone.

### Unverified — real iPad gate (Ishaan)

The final pass is **not complete**. On the real iPad using the SideStore build:

1. Install the new update from SideStore and confirm the app launches.
2. After migration, open **AC113**, **AC116**, and **Law**; confirm no blank editor and correct page ranges/outline navigation.
3. Write continuously with Apple Pencil for **30 minutes**; confirm no blank editor and zero lost edits.
4. Pinch and pan the canvas; confirm ink stays aligned with its PDF page at every zoom level.
5. Rest a palm on the screen while writing; confirm palm rejection does not create strokes.
6. Close and reopen the app/notebook; confirm last page and viewport restore.
7. Sync iPad → PC and PC → iPad; confirm notebooks, ink, todos, and conversions round-trip without conflicts.

Do not mark Pass B complete until these real-iPad checks pass.
