# Lossless Import Subsystem Specification & Status

## Status & Progress Tracker
- **Current Step**: Step 6 - Playwright E2E Verification Suite (`tests/fixtures/accounting-sample.csv`, adversarial fixtures, 5k rows 4x throttle, 1-click undo)
- **Progress**:
  - [x] Step 1: Export safety with "Safe for Spreadsheets" option & Windows reserved filename guard (A6-1, A1-1)
  - [x] Step 2: Import History & 30-Day Undo Engine (`src/lib/import/history.ts`)
  - [x] Step 3: Web Worker Parser Client (`src/lib/import/importWorker.ts` & `src/lib/import/workerClient.ts`)
  - [x] Step 4: Virtualised Lossless Import UI (`src/components/ImportModal.tsx`)
  - [x] Step 5: Replace legacy `csv.ts` import references across app components
  - [ ] Step 6: Playwright E2E Verification Suite (`tests/fixtures/accounting-sample.csv`, adversarial fixtures, 5k rows 4x throttle, 1-click undo)
  - [ ] Step 7: Performance compare & Casual Mode regression test
  - [ ] Step 8: Update `docs/ux/digest.md` (<= 80 lines)
