import { chromium } from 'playwright-core';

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
    gap: 40px;
    align-items: center;
  }
  .box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
  }
  .logo-wrap {
    width: 64px;
    height: 64px;
  }
  svg {
    width: 100%;
    height: 100%;
    overflow: visible;
  }
</style>
</head>
<body>
  <div class="box">
    <span>Resting Logo (64px)</span>
    <div class="logo-wrap">
      <svg viewBox="0 0 32 32" fill="none">
        <defs>
          <linearGradient id="g-back" x1="4" y1="6" x2="24" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.85" />
            <stop offset="100%" stop-color="#06b6d4" stop-opacity="0.55" />
          </linearGradient>
          <linearGradient id="g-front" x1="8" y1="4" x2="28" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#818cf8" stop-opacity="0.95" />
            <stop offset="50%" stop-color="#6366f1" stop-opacity="0.9" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.85" />
          </linearGradient>
          <linearGradient id="g-spec" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.75" />
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.15" />
          </linearGradient>
        </defs>
        <!-- Back Card Resting -->
        <g transform="rotate(-9 13 25)">
          <rect x="5" y="7" width="16" height="20" rx="5" fill="url(#g-back)" stroke="url(#g-spec)" stroke-width="1" />
          <line x1="8.5" y1="12" x2="17.5" y2="12" stroke="#ffffff" stroke-opacity="0.3" stroke-width="1" stroke-linecap="round" />
          <line x1="8.5" y1="15" x2="14.5" y2="15" stroke="#ffffff" stroke-opacity="0.2" stroke-width="1" stroke-linecap="round" />
        </g>
        <!-- Front Card Resting -->
        <g transform="rotate(7 19 23)">
          <rect x="11" y="5" width="16" height="20" rx="5" fill="url(#g-front)" stroke="url(#g-spec)" stroke-width="1" />
          <line x1="14.5" y1="10" x2="23.5" y2="10" stroke="#ffffff" stroke-opacity="0.75" stroke-width="1.2" stroke-linecap="round" />
          <line x1="14.5" y1="13.5" x2="20.5" y2="13.5" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1" stroke-linecap="round" />
        </g>
        <circle cx="15.5" cy="15.5" r="1.75" fill="#ffffff" />
        <circle cx="15.5" cy="15.5" r="3.5" fill="#ffffff" fill-opacity="0.25" />
      </svg>
    </div>
  </div>

  <div class="box">
    <span>Fanned Logo on Hover/Focus (64px)</span>
    <div class="logo-wrap">
      <svg viewBox="0 0 32 32" fill="none">
        <defs>
          <linearGradient id="g-back2" x1="4" y1="6" x2="24" y2="28" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#4f46e5" stop-opacity="0.85" />
            <stop offset="100%" stop-color="#06b6d4" stop-opacity="0.55" />
          </linearGradient>
          <linearGradient id="g-front2" x1="8" y1="4" x2="28" y2="26" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stop-color="#818cf8" stop-opacity="0.95" />
            <stop offset="50%" stop-color="#6366f1" stop-opacity="0.9" />
            <stop offset="100%" stop-color="#38bdf8" stop-opacity="0.85" />
          </linearGradient>
          <linearGradient id="g-spec2" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="#ffffff" stop-opacity="0.75" />
            <stop offset="100%" stop-color="#ffffff" stop-opacity="0.15" />
          </linearGradient>
        </defs>
        <!-- Back Card Fanned -->
        <g transform="rotate(-24 13 25) translate(-2, -1)">
          <rect x="5" y="7" width="16" height="20" rx="5" fill="url(#g-back2)" stroke="url(#g-spec2)" stroke-width="1" />
          <line x1="8.5" y1="12" x2="17.5" y2="12" stroke="#ffffff" stroke-opacity="0.3" stroke-width="1" stroke-linecap="round" />
          <line x1="8.5" y1="15" x2="14.5" y2="15" stroke="#ffffff" stroke-opacity="0.2" stroke-width="1" stroke-linecap="round" />
        </g>
        <!-- Front Card Fanned -->
        <g transform="rotate(22 19 23) translate(2, -1)">
          <rect x="11" y="5" width="16" height="20" rx="5" fill="url(#g-front2)" stroke="url(#g-spec2)" stroke-width="1" />
          <line x1="14.5" y1="10" x2="23.5" y2="10" stroke="#ffffff" stroke-opacity="0.75" stroke-width="1.2" stroke-linecap="round" />
          <line x1="14.5" y1="13.5" x2="20.5" y2="13.5" stroke="#ffffff" stroke-opacity="0.45" stroke-width="1" stroke-linecap="round" />
        </g>
        <circle cx="15.5" cy="15.5" r="2.2" fill="#ffffff" />
        <circle cx="15.5" cy="15.5" r="4.5" fill="#ffffff" fill-opacity="0.35" />
      </svg>
    </div>
  </div>
</body>
</html>
  `;

  await page.setContent(html);
  await page.screenshot({ path: 'scripts/logo-fan.png' });
  console.log('Saved scripts/logo-fan.png');
  await browser.close();
})();
