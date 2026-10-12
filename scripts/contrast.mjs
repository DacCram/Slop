/**
 * scripts/contrast.mjs
 * Computes WCAG 2.2 contrast ratios for token pairs in Option A and Option B across Light and Dark themes.
 * Validates requirements:
 *   - Primary text >= 7.0:1
 *   - Secondary text >= 4.5:1
 *   - State colours on their surfaces >= 4.5:1
 */

// Helper to convert hex to sRGB components [0, 1]
function hexToRgb(hex) {
  const cleanHex = hex.replace('#', '').trim();
  let r, g, b;
  if (cleanHex.length === 3) {
    r = parseInt(cleanHex[0] + cleanHex[0], 16) / 255;
    g = parseInt(cleanHex[1] + cleanHex[1], 16) / 255;
    b = parseInt(cleanHex[2] + cleanHex[2], 16) / 255;
  } else if (cleanHex.length === 6) {
    r = parseInt(cleanHex.slice(0, 2), 16) / 255;
    g = parseInt(cleanHex.slice(2, 4), 16) / 255;
    b = parseInt(cleanHex.slice(4, 6), 16) / 255;
  } else {
    throw new Error(`Invalid hex color: ${hex}`);
  }
  return [r, g, b];
}

// Convert sRGB channel to linear luminance component
function linearise(val) {
  return val <= 0.04045 ? val / 12.92 : Math.pow((val + 0.055) / 1.055, 2.4);
}

// Compute relative luminance L per WCAG 2.1 / 2.2
function relativeLuminance(hex) {
  const [r, g, b] = hexToRgb(hex);
  return 0.2126 * linearise(r) + 0.7152 * linearise(g) + 0.0722 * linearise(b);
}

// Calculate contrast ratio between two hex colors
export function getContrastRatio(fgHex, bgHex) {
  const l1 = relativeLuminance(fgHex);
  const l2 = relativeLuminance(bgHex);
  const lighter = Math.max(l1, l2);
  const darker = Math.min(l1, l2);
  const ratio = (lighter + 0.05) / (darker + 0.05);
  return Math.round(ratio * 100) / 100;
}

export const options = {
  optionA: {
    name: 'Option A: Warm Editorial',
    light: {
      surfaces: {
        'surface-base (Canvas)': '#f6f4ef',
        'surface-card (Card Face)': '#fcfbfa',
        'surface-elevated (Layered/Modal)': '#ede9e0',
        'surface-subtle (Recessed/Track)': '#e7e2d7',
        'surface-state-new-subtle': '#e5eef7',
        'surface-state-learning-subtle': '#f7eee0',
        'surface-state-review-subtle': '#e6f2eb',
      },
      text: {
        'text-primary': { hex: '#1c1f24', target: 7.0, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'text-secondary': { hex: '#525760', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)', 'surface-subtle (Recessed/Track)'] },
        'text-accent': { hex: '#9c3f23', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'state-new': { hex: '#245a82', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-new-subtle'] },
        'state-learning': { hex: '#875104', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-learning-subtle'] },
        'state-review': { hex: '#21633d', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-review-subtle'] },
      }
    },
    dark: {
      surfaces: {
        'surface-base (Canvas)': '#14161b',
        'surface-card (Card Face)': '#1b1e25',
        'surface-elevated (Layered/Modal)': '#232731',
        'surface-subtle (Recessed/Track)': '#2b303c',
        'surface-state-new-subtle': '#182533',
        'surface-state-learning-subtle': '#2d2417',
        'surface-state-review-subtle': '#16271e',
      },
      text: {
        'text-primary': { hex: '#ede9e1', target: 7.0, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'text-secondary': { hex: '#a1a6b0', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)', 'surface-subtle (Recessed/Track)'] },
        'text-accent': { hex: '#e8876c', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'state-new': { hex: '#7fb5de', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-new-subtle'] },
        'state-learning': { hex: '#e2a952', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-learning-subtle'] },
        'state-review': { hex: '#76c292', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-review-subtle'] },
      }
    }
  },
  optionB: {
    name: 'Option B: Crisp Modern',
    light: {
      surfaces: {
        'surface-base (Canvas)': '#f4f5f7',
        'surface-card (Card Face)': '#fcfdfe',
        'surface-elevated (Layered/Modal)': '#eaedf1',
        'surface-subtle (Recessed/Track)': '#e2e6eb',
        'surface-state-new-subtle': '#e6f0fa',
        'surface-state-learning-subtle': '#f9ede1',
        'surface-state-review-subtle': '#e6f4ed',
      },
      text: {
        'text-primary': { hex: '#16191f', target: 7.0, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'text-secondary': { hex: '#505662', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)', 'surface-subtle (Recessed/Track)'] },
        'text-accent': { hex: '#1d54c4', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'state-new': { hex: '#215c96', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-new-subtle'] },
        'state-learning': { hex: '#875104', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-learning-subtle'] },
        'state-review': { hex: '#1f663f', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-review-subtle'] },
      }
    },
    dark: {
      surfaces: {
        'surface-base (Canvas)': '#121418',
        'surface-card (Card Face)': '#191c22',
        'surface-elevated (Layered/Modal)': '#21252d',
        'surface-subtle (Recessed/Track)': '#292f39',
        'surface-state-new-subtle': '#162436',
        'surface-state-learning-subtle': '#2c2317',
        'surface-state-review-subtle': '#15271e',
      },
      text: {
        'text-primary': { hex: '#eaedf2', target: 7.0, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'text-secondary': { hex: '#9da3ae', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)', 'surface-subtle (Recessed/Track)'] },
        'text-accent': { hex: '#6398f7', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-elevated (Layered/Modal)'] },
        'state-new': { hex: '#79b2e6', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-new-subtle'] },
        'state-learning': { hex: '#e2a84e', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-learning-subtle'] },
        'state-review': { hex: '#70c290', target: 4.5, surfaces: ['surface-base (Canvas)', 'surface-card (Card Face)', 'surface-state-review-subtle'] },
      }
    }
  }
};

export function runAudit() {
  let allPass = true;
  const results = [];

  for (const [optKey, opt] of Object.entries(options)) {
    console.log(`\n======================================================`);
    console.log(`=== ${opt.name} ===`);
    console.log(`======================================================`);

    for (const theme of ['light', 'dark']) {
      console.log(`\n--- Theme: ${theme.toUpperCase()} ---`);
      const themeData = opt[theme];
      const tableRows = [];

      for (const [textToken, tokenConfig] of Object.entries(themeData.text)) {
        for (const surfaceName of tokenConfig.surfaces) {
          const surfaceHex = themeData.surfaces[surfaceName];
          if (!surfaceHex) continue;

          const ratio = getContrastRatio(tokenConfig.hex, surfaceHex);
          const pass = ratio >= tokenConfig.target;
          if (!pass) allPass = false;

          const row = {
            Option: optKey,
            Theme: theme,
            TextToken: textToken,
            TextHex: tokenConfig.hex,
            Surface: surfaceName,
            SurfaceHex: surfaceHex,
            Ratio: `${ratio}:1`,
            Target: `>= ${tokenConfig.target}:1`,
            Status: pass ? 'PASS' : 'FAIL'
          };
          results.push(row);
          tableRows.push(row);
        }
      }

      console.table(tableRows.map(r => ({
        'Token': r.TextToken,
        'Text Hex': r.TextHex,
        'Surface': r.Surface,
        'Surface Hex': r.SurfaceHex,
        'Ratio': r.Ratio,
        'Target': r.Target,
        'Status': r.Status
      })));
    }
  }

  console.log(`\nOverall Contrast Audit Result: ${allPass ? 'ALL TESTS PASSED' : 'FAILURES DETECTED'}`);
  return { allPass, results };
}

import { pathToFileURL } from 'url';

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { allPass } = runAudit();
  if (!allPass) {
    process.exit(1);
  }
}
