# iPhone 12 Mobile Safari Overhaul, Folder & Sync Corruption Fix, Persistent Cross-Device Sync, and Touch Gestures

## Status
- [x] Problem 1: Folder and Demo Deck Corruption Fix (`AC116`, `AC113`, `Law and Business` with 2 sets each; repair logic; prevent resurrection)
- [x] Problem 2: Persistent Google Session & Gesture-Piggybacked Silent Token Renewal (no logout on 1h expiry; silent renewal; background sync triggers)
- [x] Problem 3: Mobile Safari Scaling, Clipping & Layout Fixes (AppHeader, folder pill selector, compact library deck card, mobile sidebar drawer, BottomNav badge, modal & dashboard scaling)
- [x] Problem 4: Quizlet-Grade Mobile Touch Gestures & Study Ergonomics (tap-to-flip anywhere on card, Smart Swipe right/left rating with physics & visual badges, fit in 664px height)
- [x] Problem 5: Playwright Visual & Layout Audit on iPhone 12 (`390x664` & `390x844`)
- [x] Step-by-Step Verification & Live Deployment (`typecheck`, `test`, `compare.mjs`, `build`, `npx wrangler deploy`)

---

## Detailed Implementation Summary

### Problem 1: Folder & Demo Deck Sync Corruption Fix
- **Canonical Course Folders**:
  1. `AC116` ("Accounting Principles", color: indigo)
  2. `AC113` ("Management Accounting", color: emerald)
  3. `Law and Business` ("Commercial & Business Law", color: amber)
- **Repair Engine (`src/lib/repair.ts`)**:
  - `repairFoldersAndDemoDeck`: Normalizes legacy folder names (`Financial Accounting` -> `AC116`, `Macroeconomics`/`Management Accounting` -> `AC113`, `Commercial Law` -> `Law and Business`), constrains descriptions to <= 32 chars, identifies injected/re-seeded 7th demo deck (`Accounting Fundamentals`), removes it if the user already has real decks, and permanently records its ID in tombstone setting (`recall.sync.tombstoned_demo_decks`).
  - Integrated into `src/App.tsx` startup lifecycle and `src/lib/sync/syncAdapter.ts` pull/merge pipeline (`appDataToSyncState` & `syncStateToAppData`).
- **Storage Defaults (`src/lib/storage.ts`)**:
  - `INITIAL_FOLDERS` updated with canonical names while retaining characterization test IDs (`folder-fin-accounting`, `folder-commercial-law`, `folder-macro-econ`).

### Problem 2: Persistent Cloud & Drive Sync
- **Persistent Connected State (`src/lib/backup/googleDriveAuth.ts`)**:
  - Decoupled connected status (`recall.gdrive.connected`, `recall.gdrive.user_profile`) from short-lived 1-hour access tokens. Account remains connected even after access token expiry.
  - Added `setupGesturePiggybackedTokenRenewal`: Registers a one-time capturing `pointerdown`/`keydown` listener to silently request a fresh OAuth token with `prompt: ''` and `hint: userEmail` inside a trusted user gesture, bypassing iOS Safari popup blocking.
  - Added automatic background sync on app mount, visibility change (return to tab), online events, and debounced data changes.

### Problem 3: Mobile Safari Scaling & Layout Fixes (iPhone 12 `390x664` & `390x844`)
- **AppHeader (`src/index.css`, `src/components/AppHeader.tsx`, `src/App.tsx`)**:
  - Disabled `--safe-top: 52px` in browser Mobile Safari (`:root:not([data-standalone="true"])` defaults to `0px` on mobile screens).
  - Maintained header top >= 0 without clipping or negative offset (`h-12 lg:h-14 shrink-0 px-3.5`).
- **Library View (`src/modes/LibraryView.tsx`)**:
  - Single-row header (`h-8 sm:h-9`) with title, count, and `+ Import CSV`.
  - Responsive Course Selector: Horizontal scrolling pill selector on mobile (`sm:hidden h-8`); Bento cards on desktop (`hidden sm:flex`).
  - Mobile single-row search & sort bar (`sm:hidden h-9`).
  - Compact deck cards (`p-3.5 sm:p-5`, mobile 32px inline pill bar, description hidden on mobile).
  - 4-column action buttons (`Study · ${due}`, `Cards`, `Match`, `Edit`) with `whitespace-nowrap` and no text wrapping.
- **Sidebar & Modals (`src/components/Sidebar.tsx`, `src/components/AccountModal.tsx`, `src/components/BottomNav.tsx`)**:
  - Mobile sidebar drawer: Hid `Sync Folder` and `Local-first` pill on mobile to prevent vertical overflow.
  - BottomNav due badge repositioned (`-top-1.5 -right-3 min-w-[16px] h-[15px] text-[9px] border-[1.5px] border-[var(--bg-sidebar)]`) so it never obscures the study icon.
  - Account modal backup buttons fit on a single row (`h-10` with `whitespace-nowrap`).

### Problem 4: Quizlet-Grade Mobile Touch Gestures & Study Ergonomics
- **FlipCard (`src/components/FlipCard.tsx`)**:
  - Tap-to-flip anywhere on card with movement threshold < 12px.
  - `touchAction: 'pan-y'` on card body for fluid vertical scrolling of long answers.
  - Clean mobile micro-hint: `"Tap card to flip · Swipe left/right to rate"` (zero em dashes).
- **Smart Swipe (`src/lib/srsSwipe.ts`, `src/modes/GlobalReviewMode.tsx`, `src/modes/ReviewMode.tsx`)**:
  - Velocity-assisted swipe (> 400px/s or > 80px distance).
  - Swipe Right -> Good (3); Swipe Left -> Again (1).
  - Works on front or back face (swiping front reveals answer and applies rating).
  - Real-time tilt physics (`rotate: dx * 0.035, y: |dx| * 0.08`) and luminous floating badges (`Know it · Good ->` in top-left, `<- Still learning · Again` in top-right) with opacity scaling.
  - Spring-back return if threshold is not met.

### Problem 5: Automated Playwright iPhone 12 Audit (`scripts/verify-iphone12.mjs`)
- Tested across `390x664` (Safari with toolbars) and `390x844` (full viewport):
  - `AppHeader`: top = 0, height = 48 (PASS: 0 clipping).
  - Horizontal Overflow: scrollWidth = 390px, clientWidth = 390px (PASS: 0 horizontal overflow).
  - Folder Presence: AC116=true, AC113=true, Law and Business=true (PASS).
  - Demo Deck Presence: false (PASS: cleanly removed).
  - Action Buttons: height = 44px in single compact row without wrapping (PASS).
