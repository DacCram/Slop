import { chromium } from 'playwright-core';

async function main() {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true,
  });
  const page = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  console.log('Navigating to live URL...');
  await page.goto('https://recall.recall-flashcards.workers.dev/', { waitUntil: 'domcontentloaded', timeout: 15000 });
  await page.waitForTimeout(2000);

  const info = await page.evaluate(() => {
    const folderFlaps = document.querySelectorAll('.menu-folder-flap');
    const folderPeeks = document.querySelectorAll('.menu-folder-peek-card');
    const brains = document.querySelectorAll('.menu-icon-brain');
    const brainLeft = document.querySelectorAll('.menu-brain-left');
    const brainSynapses = document.querySelectorAll('.menu-brain-synapse');
    const pencils = document.querySelectorAll('.menu-icon-edit');
    return {
      folderFlaps: folderFlaps.length,
      folderPeeks: folderPeeks.length,
      brains: brains.length,
      brainLeft: brainLeft.length,
      brainSynapses: brainSynapses.length,
      pencils: pencils.length,
    };
  });

  console.log('Live inspection result:', JSON.stringify(info, null, 2));
  await browser.close();
}

main().catch(console.error);
