import { chromium } from 'playwright-core';

async function run() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  
  await page.setContent(`
    <!DOCTYPE html>
    <html>
    <head>
      <style>
        body { background: #121316; color: #fff; font-family: sans-serif; padding: 30px; }
        .row { display: flex; gap: 30px; align-items: center; }
        .box { background: #1b1e24; border: 1px solid #2a2f3a; border-radius: 12px; padding: 15px; text-align: center; }
        img { image-rendering: pixelated; width: 140px; }
        svg { width: 140px; height: 140px; }
      </style>
    </head>
    <body>
      <h2>Testing Filament Cursive Loops vs Muse Lit Reference</h2>
      <div class="row">
        <div class="box">
          <h3>Muse Reference</h3>
          <img src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_3_bulb_lit.png" />
        </div>
        <div class="box">
          <h3>Loop A (Edison Loop)</h3>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
            <path d="M9 18h6" />
            <path d="M10 22h4" />
            <!-- Filament A -->
            <path d="M10.5 14 V10 C10.5 7.5 13.5 7.5 13.5 9.5 C13.5 11.5 10.5 11.5 10.5 13.5 V14" stroke="#f59e0b" stroke-width="1.8" />
          </svg>
        </div>
        <div class="box">
          <h3>Loop B (Cursive 'e' Loop)</h3>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
            <path d="M9 18h6" />
            <path d="M10 22h4" />
            <!-- Filament B -->
            <path d="M10.5 14 C10.5 11 10 9 12 7.5 C13.8 6.5 14.5 9.5 12 10.5 C10.5 11.2 11.5 12.5 13.5 14" stroke="#f59e0b" stroke-width="1.8" />
          </svg>
        </div>
        <div class="box">
          <h3>Loop C (Classic Muse Cursive Phi)</h3>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
            <path d="M15 14c.2-1 .7-1.7 1.5-2.5 1-.9 1.5-2.2 1.5-3.5A6 6 0 0 0 6 8c0 1 .2 2.2 1.5 3.5.7.7 1.3 1.5 1.5 2.5" />
            <path d="M9 18h6" />
            <path d="M10 22h4" />
            <!-- Filament C -->
            <path d="M10.2 14 C10 11.5 9.5 9 11.8 8 C13.6 7.2 14.2 9 13 10.2 C11.8 11.4 10.4 10.5 10.8 9 C11.2 7.5 13.2 8.5 13.8 14" stroke="#f59e0b" stroke-width="1.8" />
          </svg>
        </div>
      </div>
    </body>
    </html>
  `);
  await page.screenshot({ path: 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_filament_choices.png' });
  await browser.close();
  console.log('Saved muse_filament_choices.png');
}
run();
