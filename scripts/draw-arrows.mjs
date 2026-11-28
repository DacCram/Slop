import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

async function drawVectorArrows() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  await page.setContent('<html><body></body></html>');

  const sheetBuf = fs.readFileSync('public/assets/silversurfer/04_pickups_signs_sheet.png');
  const sheetDataUri = `data:image/png;base64,${sheetBuf.toString('base64')}`;

  const cleanSlices = await page.evaluate(async (dataUri) => {
    const img = new Image();
    await new Promise(r => { img.onload = r; img.src = dataUri; });
    const cellW = img.width / 2;
    const cellH = img.height / 4;
    const canvas = document.createElement('canvas');
    canvas.width = cellW;
    canvas.height = cellH;
    const ctx = canvas.getContext('2d');

    const list = [
      { name: 'sign_carpool_up.png', col: 0, row: 1, dir: 'up', cx: 440, cy: 300 },
      { name: 'sign_brakelights_down.png', col: 1, row: 1, dir: 'down', cx: 472, cy: 300 },
      { name: 'sign_sky_exit_up.png', col: 0, row: 2, dir: 'up', cx: 445, cy: 300 },
      { name: 'sign_merge_fly_up.png', col: 1, row: 2, dir: 'up', cx: 425, cy: 300 }
    ];

    const out = [];
    for (const item of list) {
      ctx.clearRect(0, 0, cellW, cellH);
      ctx.drawImage(img, item.col * cellW, item.row * cellH, cellW, cellH, 0, 0, cellW, cellH);

      ctx.fillStyle = '#ffffff';
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 6.0;
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';

      const x = item.cx;
      const y = item.cy;

      if (item.dir === 'up') {
        // Vertical shaft
        ctx.beginPath();
        ctx.moveTo(x, y + 18);
        ctx.lineTo(x, y - 6);
        ctx.stroke();

        // Bold solid triangle pointing UP
        ctx.beginPath();
        ctx.moveTo(x - 18, y - 4);
        ctx.lineTo(x + 18, y - 4);
        ctx.lineTo(x, y - 24);
        ctx.closePath();
        ctx.fill();
      } else {
        // Vertical shaft
        ctx.beginPath();
        ctx.moveTo(x, y - 18);
        ctx.lineTo(x, y + 6);
        ctx.stroke();

        // Bold solid triangle pointing DOWN
        ctx.beginPath();
        ctx.moveTo(x - 18, y + 4);
        ctx.lineTo(x + 18, y + 4);
        ctx.lineTo(x, y + 24);
        ctx.closePath();
        ctx.fill();
      }

      out.push({ name: item.name, data: canvas.toDataURL('image/png') });
    }
    return out;
  }, sheetDataUri);

  const outDir = path.resolve('public/assets/silversurfer/slices');
  for (const item of cleanSlices) {
    const base64Data = item.data.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(path.join(outDir, item.name), Buffer.from(base64Data, 'base64'));
  }

  await browser.close();
  console.log('Vector arrows adjusted!');
}

drawVectorArrows().catch(console.error);
