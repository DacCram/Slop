# Surface New Features & Deduplicate Sets Specification

## Status

- [x] **Step 1**: Create Shared `<StudyModeSwitcher />` and render inside every study mode header (`ReviewMode`, `FlashcardMode`, `LearnMode`, `TestMode`, `BlocksMode`, `MatchMode`, `DeckEditorView`)
- [x] **Step 2**: Surface Learn, Test, Blocks, and Combine Sets on Home (`DashboardHome.tsx` Today card & course shelves)
- [x] **Step 3**: Surface modes & Combine Sets on Library Deck Cards (`LibraryView.tsx`)
- [x] **Step 4**: Surface modes & Combine Sets in Sidebar (`Sidebar.tsx`)
- [x] **Step 5**: Safe Deck Deduplication Engine & UI (`src/lib/deckDeduplication.ts` for the 9 sets across AC116, AC113, Law and Business) with pre-backup guarantee
- [x] **Step 6**: Unit tests (820 passing across 91 files), TypeScript typecheck, zero em dash verification, and live Cloudflare deployment (`npx wrangler deploy` -> version `f011cab5-7c96-4ace-adf2-9d30792a8e42`)

---

## 1. Objectives & Design Requirements
- **Liquid Glass Aesthetic**: Translucent layered surfaces, 1px specular top/left borders, deep inset wells, tracked uppercase micro-labels, tabular numerals.
- **Strict Constraints**:
  - Zero em dashes in any UI copy.
  - No HTML injections for user content (text only).
  - Mobile-first (390px touch ergonomics, min 44px touch targets).
  - Casual Mode wheel/flip physics preserved 100% in `FlashcardMode.tsx`.
