# Surface New Features & Deduplicate Sets Specification

## Status

- [x] **Step 1**: Create Shared `<StudyModeSwitcher />` and render inside every study mode header (`ReviewMode`, `FlashcardMode`, `LearnMode`, `TestMode`, `BlocksMode`, `MatchMode`, `DeckEditorView`)
- [x] **Step 2**: Surface Learn, Test, Blocks, and Combine Sets on Home (`DashboardHome.tsx` Today card & course shelves)
- [ ] **Step 3**: Surface modes & Combine Sets on Library Deck Cards (`LibraryView.tsx`)
- [ ] **Step 4**: Surface modes & Combine Sets in Sidebar (`Sidebar.tsx`)
- [ ] **Step 5**: Safe Deck Deduplication Engine & UI (`src/lib/deckDeduplication.ts` for the 9 sets across AC116, AC113, Law and Business) with pre-backup guarantee
- [ ] **Step 6**: Unit tests, TypeScript typecheck, zero em dash verification, and live Cloudflare deployment (`npx wrangler deploy`)

---

## 1. Objectives & Design Requirements
- **Liquid Glass Aesthetic**: Translucent layered surfaces, 1px specular top/left borders, deep inset wells, tracked uppercase micro-labels, tabular numerals.
- **Strict Constraints**:
  - Zero em dashes in any UI copy.
  - No HTML injections for user content (text only).
  - Mobile-first (390px touch ergonomics, min 44px touch targets).
  - Casual Mode wheel/flip physics preserved 100% in `FlashcardMode.tsx`.
