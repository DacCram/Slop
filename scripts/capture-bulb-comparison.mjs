import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const LIVE_URL = 'https://recall.recall-flashcards.workers.dev/';
const ARTIFACTS_DIR = 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const page = await browser.newPage({
    viewport: { width: 1280, height: 800 }
  });

  await page.goto(LIVE_URL, { waitUntil: 'networkidle' });
  await page.evaluate(() => {
    localStorage.setItem('recall.onboarding.completed', 'true');
    localStorage.setItem('recall.dailyGoal.dismissed', 'true');
  });
  await page.reload({ waitUntil: 'networkidle' });

  // Locate the lightbulb "Spaced schedule" button
  const bulbBtn = page.locator('button[aria-label="How spaced repetition scheduling works"]').first();
  await bulbBtn.scrollIntoViewIfNeeded();

  // 1. Resting bulb
  const restBuf = await bulbBtn.screenshot();
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'bulb_live_resting.png'), restBuf);

  // 2. Hovered bulb (filament lights up)
  await bulbBtn.hover();
  await page.waitForTimeout(200);
  const hoverBuf = await bulbBtn.screenshot();
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'bulb_live_hovered.png'), hoverBuf);

  // 3. Side-by-side comparison board of Muse reference vs Slopcards Live
  await page.setContent(`
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { background: #0f1115; color: #fff; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif; padding: 30px; }
        .grid { display: grid; grid-template-columns: repeat(2, 1fr); gap: 24px; max-width: 900px; }
        .card { background: #1a1d24; border: 1px solid #2b303c; border-radius: 14px; padding: 20px; text-align: center; }
        h3 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #8c93a0; margin: 0 0 16px 0; }
        .img-wrap { min-height: 140px; display: flex; align-items: center; justify-content: center; }
        img.pixel { image-rendering: pixelated; transform: scale(3.5); }
        img.live { border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.4); }
        .caption { font-size: 13px; color: #a1a7b5; margin-top: 14px; line-height: 1.4; }
      </style>
    </head>
    <body>
      <h2 style="margin-top:0">Muse Reference vs Slopcards Live Implementation</h2>
      <div class="grid">
        <div class="card">
          <h3>Muse Reference (Unlit)</h3>
          <div class="img-wrap"><img class="pixel" src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_4_bulb_unlit.png" /></div>
          <div class="caption">Empty bulb outline at rest, calm and minimal</div>
        </div>
        <div class="card">
          <h3>Slopcards Live (Resting)</h3>
          <div class="img-wrap"><img class="live" src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/bulb_live_resting.png" /></div>
          <div class="caption">Clean empty outline, zero filament visibility at rest</div>
        </div>
        <div class="card">
          <h3>Muse Reference (Lit / Hovered)</h3>
          <div class="img-wrap"><img class="pixel" src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_3_bulb_lit.png" /></div>
          <div class="caption">Cursive loop filament illuminates in warm glow</div>
        </div>
        <div class="card">
          <h3>Slopcards Live (Hovered)</h3>
          <div class="img-wrap"><img class="live" src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/bulb_live_hovered.png" /></div>
          <div class="caption">Living cursive loop filament lights up in amber with soft glow</div>
        </div>
      </div>
    </body>
    </html>
  `);

  const compBuf = await page.screenshot({ fullPage: true });
  fs.writeFileSync(path.join(ARTIFACTS_DIR, 'muse_vs_live_comparison.png'), compBuf);
  console.log('Saved muse_vs_live_comparison.png');

  await browser.close();
}

run();
