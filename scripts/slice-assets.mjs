import fs from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright-core';

const CHROME_PATH =
  process.env.CHROME_PATH || 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const OUT_DIR = 'public/assets/silversurfer/slices';

const SHEETS = [
  {
    file: 'public/assets/silversurfer/01_car_rear.png',
    cols: 1,
    rows: 1,
    names: [['player_car']],
    cutouts: new Set(['player_car']),
  },
  {
    file: 'public/assets/silversurfer/02_traffic_sheet.png',
    cols: 3,
    rows: 2,
    names: [
      ['traffic_sedan', 'traffic_pickup', 'traffic_taxi'],
      ['traffic_van', 'traffic_box_truck', 'traffic_car_carrier'],
    ],
    cutouts: new Set([
      'traffic_sedan',
      'traffic_pickup',
      'traffic_taxi',
      'traffic_van',
      'traffic_box_truck',
      'traffic_car_carrier',
    ]),
  },
  {
    file: 'public/assets/silversurfer/03_environment_sunset.png',
    cols: 3,
    rows: 2,
    names: [
      ['env_palm_tree', 'env_buildings_row', 'env_tower_skyline'],
      ['env_sunset_sky', 'env_road_strip', 'env_bush_boulder'],
    ],
    cutouts: new Set(['env_palm_tree', 'env_buildings_row', 'env_bush_boulder']),
  },
  {
    file: 'public/assets/silversurfer/04_pickups_signs.png',
    cols: 3,
    rows: 3,
    names: [
      ['pickup_gold_bolt', 'pickup_multiplier_2x', 'sign_gravity_optional'],
      ['sign_carpool_up', 'sign_brakelights_down', 'sign_sky_exit_up'],
      ['sign_merge_fly_up', 'sign_honking_nothing', 'sign_speed_limit'],
    ],
    cutouts: new Set([
      'pickup_gold_bolt',
      'pickup_multiplier_2x',
      'sign_gravity_optional',
      'sign_carpool_up',
      'sign_brakelights_down',
      'sign_sky_exit_up',
      'sign_merge_fly_up',
      'sign_honking_nothing',
      'sign_speed_limit',
    ]),
  },
  {
    file: 'public/assets/silversurfer/05_environment_night.png',
    cols: 3,
    rows: 2,
    names: [
      ['env_night_palm_tree', 'env_night_buildings_row', 'env_night_tower_skyline'],
      ['env_night_sky', 'env_night_road_strip', 'env_night_bush_boulder'],
    ],
    cutouts: new Set([
      'env_night_palm_tree',
      'env_night_buildings_row',
      'env_night_bush_boulder',
    ]),
  },
];

await fs.mkdir(OUT_DIR, { recursive: true });

const browser = await chromium.launch({
  executablePath: CHROME_PATH,
  headless: true,
});

try {
  const page = await browser.newPage();
  await page.setContent('<!doctype html><html><body></body></html>');

  for (const sheet of SHEETS) {
    const buf = await fs.readFile(sheet.file);
    const dataUrl = `data:image/png;base64,${buf.toString('base64')}`;

    const results = await page.evaluate(
      async ({ dataUrl: src, cols, rows, names, cutoutList }) => {
        const img = new Image();
        img.src = src;
        await img.decode();

        const cellW = Math.floor(img.naturalWidth / cols);
        const cellH = Math.floor(img.naturalHeight / rows);
        const cutouts = new Set(cutoutList);
        const out = [];

        function floodWhiteToAlpha(ctx, w, h) {
          const imgData = ctx.getImageData(0, 0, w, h);
          const d = imgData.data;
          const total = w * h;
          const visited = new Uint8Array(total);
          const queue = new Int32Array(total);
          let head = 0;
          let tail = 0;

          const isNearWhite = (idx) => {
            const o = idx * 4;
            return d[o + 3] > 0 && d[o] >= 236 && d[o + 1] >= 236 && d[o + 2] >= 236;
          };

          const seed = (idx) => {
            if (!visited[idx] && isNearWhite(idx)) {
              visited[idx] = 1;
              queue[tail++] = idx;
            }
          };

          for (let x = 0; x < w; x++) {
            seed(x);
            seed((h - 1) * w + x);
          }
          for (let y = 0; y < h; y++) {
            seed(y * w);
            seed(y * w + (w - 1));
          }

          while (head < tail) {
            const idx = queue[head++];
            d[idx * 4 + 3] = 0;
            const x = idx % w;
            const y = (idx / w) | 0;
            if (x > 0) seed(idx - 1);
            if (x + 1 < w) seed(idx + 1);
            if (y > 0) seed(idx - w);
            if (y + 1 < h) seed(idx + w);
          }

          // Feather 1px bright anti-aliased fringe adjacent to freshly cleared transparent pixels
          const copyA = new Uint8Array(total);
          for (let i = 0; i < total; i++) copyA[i] = d[i * 4 + 3];
          for (let y = 1; y < h - 1; y++) {
            for (let x = 1; x < w - 1; x++) {
              const i = y * w + x;
              if (copyA[i] === 0) continue;
              const o = i * 4;
              if (d[o] >= 210 && d[o + 1] >= 210 && d[o + 2] >= 210) {
                const touchesZero =
                  copyA[i - 1] === 0 ||
                  copyA[i + 1] === 0 ||
                  copyA[i - w] === 0 ||
                  copyA[i + w] === 0;
                if (touchesZero) {
                  const lum = (d[o] + d[o + 1] + d[o + 2]) / 3;
                  d[o + 3] = Math.max(0, Math.min(255, Math.round((250 - lum) * 6)));
                }
              }
            }
          }

          ctx.putImageData(imgData, 0, 0);
        }

        for (let r = 0; r < rows; r++) {
          for (let c = 0; c < cols; c++) {
            const name = names[r]?.[c];
            if (!name) continue;
            const canvas = document.createElement('canvas');
            canvas.width = cellW;
            canvas.height = cellH;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, c * cellW, r * cellH, cellW, cellH, 0, 0, cellW, cellH);
            if (cutouts.has(name)) {
              floodWhiteToAlpha(ctx, cellW, cellH);
            }
            out.push({ name, b64: canvas.toDataURL('image/png').split(',')[1] });
          }
        }
        return out;
      },
      {
        dataUrl,
        cols: sheet.cols,
        rows: sheet.rows,
        names: sheet.names,
        cutoutList: [...sheet.cutouts],
      },
    );

    for (const item of results) {
      await fs.writeFile(path.join(OUT_DIR, `${item.name}.png`), Buffer.from(item.b64, 'base64'));
    }
    console.log(`Sliced ${sheet.file} -> ${results.map((r) => r.name).join(', ')}`);
  }
} finally {
  await browser.close();
}
