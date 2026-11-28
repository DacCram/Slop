import { chromium } from 'playwright-core';
import fs from 'fs';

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
        body { background: #0f1115; color: #fff; font-family: sans-serif; padding: 40px; }
        .row { display: flex; gap: 40px; align-items: center; margin-bottom: 30px; }
        .box { background: #1a1d24; border: 1px solid #2b303c; border-radius: 12px; padding: 20px; text-align: center; }
        .zoom-4x { transform: scale(4); transform-origin: top left; margin-bottom: 70px; margin-right: 70px; display: inline-block; }
        .real-size { display: inline-flex; align-items: center; justify-content: center; width: 44px; height: 44px; background: rgba(255,255,255,0.06); border-radius: 10px; }
      </style>
    </head>
    <body>
      <h2>Testing Crisp Lucide-Anatomical Brain Glyph</h2>
      
      <div class="row">
        <div class="box">
          <h4>Resting (Real Size 20px)</h4>
          <div class="real-size">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
              <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
              <path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" stroke-width="1.8" />
              <path d="M17.6 6.5a3 3 0 0 0 .4-1.4" stroke-width="1.8" />
              <path d="M6 5.1a3 3 0 0 0 .4 1.4" stroke-width="1.8" />
              <path d="M3.5 10.9a4 4 0 0 1 .6-.4" stroke-width="1.8" />
              <path d="M19.9 10.5a4 4 0 0 1 .6.4" stroke-width="1.8" />
            </svg>
          </div>
        </div>

        <div class="box">
          <h4>Resting (4x Zoom)</h4>
          <div class="zoom-4x">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
              <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
              <path d="M15 13a4.5 4.5 0 0 1-3-4 4.5 4.5 0 0 1-3 4" stroke-width="1.8" />
              <path d="M17.6 6.5a3 3 0 0 0 .4-1.4" stroke-width="1.8" />
              <path d="M6 5.1a3 3 0 0 0 .4 1.4" stroke-width="1.8" />
              <path d="M3.5 10.9a4 4 0 0 1 .6-.4" stroke-width="1.8" />
              <path d="M19.9 10.5a4 4 0 0 1 .6.4" stroke-width="1.8" />
            </svg>
          </div>
        </div>

        <div class="box">
          <h4>Hovered / Unraveling (4x Zoom: Parted Hemispheres + Amber Synapses)</h4>
          <div class="zoom-4x">
            <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
              <!-- Left hemisphere parted left by 1.5px -->
              <g transform="translate(-1.5, 0)">
                <path d="M12 5a3 3 0 1 0-5.997.125 4 4 0 0 0-2.526 5.77 4 4 0 0 0 .556 6.588A4 4 0 1 0 12 18Z" />
                <path d="M12 9a4.5 4.5 0 0 0-3 4" stroke-width="1.8" />
                <path d="M6 5.1a3 3 0 0 0 .4 1.4" stroke-width="1.8" />
                <path d="M3.5 10.9a4 4 0 0 1 .6-.4" stroke-width="1.8" />
              </g>
              <!-- Right hemisphere parted right by 1.5px -->
              <g transform="translate(1.5, 0)">
                <path d="M12 5a3 3 0 1 1 5.997.125 4 4 0 0 1 2.526 5.77 4 4 0 0 1-.556 6.588A4 4 0 1 1 12 18Z" />
                <path d="M12 9a4.5 4.5 0 0 1 3 4" stroke-width="1.8" />
                <path d="M17.6 6.5a3 3 0 0 0 .4-1.4" stroke-width="1.8" />
                <path d="M19.9 10.5a4 4 0 0 1 .6.4" stroke-width="1.8" />
              </g>
              <!-- 3 Glowing Amber Synapse Dots in the opened fissure -->
              <circle cx="12" cy="7.5" r="1.3" fill="#f59e0b" stroke="none" />
              <circle cx="12" cy="11.5" r="1.5" fill="#f59e0b" stroke="none" />
              <circle cx="12" cy="15.5" r="1.3" fill="#f59e0b" stroke="none" />
            </svg>
          </div>
        </div>
      </div>
    </body>
    </html>
  `);

  await page.screenshot({ path: 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/test_brain_redesign.png' });
  await browser.close();
  console.log('Saved test_brain_redesign.png');
}
run();
