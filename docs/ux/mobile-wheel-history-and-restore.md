# Mobile Wheel History and Restore Master Plan

## Status
- [x] **Step 1**: Restore the Missing `AC116` Set & Fix Scrambled Folder Assignments (`AC116`, `AC113`, `Law and Business`)
- [ ] **Step 2**: Restore Casual Flashcard Mode's Wheel Feel & Eliminate Mobile Lag (`src/modes/FlashcardMode.tsx`)
- [ ] **Step 3**: Zero Vertical Scrolling in All Study Screens (`FlashcardMode.tsx`, `GlobalReviewMode.tsx`, `ReviewMode.tsx`, `MatchMode.tsx`)
- [ ] **Step 4**: Fix iOS Safari Background Scroll-Bleed in Menus, Modals & Search (`src/hooks/useBodyScrollLock.ts`, `Modal.tsx`, `StudyOptionsModal.tsx`, `CommandPalette.tsx`, `Sidebar.tsx`)
- [ ] **Step 5**: Add Full Browser Back Button Support (`window.history.pushState` & `popstate` in `src/App.tsx`)
- [ ] **Step 6**: Fix Low-Res App Logo, Blank White Active Pill, and Replace Bottom `Search` Tab with `Stats`
- [ ] **Step 7**: Playwright iPhone 12 (`390x664`) Verification, Perf Gate & Live Cloudflare Deploy

---

## Overview & Architecture
This session resolves mobile touch & wheel ergonomics, restores deck fidelity, prevents iOS Safari background scroll bleed, introduces History API deep navigation, and elevates visual polish.
