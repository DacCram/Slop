import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const slicesDir = path.resolve('public/assets/silversurfer/slices');

const targetImages = [
  'player_car.png',
  'env_palm_tree.png',
  'env_bush_boulder.png',
  'env_buildings_row.png',
  'traffic_sedan.png',
  'traffic_pickup.png',
  'traffic_taxi.png',
  'traffic_van.png',
  'traffic_box_truck.png',
  'traffic_car_carrier.png'
];

async function defringe() {
  const browser = await chromium.launch({
    executablePath: 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    headless: true
  });
  const page = await browser.newPage();
  await page.setContent('<html><body><canvas id="c"></canvas></body></html>');

  for (const filename of targetImages) {
    const fullPath = path.join(slicesDir, filename);
    if (!fs.existsSync(fullPath)) continue;

    const buf = fs.readFileSync(fullPath);
    const dataUri = `data:image/png;base64,${buf.toString('base64')}`;

    const processedData = await page.evaluate(async ({ dataUri }) => {
      const img = new Image();
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = reject;
        img.src = dataUri;
      });

      const canvas = document.createElement('canvas');
      const w = img.width;
      const h = img.height;
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);

      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;

      // Make a copy of alpha to detect original transparent boundaries
      const alphaCopy = new Uint8ClampedArray(w * h);
      for (let i = 0; i < w * h; i++) {
        alphaCopy[i] = data[i * 4 + 3];
      }

      // Identify border pixels: pixels with alpha > 0 adjacent to alpha == 0
      for (let y = 0; y < h; y++) {
        for (let x = 0; x < w; x++) {
          const idx = y * w + x;
          const a = alphaCopy[idx];
          if (a === 0) continue;

          // Check 8-neighborhood for transparent neighbors
          let hasTransparentNeighbor = false;
          let minNeighborAlpha = 255;
          for (let dy = -1; dy <= 1; dy++) {
            for (let dx = -1; dx <= 1; dx++) {
              if (dx === 0 && dy === 0) continue;
              const nx = x + dx;
              const ny = y + dy;
              if (nx < 0 || nx >= w || ny < 0 || ny >= h) {
                hasTransparentNeighbor = true;
                minNeighborAlpha = 0;
              } else {
                const na = alphaCopy[ny * w + nx];
                if (na === 0) hasTransparentNeighbor = true;
                if (na < minNeighborAlpha) minNeighborAlpha = na;
              }
            }
          }

          if (hasTransparentNeighbor) {
            const pIdx = idx * 4;
            const r = data[pIdx];
            const g = data[pIdx + 1];
            const b = data[pIdx + 2];
            // If the border pixel is very bright (white fringe bleed), darken it and fade alpha
            const brightness = (r * 299 + g * 587 + b * 114) / 1000;
            if (brightness > 190) {
              // Decontaminate white fringe: pull RGB towards darker neighbor or blend
              data[pIdx] = Math.floor(r * 0.55);
              data[pIdx + 1] = Math.floor(g * 0.55);
              data[pIdx + 2] = Math.floor(b * 0.55);
            }
            // Feather alpha edge (1px smooth fade)
            data[pIdx + 3] = Math.floor(a * 0.65);
          }
        }
      }

      ctx.putImageData(imgData, 0, 0);
      return canvas.toDataURL('image/png');
    }, { dataUri });

    const base64Data = processedData.replace(/^data:image\/png;base64,/, '');
    fs.writeFileSync(fullPath, Buffer.from(base64Data, 'base64'));
    console.log(`Defringed and feathered ${filename}`);
  }

  await browser.close();
  console.log('All target sprites defringed successfully!');
}

defringe().catch(console.error);
