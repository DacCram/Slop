import { chromium } from 'playwright-core';
import fs from 'fs';

(async () => {
  const browser = await chromium.launch({
    executablePath: 'C:/Program Files/Google/Chrome/Application/chrome.exe',
    headless: true
  });
  const context = await browser.newContext();
  const page = await context.newPage();

  const html = `
<!DOCTYPE html>
<html>
<head>
<style>
  body {
    background: #11151e;
    color: #f3f4f2;
    font-family: sans-serif;
    padding: 30px;
    display: flex;
    flex-direction: column;
    gap: 30px;
  }
  .row {
    display: flex;
    gap: 40px;
    align-items: center;
  }
  .box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 10px;
  }
  .icon-40 {
    width: 48px;
    height: 48px;
  }
  svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
</head>
<body>
  <h2>Model A: Front Pocket Tilts Down/Open + Card Slides Up</h2>
  <div class="row">
    <div class="box">
      <span>Resting (0%)</span>
      <div class="icon-40">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
          <path d="M2 10h20v8a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-8Z" fill="#11151e" stroke="currentColor" stroke-width="2" />
        </svg>
      </div>
    </div>

    <div class="box">
      <span>Mid (50%)</span>
      <div class="icon-40">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
          <g transform="translate(0, -2.5)">
            <rect x="7" y="9" width="10" height="7" rx="1.5" fill="#181d27" stroke="currentColor" stroke-width="1.5" />
            <line x1="9.5" y1="11.5" x2="14.5" y2="11.5" stroke-width="1.2" />
          </g>
          <path d="M2 11h20l-1 7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2l-1-7Z" fill="#11151e" stroke="currentColor" stroke-width="2" />
        </svg>
      </div>
    </div>

    <div class="box">
      <span>Settled (100%)</span>
      <div class="icon-40">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <path d="M4 20h16a2 2 0 0 0 2-2V8a2 2 0 0 0-2-2h-7.9a2 2 0 0 1-1.69-.9L9.6 3.9A2 2 0 0 0 7.93 3H4a2 2 0 0 0-2 2v13a2 2 0 0 0 2 2Z" />
          <g transform="translate(0, -5)">
            <rect x="7" y="9" width="10" height="7" rx="1.5" fill="#181d27" stroke="currentColor" stroke-width="1.5" />
            <line x1="9.5" y1="11.5" x2="14.5" y2="11.5" stroke-width="1.2" />
            <line x1="9.5" y1="13.5" x2="13" y2="13.5" stroke-width="1.2" />
          </g>
          <path d="M2 12.5h20l-1.5 6a2 2 0 0 1-1.95 1.5H5.45a2 2 0 0 1-1.95-1.5L2 12.5Z" fill="#11151e" stroke="currentColor" stroke-width="2" />
        </svg>
      </div>
    </div>
  </div>

  <h2>Model B: Top Lid Hinges UP on Left Hinge + Card Slides Up</h2>
  <div class="row">
    <div class="box">
      <span>Resting (0%)</span>
      <div class="icon-40">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="9" width="18" height="11" rx="2" stroke="currentColor" stroke-width="2" />
          <path d="M3 9V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="2" />
        </svg>
      </div>
    </div>

    <div class="box">
      <span>Mid (50%)</span>
      <div class="icon-40">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="9" width="18" height="11" rx="2" stroke="currentColor" stroke-width="2" />
          <g transform="translate(0, -3)">
            <rect x="6.5" y="8" width="11" height="8" rx="1.5" fill="#181d27" stroke="currentColor" stroke-width="1.5" />
            <line x1="9" y1="11" x2="15" y2="11" stroke-width="1.2" />
          </g>
          <path d="M3 11h18v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7Z" fill="#11151e" stroke="currentColor" stroke-width="2" />
          <g transform="rotate(-15 3 9)">
            <path d="M3 9V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="2" />
          </g>
        </svg>
      </div>
    </div>

    <div class="box">
      <span>Settled (100%)</span>
      <div class="icon-40">
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">
          <rect x="3" y="9" width="18" height="11" rx="2" stroke="currentColor" stroke-width="2" />
          <g transform="translate(0, -5.5)">
            <rect x="6.5" y="8" width="11" height="8" rx="1.5" fill="#181d27" stroke="currentColor" stroke-width="1.5" />
            <line x1="9" y1="11" x2="15" y2="11" stroke-width="1.2" />
            <line x1="9" y1="13.5" x2="13" y2="13.5" stroke-width="1.2" />
          </g>
          <path d="M3 11h18v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-7Z" fill="#11151e" stroke="currentColor" stroke-width="2" />
          <g transform="rotate(-30 3 9)">
            <path d="M3 9V6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1" stroke="currentColor" stroke-width="2" />
          </g>
        </svg>
      </div>
    </div>
  </div>
</body>
</html>
  `;

  await page.setContent(html);
  await page.screenshot({ path: 'scripts/folder-models.png' });
  console.log('Saved scripts/folder-models.png');
  await browser.close();
})();
