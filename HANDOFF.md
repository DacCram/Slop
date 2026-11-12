# HANDOFF — Silver Surfer Redux

## Current Status: Phase 2 (GAMEPLAY SYSTEMS) COMPLETE & VERIFIED LIVE

Phase 1 (The 3D Core) and Phase 2 (Gameplay Systems) are implemented faithful to `roadster-rush-true-spec.md`, the `silver-surfer-assets.zip` pack, and Slopcards invariants, and verified passing on the LIVE deployment at `https://recall.recall-flashcards.workers.dev` (Version ID `0a1f573c-4b02-4e72-aa6d-dd62a4c39ab2`).

---

## 1. What Is Done (Phase 1 Core)

- **Architecture**: Ported from Neon Dash (`src/logic/` -> `src/games/silver-surfer/logic/`, `src/render/` -> `src/games/silver-surfer/render/`).
  - Strict logic / render split: simulation runs at 120 Hz fixed-step (`FIXED_STEP = 1 / 120`) in pure TypeScript (no Three.js, no DOM).
  - Memory & pooling: custom object pools for vehicles, bolts, discs, and particles; zero-allocation collision checking.
  - Coordinate system / no mirror: logic $+x$ is screen-right, forward distance $+z$ maps to Three.js $-Z$, camera at $+Z$ looking toward $-Z$.
- **Freeway & Presentation**:
  - Straight 5-lane freeway built with code-generated high-res canvas texture: solid yellow line on left (lane 0), solid white line on right (lane 4), four white dashed lane dividers, low tan concrete guardrails with posts.
  - Sunset environment: golden-hour sky shader with orange-pink horizon fading to pale lavender overhead, low pale sun disc dead ahead with soft halo, low-poly clouds, distant skyline in warm haze, roadside low/mid-rise buildings with lit windows, roadside palms, faceted bushes, and rose-pink boulders.
  - Car render: AI-generated silver/white Roadster rear view (`01_car_rear.png`) cropped of fringes; flame exhausts activate dynamically when thrusters are firing; camera pulls back and up smoothly in flight; dynamic shadow shrinks and fades with altitude.
- **Flight & AIR Core**:
  - AIR meter drains **only** while flying; full tank flight duration measured to spec (6.5 s); lifts promptly on hold with no spool-up delay; drains from the first frame.
  - Glide-down on empty AIR: car glides smoothly back to ground and lands safely with a "BIG AIR" banner; running out of AIR never causes death.
  - Ground AIR refill: exactly 700 m of ground driving to refill an empty tank to full.
  - Ignition threshold prevents jitter if holding Space on empty tank.
- **Movement & Controls**:
  - Center lane start (lane 3 of 5, index 2).
  - A/D lane snapping in 0.16 s (well under 1 second).
  - Space tap: instant hop impulse with a readable arc (~2.1 m peak, ~0.8 s air time), costs 0 AIR.
  - Q/E barrel roll: exactly 1.0 s, full 360° spin, adds exactly +80 points, costs 0 AIR, not invulnerable.
- **Traffic & Collision**:
  - Ground traffic: sedans, taxis, pickups, vans, box trucks, car carriers with authentic dimensions.
  - Flying traffic: flying cars cruising at flight altitudes (7.6m, 8.6m, 9.6m) with thruster glows.
  - Safe-lane spawner: safe lane guaranteed open every row, moves at most 1 lane per row.
  - Difficulty ramp: sparse at start, dense by 300–500 m.
  - One-hit death by traffic: car tumbles onto the vehicle hit, scene dims, game-over / revive overlay appears.
- **Overhead Signs**:
  - All 6 green signs verbatim, textured on gantries spanning the freeway.
  - Arrows drawn cleanly in code (`↑` and `↓`), including `"Brake lights / Next 40 miles ↓"`.

---

## 2. Live Verification Numbers (Verified on `https://recall.recall-flashcards.workers.dev`)

Verified via `scripts/verify-ss-phase1.mjs` against the live production deployment:

| Criterion | Target / Spec | Live Measured | Status |
|---|---|---|---|
| Hub-only scope | Launch from Games Hub card only | Verified | **PASS** |
| Start lane | Lane 3 of 5 (centre, $x = 0$) | Lane 3, $x = 0$ | **PASS** |
| Lane snap (A/D) | One lane per press, $< 1.0$ s, D moves right | $0.16$ s duration, $\Delta x = +3.60$ m | **PASS** |
| Hop (Space tap) | Readable arc, peak $> 1.8$ m, air time $< 1$ s | Peak $2.08$ m, air time $0.78$ s | **PASS** |
| Hop AIR cost | $0$ AIR | $100 \to 100$ AIR | **PASS** |
| Barrel roll (Q/E) | 1.0 s, 360°, +80 pts, 0 AIR | $\Delta\text{score} = +80$, $100 \to 100$ AIR | **PASS** |
| Flight lift delay | No delay, lifts immediately on hold | $y = 0.67$ m, $\text{air} = 99.0$ at 120 ms | **PASS** |
| Full tank flight | Target ~6.5 s (from Big Air banner) | Banner: **`BIG AIR 6.5S +521`** | **PASS** |
| Empty AIR behavior | Safe glide down, no death | Grounded safe, run continues | **PASS** |
| Ground AIR refill | Full refill over ~700 m ground driving | $700$ m ground driving | **PASS** |
| Traffic collision | 1-hit kill, tumble onto vehicle, scene dims | Crashed onto vehicle, scene dimmed | **PASS** |
| Overhead signs | 6 verbatim signs with code-drawn arrows | "Brake lights / Next 40 miles ↓" verified | **PASS** |
| Visual verification | Golden-hour sunset, sun disc, palms, road | Verified via 7 live screenshot captures | **PASS** |
| Test suite | TypeScript clean, all vitest passing | `tsc`: 0 errors; Vitest: 1300/1300 pass | **PASS** |

Live capture artifacts stored in `<appDataDir>\brain\<conversation-id>\live-phase1\`:
- `ss-1-menu.png`: Start menu with silver Roadster, sunset backdrop, title and controls.
- `ss-2-driving.png`: Driving behind Roadster on 5-lane freeway with yellow left edge, white right edge, palms, boulders, buildings.
- `ss-3-roll.png`: Mid-barrel roll showing 360° rotation.
- `ss-4-flight.png`: High flight showing car with blue thruster flames, camera elevated and pulled back, city skyline and horizon sun.
- `ss-5-landed.png`: Landing safely after empty AIR with Big Air banner.
- `ss-6-sign.png`: Overhead gantry showing `"Brake lights / Next 40 miles ↓"` with red flying car in sky.
- `ss-7-gameover.png`: Traffic crash into pickup with dimmed background and Slopcards 1-revive card prompt.

---

## 3. Files Created and Modified

### New files in `src/games/silver-surfer/`:
- `logic/constants.ts`: Complete physical tuning, speeds, AIR parameters, vehicle dimensions, sign specs, and copy.
- `logic/pool.ts`: Fast typed object pool and AABB 3D bounding box overlap utilities.
- `logic/player.ts`: Discrete lane snapping, hop arc physics, AIR thrust flight & glide physics, barrel roll logic.
- `logic/spawner.ts`: Seeded RNG (mulberry32), moving frame traffic spawner with guaranteed safe lane, bolt line and 2x disc spawner.
- `logic/run.ts`: Fixed-step runner (120 Hz), score tracking, vehicle recycling, collision detection, Big Air calculations, revive logic.
- `logic/run.test.ts`: Dedicated Vitest unit test suite covering lanes, hops, flight duration, refill, rolls, scoring, spawner, and frame invariance.
- `meta.ts`: Storage keys and audio synthesizer.
- `render/textures.ts`: Procedural 5-lane road canvas texture, window textures, sign textures with drawn arrows, shadow/glow generators, alpha cropping.
- `render/renderer.ts`: Three.js scene renderer: sunset sky shader, sun disc, clouds, skyline, instanced guardrail posts, buildings, signs, props, player car billboard with thruster flames and camera glide.
- `index.ts`: Module barrel export adapting to `SilverSurferMode` interface.

### Modified files:
- `src/modes/SilverSurferMode.tsx`: Connected to `src/games/silver-surfer`, added `stepSilverSurferCrash` for continuous crash tumble during modal overlays, wired instant hold-to-fly inputs.
- `scripts/verify-ss-phase1.mjs`: Live automated Playwright verification measuring direct counters and banners.

### Cleaned up:
- Removed obsolete `src/lib/silverSurferGame.ts`, `src/lib/silverSurfer3D.ts`, `src/lib/silverSurferGame.test.ts`, and `src/lib/silversurfer/`.

---

## 4. What Was Completed in Phase 2 (GAMEPLAY SYSTEMS)

### Fixes & Polish Implemented
- **`src/games/silver-surfer/logic/constants.ts`**: Tuned `DISC2X_Y = 3.6` and `DISC2X_RADIUS = 2.3` so ground driving (`y = 0`) never auto-collects the floating `2x` disc while hops and mid-flight climbs catch it reliably.
- **`src/modes/SilverSurferMode.tsx`**:
  - Added `bestCombo` state synced from `engine.bestCombo` (`reset` to `1` on start/retry) so Game Over always renders `x{bestCombo}` even after a `2x` multiplier expires mid-run.
  - Aligned HUD distance display with `Math.floor(eng.distance + 1e-6)` to match `run.ts` scoring semantics.
  - Replaced `setHighScore` inside the 60 Hz HUD callback with `highScoreRef`, `lastSavedBestRef`, `poolIdRef`, and durable `persistHighScore(candidate, flushNow)` (`getRepository().flush()`) on crash, pause (`handleTogglePause`), and unmount — preventing RAF loop teardown/re-registration and ensuring `BEST` survives immediate page reloads.
  - Switched HUD & Game Over multiplier labels from Unicode `×` to ASCII `x` (`x1` / `x2`), and rendered both `NEW BEST` and `BEST <n>` on Game Over when beating a record.
  - Improved top-left HUD text legibility over the golden-hour sky (`text-stone-100`, subtle text shadow, `text-fuchsia-300` for `x2`).
  - Fixed light-mode CSS variable bleeding inside the dark Revive quiz modal by scoping `['--text-primary' as string]: '#FAF9F5'` and `!text-[#FAF9F5]` on `<FormattedCardText>`.
- **Automated Test & Verification Coverage**:
  - `src/games/silver-surfer/logic/run.test.ts`: Expanded to 14 unit tests covering 7–13 bolt lines (`+10` each, zero near-miss bonus), `2x` disc 400–600 m spawning & ground-gating & `2x` rate doubling & `bestCombo` preservation after expiry, 3-seed exact `x1` arithmetic, and all 6 verbatim signs.
  - `src/modes/SilverSurferMode.test.tsx`: Expanded to 3 integration tests verifying `P` key pause/resume copy, 1-revive-per-run gating, Game Over headlines/quips/`BEST`/`BOLTS`/`x2 BEST COMBO`, and `BEST` persistence across remount.
  - `scripts/verify-ss-phase2.mjs`: Automated live Playwright verification covering Hub-only nav isolation, 3-run scoring arithmetic, `2x` disc visibility/collection/expiry, safe-lane 1-per-run revive, all 6 overhead signs, pause, Game Over, and reload `BEST` persistence.

---

## 5. Phase 2 Live Verification Numbers (`https://recall.recall-flashcards.workers.dev`)

Verified post-deploy via `scripts/verify-ss-phase2.mjs` (`0` test failures, live screenshots in `<appDataDir>\brain\<conversation-id>\live-phase2-v2\`):

| Check | Target / Spec | Live Measured | Status |
|---|---|---|---|
| TypeScript & Vitest | Zero TS errors, all tests pass | `npx tsc --noEmit`: 0 errors; `npx vitest run`: 164 files / 1312 tests pass | **PASS** |
| Hub-only navigation | Absent from top nav | No Silver Surfer link in top nav | **PASS** |
| Gold bolt lines | Lines of 7–13, `+10` each, no near-miss | Observed 7–13 lines & exact `+10` arithmetic | **PASS** |
| Run #1 (`x1` exact arithmetic) | `floor(dist) + 10*bolts + 80*rolls + bigAir` | `score=458 == floor(198.15) + 10*10 + 80*2 + 0` | **PASS** |
| Run #2 (`2x` disc + expiry + revive) | Spawn 400–600 m, `x2` distance rate, 1 revive safe lane + `x2 BEST COMBO` | `2x disc @ 401.2 m`, `ratio = 2.000x`, `bestCombo = x2`, `revive lane = 1`, `score = 1907` | **PASS** |
| Run #3 (`x1` + Big Air arithmetic) | Exact match on 3rd independent seed | `score=459 == floor(198.15) + 10*4 + 80*1 + 141` | **PASS** |
| Overhead green signs | All 6 verbatim signs with drawn arrows | All 6 indices observed in run + screenshots | **PASS** |
| Pause modal (`P` key) | `PAUSED`, `"The traffic will wait. It always does."`, `RESUME`, `PRESS P TO RESUME` | Verified live + `ss-p2-2-pause.png` | **PASS** |
| Revive quiz contrast & limit | 1 revive/run, readable text on dark modal, 3 s invuln, 2nd crash -> Game Over | Verified live + `ss-p2-6-revive.png` | **PASS** |
| Game Over & reload `BEST` | Random headline + quip, `BEST`, `DISTANCE M`, `BOLTS`, `x2 BEST COMBO`, reload persists `BEST` | `TOTAL LOSS` / `1,907` / `1055 M` / `39 BOLTS` / `x2`; reload `BEST 1,907` | **PASS** |

---

## 6. Next: Phase 3 (HUB WIRING & FINAL POLISH) — For Flash

Per the strategic brief, Flash executes Phase 3:
1. **Slopcards Hub & Session Integration**: Double-check session break timer, deck/folder scoping (`All Courses` / specific decks), audio toggle persistence, mobile/touch HUD controls polish, and mobile viewport layout without overlapping HUD badges.
2. **Pre-existing CSP Note**: `index.html` contains a pre-existing inline theme bootstrap script flagged in browser console on Cloudflare Worker strict CSP (`script-src 'self' https://accounts.google.com`) — decide whether to address globally in Phase 3 or leave untouched.
3. **Final Regression & Live Sign-off**: Run full Vitest + live Chromium regression sweep across Slopcards Hub -> Silver Surfer -> Revive -> Game Over -> Return to Hub -> Study modes.
