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
        body { background: #0f1115; color: #fff; font-family: sans-serif; padding: 30px; }
        .grid { display: flex; gap: 40px; align-items: flex-start; }
        .card { background: #1a1d24; border: 1px solid #2b303c; border-radius: 12px; padding: 20px; text-align: center; }
        img { image-rendering: pixelated; transform: scale(5); transform-origin: center; margin: 60px 40px; display: inline-block; }
        p { color: #8c93a0; font-size: 13px; margin: 0; }
        h4 { margin: 0 0 10px 0; font-size: 15px; }
      </style>
    </head>
    <body>
      <h2>User Uploaded Reference Images (5x Zoom)</h2>
      <div class="grid">
        <div class="card">
          <h4>Reference 1 (Tag / Phone)</h4>
          <div><img src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_1_tag.png" /></div>
          <p>media_1794153190317_95902535.png (46x45)</p>
        </div>
        <div class="card">
          <h4>Reference 2 (Document / Stack)</h4>
          <div><img src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_2_docs.png" /></div>
          <p>media_1794153194395_4869c897.png (58x61)</p>
        </div>
        <div class="card">
          <h4>Reference 3 (Bulb Lit / Hovered)</h4>
          <div><img src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_3_bulb_lit.png" /></div>
          <p>media_1794153198096_8d8255a6.png (52x42)</p>
        </div>
        <div class="card">
          <h4>Reference 4 (Bulb Unlit / Resting)</h4>
          <div><img src="file:///C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/muse_ref_4_bulb_unlit.png" /></div>
          <p>media_1794153199578_b4f5a9db.png (69x70)</p>
        </div>
      </div>
    </body>
    </html>
  `);
  await page.screenshot({ path: 'C:/Users/pande/.gemini/antigravity/brain/4b77bfc2-82a7-4acb-bd4b-66f1e9c2a933/user_reference_zoomed.png', fullPage: true });
  await browser.close();
  console.log('Saved user_reference_zoomed.png');
}
run();
