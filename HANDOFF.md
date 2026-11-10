# HANDOFF — Silver Surfer Redux

## Current Status: Phase 1 (THE 3D CORE) COMPLETE & VERIFIED LIVE

Phase 1 (The 3D Core) was implemented faithful to `roadster-rush-true-spec.md` and the `silver-surfer-assets.zip` pack, ported directly from Neon Dash's logic/render architecture, object pooling, and 120 Hz fixed-step loop. All acceptance criteria pass on the LIVE deployment at `https://recall.recall-flashcards.workers.dev`.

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

## 4. Next: Phase 2 (GAMEPLAY SYSTEMS) — For Sonnet 5.5

Per the brief, Sonnet 5.5 performs Phase 2:
1. **Gold bolt lines**: Lines of 7 to 13 bolts (+10 points each, already generated in `spawner.ts`, verify full pickup mechanics and line visuals in HUD).
2. **Purple 2x disc**: Spawning every 400 to 600 m floating in air above road; collecting sets combo multiplier to x2 (distance points doubled while active; must be visible, collectible, and x2 must not activate without disc).
3. **Exact scoring arithmetic**: Score = metres + 10/bolt + 80/roll + Big Air, all multiplied by combo. Ensure HUD displays SCORE, x1/x2, distance in M, AIR bar, bolt count.
4. **Game Over & Pause Polish**: Game over panel with random headline ("TOTAL LOSS", "END OF THE LINE", "WRECKED", "FENDER BENDER") + random quip ("Maybe try going over next time.", etc.), score, BEST, DISTANCE M, BOLTS, x BEST COMBO, RETRY / Space to go again. Pause modal with "PAUSED", "The traffic will wait. It always does.", RESUME, PRESS P TO RESUME.
5. **Persistence**: Best score persists in local storage per pool.
6. **Revive Polish**: 1 revive per run, 3s invulnerability with blinking car sprite, respawn in safe lane (already in `reviveRun`, verify HUD and quiz flow).
7. **Acceptance**: Live verification of scoring arithmetic across 3 runs, 2x disc collected within 600 m, safe revive. End with HANDOFF.md update.
