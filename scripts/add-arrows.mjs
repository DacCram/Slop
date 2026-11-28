import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

async function addArrowsToSigns() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  await page.setContent('<html><body></body></html>');

  const signsToAnnotate = [
    { file: 'sign_carpool_up.png', arrow: '↑', x: 420, y: 305 },
    { file: 'sign_brakelights_down.png', arrow: '↓', x: 440, y: 310 },
    { file: 'sign_sky_exit_up.png', arrow: '↑', x: 420, y: 305 },
    { file: 'sign_merge_fly_up.png', arrow: '↑', x: 410, y: 305 }
  ];

  for (const item of signsToAnnotate) {
    const fullPath = path.resolve('public/assets/silversurfer/slices', item.file);
    const buf = fs.readFileSync(fullPath);
    const dataUri = `data:image/png;base64,${buf.toString('base64')}`;

    const annotatedData = await page.evaluate(async ({ dataUri, arrow }) => {
      const img = new Image();
      await new Promise(r => { img.onload = r; img.src = dataUri; });

      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);

      // Draw arrow in white, matching font style
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 36px sans-serif';
      ctx.textBaseline = 'middle';

      // Find green panel bounds roughly (center X ~ 320, Y ~ 280)
      // We can draw arrow nicely aligned to the right or bottom of text
      if (arrow === '↑') {
        ctx.fillText(' ↑', 410, 300);
      } else if (arrow === '↓') {
        ctx.fillText(' ↓', 440, 310);
      }

      return canvas.toDataURL('image/png');
    }, { dataUri, arrow: item.arrow });

    const base64Data = annotatedData.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(fullPath, Buffer.from(base64Data, 'base64'));
    console.log(`Updated ${item.file} with arrow ${item.arrow}`);
  }

  await browser.close();
}

addArrowsToSigns().catch(console.error);
