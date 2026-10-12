# Adversarial Test Lab & Bug Hunt Report

## Status & Progress Tracker
- **Current Step**: Step 1 & 2 Underway (Tooling Verified, Building Multi-Year Simulator & Invariant Harness).
- **Completed**:
  - [x] Read `docs/ux/digest.md` and reviewed production modules (`sm2.ts`, `counts.ts`, `date.ts`, `stats.ts`, `journal.ts`, `exam.ts`, `retention.ts`, `import/`).
  - [x] Verified `fast-check` is present in `package.json`.
  - [x] Full test suite (357 tests) passing and typecheck clean.
- **Next Actions**:
  - [ ] Implement seeded deterministic PRNG, virtual clock with timezone / DST / jumpback simulation in `tests/lab/sim.ts`.
  - [ ] Implement synthetic student profiles and multi-year simulation loop (730 days) across London, New York, and Auckland.
  - [ ] Assert all 8 non-negotiable invariants every simulated day in `tests/lab/sim.test.ts`.
  - [ ] Implement reference oracle (`tests/lab/oracle.ts`) and compare against production across thousands of inputs.
  - [ ] Implement property-based test suite (`tests/lab/properties.test.ts`) covering date rollover, streak, import round-trip, journal parser, retention, and exam planner.
  - [ ] Execute mutation testing on core logic (`sm2.ts`, `counts.ts`, `date.ts`, `stats.ts`), killing surviving mutants.
  - [ ] Triage findings (P0 to P3), fix any P0 with failing regression test first, and document findings.
  - [ ] Update `docs/ux/digest.md` (strictly $\le 80$ lines).

---

## 1. Overview & Test Lab Architecture

The Adversarial Test Lab subjects Recall's core business logic to high-volume stress testing, fuzzing, model-based reference verification, and mutation analysis. Storage and React layers are excluded; only pure algorithmic domains are evaluated.
