# Silver Surfer — Asset Pack

AI-generated original art for rebuilding Silver Surfer in Slopcards as a faithful clone of Roadster Rush (roadster-rush.ai.studio). Generated 7 Nov 2026. All four sheets are PNG with the white background already removed to transparency (flood-filled from the edges), except the full-bleed panels in `03` (sky, towers, road), which are opaque by design. Originals (white background) are kept in `originals/` in the source folder; this zip contains only the four cut-out sheets + this README.

Style throughout: stylised low-poly 3D, flat-shaded, warm golden-hour sunset lighting — matching the reference game.

## Files

### 01_car_rear.png (1920×1280)
The player car, rear view, centred, facing away. Silver/white low sports car, full-width red light bar, large dark rear window/roof glass, black lower bumper, four copper-rimmed exhausts with blue-white thruster flames. Use as the player sprite / billboard texture (or as the texture on a simple car-shaped plane). Do NOT use the old box-stack car.

### 02_traffic_sheet.png (1920×1280) — 2 rows × 3 columns, left to right, top to bottom
1. Purple sedan
2. Teal open-bed pickup truck
3. Yellow taxi sedan with roof sign
4. White van / minibus
5. Orange box truck with chevron rear
6. Orange car-carrier truck with chevron rear ramp, carrying a small blue car on its upper deck

Slice into six cells and use each as a traffic sprite / billboard texture. All are rear views. Colours match the reference traffic.

### 03_environment_sheet.png (1920×1280) — 2 rows × 3 columns
1. Palm tree (brown trunk, green fronds)
2. Row of low-rise city buildings (brown, pink, orange, lit windows, flat roofs)
3. Distant hazy city tower skyline in orange haze (full-bleed panel — opaque)
4. Sunset sky panel (orange-pink at the bottom fading to pale lavender-blue at the top, low pale sun disc, small pink clouds — full-bleed panel, opaque)
5. Road strip — see CAVEAT below
6. Faceted low-poly green bush beside a pink rose-coloured boulder

Use the sky panel as the skybox/backdrop, the towers as the distant skyline, the buildings row as repeating roadside buildings, the palm/bush/boulder as roadside props.

### 04_pickups_signs_sheet.png (1280×1920) — 2 columns × 4 rows
- Row 1: gold bolt disc (gold, white lightning bolt) | purple "2×" disc
- Row 2: "Carpool lane closed / Try up" | "Brake lights / Next 40 miles"
- Row 3: "Sky / Next exit" | "Merge? / Just fly"
- Row 4: "Honking / Does nothing" | "Speed limit / Yes"

All six sign texts were verified spelled correctly. Use the discs as camera-facing billboards (this fixes the old edge-on discs). Use each sign as a texture on a gantry plane spanning the road.

## Caveats (read before building)

1. **Road cell is wrong.** In `03`, the road strip came out as a diagonal 2-lane strip, not the straight 5-lane texture requested (solid yellow left edge, solid white right edge, four dashed dividers). Do not present it as a 5-lane road. Either tile it per lane as a generic asphalt strip, or regenerate a proper top-down 5-lane road texture. Everything else in the pack is as specified.
2. **Sign arrows were not baked in.** The reference signs read "Try up ↑", "Next 40 miles ↓", "Next exit ↑", "Just fly ↑". The generated signs have the words but no arrows. Add the arrows in code (drawn on the sign plane) or accept the text-only versions.
3. **Edges.** Background removal was a flood fill from the sheet edges, so sprite silhouettes may carry a ~1px light fringe. Against the sunset sky it is barely visible; if it shows, tighten the edge in code or re-cut with a smaller threshold.
4. **No copied assets.** Nothing here is taken from the reference game or any repo — all four sheets are AI-generated originals made for this rebuild.

## How to use (for the rebuild prompt)

- Place each sheet in the Slopcards project under the Silver Surfer game assets (e.g. `src/games/silver-surfer/assets/`).
- Slice the sheets into cells by grid (traffic 2×3, environment 2×3, pickups/signs 2×4).
- In Three.js, map each cell onto a simple plane and use camera-facing billboards (sprites) for the car, traffic, discs, palm, buildings, bush and signs — do NOT model these from boxes.
- Keep the working game logic (scoring, AIR meter, roll, timer, revive) untouched; this pack only replaces the presentation layer.
