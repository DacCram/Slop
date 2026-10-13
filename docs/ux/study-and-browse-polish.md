# SRS Study, Browse/Deck Density & Sidebar Polish

## Status & Progress Tracker

- [x] **1. SRS Study View Polish**
  - [x] Consolidate double sub-header in `src/modes/GlobalReviewMode.tsx`
  - [x] Consolidate double sub-header in `src/modes/ReviewMode.tsx`
  - [x] Restyle Show Answer into centered pill (`max-w-[380px] w-full mx-auto` on desktop) with `Space` kbd badge in both modes
  - [x] Restyle 4 grade buttons as frosted Liquid Glass cards with semantic tint, tabular monospace interval above label, and shortcut badges in both modes
  - [x] Tests and typecheck green
  - [x] Commit 1: SRS Study polish
- [x] **2. Browse / Edit Set View Density & Top Bar Crowding**
  - [x] Move 4 card action buttons (preview, suspend, duplicate, delete) to top-right header in DeckEditor
  - [x] Verify vertical height reduction and mobile responsiveness at 390px
  - [x] Top bar crowding in `src/components/TopNav.tsx` / `src/components/AppHeader.tsx`: collapse/hide breadcrumbs when 4-mode switcher is present
  - [x] Tests and typecheck green
  - [x] Commit 2: Browse deck density and TopNav compaction
- [x] **3. Sidebar Status Footer Compaction**
  - [x] Compact `Synced` and `Protected`/`Backup` status cards into sleek unified glass status bar in `src/components/Sidebar.tsx`
  - [x] Verify vertical breathing room for folders list
  - [x] Tests and typecheck green
  - [x] Commit 3: Sidebar status footer compaction
- [x] **4. Build & Deploy Live**
  - [x] Run full test suite (`npm test`), typecheck (`npm run typecheck`), and `compare.mjs`
  - [x] Run production build (`npm run build`)
  - [x] Deploy to Cloudflare Workers (`npx wrangler deploy` - Version ID `9ec7bc68-9e28-4952-b7e2-e729332a6421`)
  - [x] Verify live URL: `https://recall.recall-flashcards.workers.dev`
