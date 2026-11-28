import { chromium } from 'playwright-core';
import fs from 'fs';
import path from 'path';

const CHROME_PATH = fs.existsSync('C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe')
  ? 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe'
  : 'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe';

async function generateIcons() {
  const browser = await chromium.launch({
    executablePath: CHROME_PATH,
    headless: true,
  });

  const svgPath = path.resolve('public/icon.svg');
  const svgContent = fs.readFileSync(svgPath, 'utf-8');

  // Generate 512x512 PNG
  {
    const page = await browser.newPage({ viewport: { width: 512, height: 512, deviceScaleFactor: 1 } });
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;padding:0;overflow:hidden;background:#121213;">${svgContent}</body></html>`);
    await page.screenshot({ path: 'public/icon-512.png', omitBackground: false });
    await page.screenshot({ path: 'public/icon-512-maskable.png', omitBackground: false });
    await page.close();
  }

  // Generate 192x192 PNG
  {
    const page = await browser.newPage({ viewport: { width: 192, height: 192, deviceScaleFactor: 1 } });
    const scaledSvg = svgContent.replace('width="512" height="512"', 'width="192" height="192"');
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;padding:0;overflow:hidden;background:#121213;">
      <div style="width:192px;height:192px;">${scaledSvg}</div>
    </body></html>`);
    await page.screenshot({ path: 'public/icon-192.png', omitBackground: false });
    await page.close();
  }

  // Generate 180x180 Apple Touch Icon (iOS Add to Home Screen)
  {
    const page = await browser.newPage({ viewport: { width: 180, height: 180, deviceScaleFactor: 1 } });
    const scaledSvg = svgContent.replace('width="512" height="512"', 'width="180" height="180"');
    await page.setContent(`<!DOCTYPE html><html><body style="margin:0;padding:0;overflow:hidden;background:#121213;">
      <div style="width:180px;height:180px;">${scaledSvg}</div>
    </body></html>`);
    await page.screenshot({ path: 'public/apple-touch-icon.png', omitBackground: false });
    await page.close();
  }

  await browser.close();
  console.log('✓ Successfully generated apple-touch-icon.png, icon-192.png, icon-512.png, and icon-512-maskable.png');
}

generateIcons().catch((err) => {
  console.error('Failed to generate icons:', err);
  process.exit(1);
});
