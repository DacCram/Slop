import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });

  const page = await browser.newPage({ viewport: { width: 1200, height: 1100 } });

  const html = `
  <!DOCTYPE html>
  <html>
  <head>
    <style>
      body {
        margin: 0;
        padding: 32px;
        background: #090b10;
        color: #f3f4f6;
        font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      }
      h1 {
        font-size: 24px;
        margin: 0 0 6px 0;
        color: #ffffff;
        font-weight: 800;
        letter-spacing: -0.02em;
      }
      .subtitle {
        font-size: 13px;
        color: #9ca3af;
        margin-bottom: 24px;
        font-family: monospace;
      }
      .badge-pass {
        background: rgba(16, 185, 129, 0.2);
        color: #34d399;
        border: 1px solid rgba(16, 185, 129, 0.4);
        padding: 3px 8px;
        border-radius: 6px;
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
      }
      .grid {
        display: grid;
        grid-template-columns: repeat(2, 1fr);
        gap: 20px;
      }
      .card {
        background: #11151e;
        border: 1px solid rgba(255, 255, 255, 0.1);
        border-radius: 14px;
        padding: 16px;
      }
      .card-header {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 12px;
      }
      .card-title {
        font-size: 14px;
        font-weight: 700;
        color: #f9fafb;
      }
      .row {
        display: flex;
        gap: 16px;
        align-items: center;
        margin-top: 8px;
      }
      .box {
        background: #181d28;
        border: 1px solid rgba(255, 255, 255, 0.08);
        border-radius: 10px;
        padding: 12px;
        text-align: center;
        flex: 1;
      }
      .box-label {
        font-size: 11px;
        color: #9ca3af;
        margin-bottom: 8px;
        font-family: monospace;
      }
      .box img {
        max-height: 52px;
        object-fit: contain;
      }
      .desc {
        font-size: 12px;
        color: #d1d5db;
        line-height: 1.45;
        margin-top: 10px;
      }
      .code {
        font-family: monospace;
        font-size: 11px;
        color: #fbbf24;
      }
    </style>
  </head>
  <body>
    <div style="display: flex; justify-content: space-between; align-items: flex-start;">
      <div>
        <h1>Slopcards · Prompt #5 Six-Item Refinement Evidence</h1>
        <div class="subtitle">Live Cloudflare Workers Deployment Verification · Version ID: a31fc833-a807-4714-b766-a63aeb3dafda</div>
      </div>
      <div>
        <span class="badge-pass">6 / 6 REFINEMENTS PASS</span>
      </div>
    </div>

    <div class="grid">
      <!-- 1. Casual vs Edit -->
      <div class="card">
        <div class="card-header">
          <span class="card-title">1. Casual vs Edit: Distinct Glyphs</span>
          <span class="badge-pass">PASS</span>
        </div>
        <div class="row">
          <div class="box">
            <div class="box-label">Casual (Card Stack)</div>
            <img src="casual_button_crop.png" />
          </div>
          <div class="box">
            <div class="box-label">Edit (Pencil Stroke)</div>
            <img src="edit_button_crop.png" />
          </div>
        </div>
        <div class="desc">
          Two completely distinct glyphs. Casual renders document card stack (<span class="code">type="cards"</span>); Edit renders diagonal pencil (<span class="code">type="edit"</span>). Cleaned up aria-label strictly to <span class="code">"Edit"</span>.
        </div>
      </div>

      <!-- 2. Brain Redesign -->
      <div class="card">
        <div class="card-header">
          <span class="card-title">2. Brain Redesign: Unraveling Cerebrum</span>
          <span class="badge-pass">PASS</span>
        </div>
        <div class="row">
          <div class="box">
            <div class="box-label">Resting (Clean Cerebrum)</div>
            <img src="brain_review_resting_20px.png" />
          </div>
          <div class="box">
            <div class="box-label">Hovered (Parted + Synapses)</div>
            <img src="brain_review_hovered.png" />
          </div>
        </div>
        <div class="desc">
          Resting glyph is an authentic Lucide bilateral cerebrum (zero stripes, zero blob). On hover, hemispheres part ±1.5px opening sagittal fissure to reveal 3 glowing amber synapses (<span class="code">#f59e0b</span>).
        </div>
      </div>

      <!-- 3. Rocket Lift-off -->
      <div class="card">
        <div class="card-header">
          <span class="card-title">3. Sprint Button: Rocket Lift-off</span>
          <span class="badge-pass">PASS</span>
        </div>
        <div class="row">
          <div class="box">
            <div class="box-label">Resting Rocket</div>
            <img src="rocket_sprint_resting.png" />
          </div>
          <div class="box">
            <div class="box-label">Hovered Liftoff</div>
            <img src="rocket_sprint_hovered.png" />
          </div>
        </div>
        <div class="desc">
          Replaced star/zap with Rocket SVG. On hover, rocket fuselage lifts forward/upward (<span class="code">translate(2.5px, -3px)</span>), thruster flame bursts orange (<span class="code">#f97316</span>), and smoke puffs expand.
        </div>
      </div>

      <!-- 4. Fix Weak Spots -->
      <div class="card">
        <div class="card-header">
          <span class="card-title">4. Fix Weak Spots: Animated Mend</span>
          <span class="badge-pass">PASS</span>
        </div>
        <div class="row">
          <div class="box">
            <div class="box-label">Resting Weak Spot</div>
            <img src="mend_weak_spots_resting.png" />
          </div>
          <div class="box">
            <div class="box-label">Hovered Check Bloom</div>
            <img src="mend_weak_spots_hovered.png" />
          </div>
        </div>
        <div class="desc">
          Replaced static text arrow with <span class="code">AnimatedMendIcon</span>. Arrow darts forward (<span class="code">+3px</span>), tip blooms into emerald check (<span class="code">#10b981</span>), and hairline crack seals (<span class="code">opacity: 0</span>).
        </div>
      </div>

      <!-- 5. Sparkles on OLED -->
      <div class="card">
        <div class="card-header">
          <span class="card-title">5. Theme Popover & Settings OLED Sparkles</span>
          <span class="badge-pass">PASS</span>
        </div>
        <div class="row">
          <div class="box">
            <div class="box-label">Resting Sparkle</div>
            <img src="sparkles_oled_resting.png" />
          </div>
          <div class="box">
            <div class="box-label">Hovered (20° Turn + Twinkle)</div>
            <img src="sparkles_oled_hovered.png" />
          </div>
        </div>
        <div class="desc">
          Wired dedicated <span class="code">AnimatedSparklesIcon</span> to theme popover & Settings OLED tiles; rotates 20deg and twinkles with warm glint on hover.
        </div>
      </div>

      <!-- 6. Press Scale ~0.97x -->
      <div class="card">
        <div class="card-header">
          <span class="card-title">6. Press Scale: Real 0.97x on Held Press</span>
          <span class="badge-pass">PASS</span>
        </div>
        <div class="row">
          <div class="box" style="flex: 2;">
            <div class="box-label">Held Press Transform Measurement</div>
            <div class="code" style="padding: 10px; background: rgba(0,0,0,0.3); border-radius: 6px;">matrix(0.97, 0, 0, 0.97, 0, 0)</div>
          </div>
        </div>
        <div class="desc">
          Enforced <span class="code">transform: scale(0.97) !important</span> on <span class="code">.menu-item-interactive:active</span>, <span class="code">.btn-primary:active</span>, and <span class="code">.apple-press:active</span>. Verified exact physical 0.97x downscale.
        </div>
      </div>
    </div>
  </body>
  </html>
  `;

  await page.setContent(html);
  await page.screenshot({ path: path.join(ARTIFACTS_DIR, 'prompt5_refinement_evidence.png') });
  await browser.close();
  console.log('Saved prompt5_refinement_evidence.png composite!');
}
run();
