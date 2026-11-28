(function () {
  try {
    var root = document.documentElement;
    var isStandalone =
      (window.navigator && 'standalone' in window.navigator && window.navigator.standalone === true) ||
      (window.matchMedia && window.matchMedia('(display-mode: standalone)').matches);
    if (isStandalone) {
      root.dataset.standalone = 'true';
    }

    var SURFACES = {
      sepia: { def: 4, shades: ['#2B1810', '#5A3720', '#966037', '#C98E5B', '#EFE8D8', '#FBF5EA'] },
      brown: { def: 1, shades: ['#140E0B', '#271E18', '#5A4740', '#8E5B3D', '#D7A888', '#F1E9E6'] },
      dusk: { def: 3, shades: ['#051F20', '#0B2B26', '#163832', '#235347', '#8EB69B', '#DAF1DE'] },
      plum: { def: 2, shades: ['#1B1931', '#44174E', '#662249', '#A34054', '#ED9E59', '#E9BCB9'] },
      twilight: { def: 2, shades: ['#0B1B32', '#0D1E4C', '#26415E', '#83A6CE', '#C48CB3', '#E5C9D7'] },
      lagoon: { def: 1, shades: ['#013330', '#0B4743', '#156E6B', '#1CB5B0', '#79D7D4', '#F8FCFF'] },
      aubergine: { def: 1, shades: ['#2C1D3B', '#482B61', '#63356C', '#A88D9C', '#C4AFBA', '#FBF7CC'] },
      fuchsia: { def: 2, shades: ['#1B0A18', '#34112E', '#57194B', '#86256D', '#E8B4DA', '#FDF2FA'] },
      nord: { def: 1, shades: ['#0F172A', '#1C2331', '#2E3B52', '#4C5F7A', '#A3B8CC', '#ECEFF4'] },
      dark: { def: 1, shades: ['#090C12', '#11151E', '#1E2433', '#333C4D', '#D8DFE9', '#F4F6FA'] },
      oled: { def: 1, shades: ['#000000', '#050608', '#101218', '#1D212B', '#C9D0DB', '#F1F4F8'] }
    };

    var savedMode = localStorage.getItem('recall.theme.mode') || localStorage.getItem('recall.theme');
    var mode = 'system';
    if (savedMode === 'light') {
      mode = 'sepia';
    } else if (savedMode === 'apricot') {
      mode = 'brown';
    } else if (savedMode && (SURFACES[savedMode] || savedMode === 'system')) {
      mode = savedMode;
    }

    var savedPreset = localStorage.getItem('recall.theme.preset');
    var preset = 'editorial';
    if (savedPreset === 'amber') {
      preset = 'apricot';
    } else if (
      savedPreset === 'editorial' ||
      savedPreset === 'emerald' ||
      savedPreset === 'indigo' ||
      savedPreset === 'cyan' ||
      savedPreset === 'apricot' ||
      savedPreset === 'rose' ||
      savedPreset === 'monochrome'
    ) {
      preset = savedPreset;
    }

    var savedFont = localStorage.getItem('recall.theme.fontMode');
    var fontMode =
      savedFont === 'brutalist-mono' || savedFont === 'sans' || savedFont === 'mono' || savedFont === 'default'
        ? savedFont
        : 'sans';

    function hexToRgb(hex) {
      var clean = String(hex).replace('#', '').trim();
      var full =
        clean.length === 3
          ? clean
              .split('')
              .map(function (ch) {
                return ch + ch;
              })
              .join('')
          : (clean + '000000').slice(0, 6);
      var num = parseInt(full, 16);
      if (isNaN(num)) return { r: 0, g: 0, b: 0 };
      return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
    }
    function rgbToHex(r, g, b) {
      var clamp = function (v) {
        return Math.max(0, Math.min(255, Math.round(v)));
      };
      return (
        '#' +
        [clamp(r), clamp(g), clamp(b)]
          .map(function (v) {
            return v.toString(16).padStart(2, '0');
          })
          .join('')
      );
    }
    function mixHex(aHex, bHex, t) {
      var a = hexToRgb(aHex);
      var b = hexToRgb(bHex);
      var k = Math.max(0, Math.min(1, t));
      return rgbToHex(a.r + (b.r - a.r) * k, a.g + (b.g - a.g) * k, a.b + (b.b - a.b) * k);
    }
    function rgbaStr(hex, alpha) {
      var c = hexToRgb(hex);
      var a = Math.max(0, Math.min(1, alpha));
      return 'rgba(' + c.r + ', ' + c.g + ', ' + c.b + ', ' + a + ')';
    }
    function luminance(hex) {
      var c = hexToRgb(hex);
      var lin = function (v) {
        var s = v / 255;
        return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
      };
      return 0.2126 * lin(c.r) + 0.7152 * lin(c.g) + 0.0722 * lin(c.b);
    }
    function contrast(a, b) {
      var l1 = luminance(a);
      var l2 = luminance(b);
      return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
    }
    function ensureMin(pref, target, bgs, minRatio) {
      var worst = function (ink) {
        var m = Infinity;
        for (var i = 0; i < bgs.length; i++) {
          var r = contrast(ink, bgs[i]);
          if (r < m) m = r;
        }
        return m;
      };
      if (worst(pref) >= minRatio) return pref;
      for (var step = 1; step <= 40; step++) {
        var cand = mixHex(pref, target, step / 40);
        if (worst(cand) >= minRatio) return cand;
      }
      return target;
    }

    function computeSurfaceTokens(baseHex) {
      var darkAnchor = '#080b0e';
      var whiteC = contrast('#ffffff', baseHex);
      var blackC = contrast(darkAnchor, baseHex);
      var darkFlag = whiteC >= blackC;
      var baseLum = luminance(baseHex);

      function computeStateSubtle(stateHex, cardHex, elevatedHex) {
        var previewOnBase = mixHex(baseHex, stateHex, 0.16);
        var previewOnCard = mixHex(cardHex, stateHex, 0.16);
        if (contrast(stateHex, previewOnBase) >= 4.5 && contrast(stateHex, previewOnCard) >= 4.5) {
          return rgbaStr(stateHex, 0.16);
        }
        return darkFlag
          ? ensureMin(mixHex(cardHex, '#000000', 0.22), '#000000', [stateHex], 4.5)
          : ensureMin(mixHex(elevatedHex, stateHex, 0.12), '#ffffff', [stateHex], 4.5);
      }

      if (darkFlag) {
        var stepCard =
          baseHex.toLowerCase() === '#000000'
            ? 0.065
            : baseLum > 0.14
              ? 0.012
              : baseLum > 0.10
                ? 0.025
                : baseLum > 0.05
                  ? 0.045
                  : 0.075;
        var stepElev = baseLum > 0.14 ? 0.012 : baseLum > 0.10 ? 0.022 : baseLum > 0.05 ? 0.038 : 0.055;
        var stepSubtle = baseLum > 0.14 ? 0.012 : baseLum > 0.10 ? 0.022 : baseLum > 0.05 ? 0.035 : 0.045;

        var cardHex = mixHex(baseHex, '#ffffff', stepCard);
        var elevatedHex = mixHex(cardHex, '#ffffff', stepElev);
        var subtleHex = mixHex(elevatedHex, '#ffffff', stepSubtle);
        var cardTop = mixHex(cardHex, '#ffffff', 0.02);
        var cardBot = mixHex(cardHex, '#000000', 0.06);
        var hoverTop = mixHex(elevatedHex, '#ffffff', 0.03);
        var effectivePanelTop = mixHex(mixHex(baseHex, cardTop, 0.94), '#ffffff', 0.035);

        var textPrimary = ensureMin(
          mixHex(baseHex, '#ffffff', 0.96),
          '#ffffff',
          [baseHex, cardHex, elevatedHex, subtleHex, effectivePanelTop],
          5.2
        );
        var textSecondary = ensureMin(
          mixHex(baseHex, '#ffffff', 0.8),
          '#ffffff',
          [baseHex, cardHex, elevatedHex, subtleHex],
          4.75
        );
        textSecondary = ensureMin(textSecondary, '#ffffff', [effectivePanelTop], 4.5);
        var textTertiary = ensureMin(mixHex(baseHex, '#ffffff', 0.64), '#ffffff', [baseHex, cardHex], 4.5);
        textTertiary = ensureMin(textTertiary, '#ffffff', [elevatedHex, subtleHex], 4.35);
        textTertiary = ensureMin(textTertiary, '#ffffff', [effectivePanelTop], 4.2);

        var stateNew = ensureMin('#7cc4fa', '#ffffff', [baseHex, cardHex], 4.5);
        var stateLearning = ensureMin('#f4b956', '#ffffff', [baseHex, cardHex], 4.5);
        var stateReview = ensureMin('#6ee7b7', '#ffffff', [baseHex, cardHex], 4.5);

        return {
          baseHex: baseHex,
          cardHex: cardHex,
          elevatedHex: elevatedHex,
          subtleHex: subtleHex,
          insetCss: rgbaStr(mixHex(baseHex, '#000000', 0.35), 0.56),
          glassCss: rgbaStr(cardHex, 0.96),
          glassBorderCss: 'rgba(255, 255, 255, 0.16)',
          textPrimary: textPrimary,
          textSecondary: textSecondary,
          textTertiary: textTertiary,
          borderSubtle: 'rgba(255, 255, 255, 0.15)',
          borderStrong: 'rgba(255, 255, 255, 0.25)',
          panelGradient:
            'linear-gradient(135deg, rgba(255, 255, 255, 0.035) 0%, rgba(255, 255, 255, 0.01) 48%, rgba(255, 255, 255, 0) 100%), linear-gradient(165deg, ' +
            rgbaStr(cardTop, 0.94) +
            ' 0%, ' +
            rgbaStr(cardHex, 0.96) +
            ' 55%, ' +
            cardBot +
            ' 100%)',
          panelGradientHover:
            'linear-gradient(135deg, rgba(255, 255, 255, 0.05) 0%, rgba(255, 255, 255, 0.015) 48%, rgba(255, 255, 255, 0) 100%), linear-gradient(165deg, ' +
            rgbaStr(hoverTop, 0.96) +
            ' 0%, ' +
            elevatedHex +
            ' 55%, ' +
            cardHex +
            ' 100%)',
          panelBorder: 'rgba(255, 255, 255, 0.16)',
          panelBorderTop: 'rgba(255, 255, 255, 0.24)',
          panelBorderLeft: 'rgba(255, 255, 255, 0.18)',
          panelShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.16), 0 12px 30px -8px rgba(0, 0, 0, 0.48)',
          panelShadowHover:
            'inset 0 1px 0 0 rgba(255, 255, 255, 0.24), inset 0 0 22px rgba(255, 255, 255, 0.03), 0 16px 38px -8px rgba(0, 0, 0, 0.58)',
          stateNew: stateNew,
          stateNewSubtle: computeStateSubtle(stateNew, cardHex, elevatedHex),
          stateLearning: stateLearning,
          stateLearningSubtle: computeStateSubtle(stateLearning, cardHex, elevatedHex),
          stateReview: stateReview,
          stateReviewSubtle: computeStateSubtle(stateReview, cardHex, elevatedHex)
        };
      }

      var cardHexL = baseLum >= 0.72 ? mixHex(baseHex, '#ffffff', 0.56) : mixHex(baseHex, '#ffffff', 0.44);
      var elevatedHexL = mixHex(baseHex, '#ffffff', 0.68);
      var subtleHexL = baseLum >= 0.72 ? mixHex(baseHex, darkAnchor, 0.08) : mixHex(baseHex, '#ffffff', 0.56);
      var tintedInk = mixHex(baseHex, '#080b0e', 0.91);

      var textPrimaryL = ensureMin(tintedInk, '#080b0e', [baseHex, cardHexL, elevatedHexL, subtleHexL], 6.0);
      var textSecondaryL = ensureMin(
        mixHex(baseHex, '#080b0e', 0.76),
        '#080b0e',
        [baseHex, cardHexL, elevatedHexL, subtleHexL],
        4.85
      );
      var textTertiaryL = ensureMin(
        mixHex(baseHex, '#080b0e', 0.62),
        '#080b0e',
        [baseHex, cardHexL, elevatedHexL, subtleHexL],
        4.5
      );

      var stateNewL = ensureMin('#0c4a6e', '#080b0e', [baseHex, cardHexL], 4.5);
      var stateLearningL = ensureMin('#7c2d12', '#080b0e', [baseHex, cardHexL], 4.5);
      var stateReviewL = ensureMin('#065f46', '#080b0e', [baseHex, cardHexL], 4.5);

      var borderTint = rgbaStr(mixHex(baseHex, '#000000', 0.65), 0.16);
      var cardTopL = mixHex(cardHexL, '#ffffff', 0.35);
      var cardBotL = mixHex(cardHexL, baseHex, 0.2);

      return {
        baseHex: baseHex,
        cardHex: cardHexL,
        elevatedHex: elevatedHexL,
        subtleHex: subtleHexL,
        insetCss: rgbaStr(mixHex(baseHex, '#000000', 0.55), 0.075),
        glassCss: rgbaStr(cardHexL, 0.96),
        glassBorderCss: borderTint,
        textPrimary: textPrimaryL,
        textSecondary: textSecondaryL,
        textTertiary: textTertiaryL,
        borderSubtle: borderTint,
        borderStrong: rgbaStr(mixHex(baseHex, '#000000', 0.65), 0.24),
        panelGradient:
          'linear-gradient(135deg, rgba(255, 255, 255, 0.65) 0%, rgba(255, 255, 255, 0.16) 48%, rgba(255, 255, 255, 0) 100%), linear-gradient(180deg, ' +
          rgbaStr(cardTopL, 0.99) +
          ' 0%, ' +
          cardBotL +
          ' 100%)',
        panelGradientHover:
          'linear-gradient(135deg, rgba(255, 255, 255, 0.75) 0%, rgba(255, 255, 255, 0.22) 48%, rgba(255, 255, 255, 0) 100%), linear-gradient(180deg, #ffffff 0%, ' +
          cardHexL +
          ' 100%)',
        panelBorder: borderTint,
        panelBorderTop: 'rgba(255, 255, 255, 0.92)',
        panelBorderLeft: 'rgba(255, 255, 255, 0.75)',
        panelShadow: 'inset 0 1px 0 0 rgba(255, 255, 255, 0.90), 0 8px 22px -6px rgba(15, 23, 42, 0.10)',
        panelShadowHover:
          'inset 0 1px 0 0 rgba(255, 255, 255, 0.96), inset 0 0 24px rgba(255, 255, 255, 0.40), 0 12px 30px -6px rgba(15, 23, 42, 0.14)',
        stateNew: stateNewL,
        stateNewSubtle: computeStateSubtle(stateNewL, cardHexL, elevatedHexL),
        stateLearning: stateLearningL,
        stateLearningSubtle: computeStateSubtle(stateLearningL, cardHexL, elevatedHexL),
        stateReview: stateReviewL,
        stateReviewSubtle: computeStateSubtle(stateReviewL, cardHexL, elevatedHexL)
      };
    }

    var isDark = true;
    var bgColor = '#11151e';
    var shadeIdx = 0;
    var toneInfo = SURFACES[mode];

    if (toneInfo) {
      shadeIdx = toneInfo.def;
      try {
        var rawShade = localStorage.getItem('recall.theme.shade');
        if (rawShade) {
          var map = JSON.parse(rawShade);
          if (map && typeof map[mode] === 'number' && map[mode] >= 0 && map[mode] < toneInfo.shades.length) {
            shadeIdx = map[mode];
          }
        }
      } catch (e) {}
      bgColor = toneInfo.shades[shadeIdx] || toneInfo.shades[toneInfo.def];
      isDark = contrast('#ffffff', bgColor) >= contrast('#080b0e', bgColor);
    } else {
      var mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
      isDark = mq ? mq.matches : true;
      bgColor = isDark ? '#11151e' : '#efe8d8';
    }

    root.setAttribute('data-mode', isDark ? 'dark' : 'light');
    root.setAttribute('data-theme', preset);
    root.setAttribute('data-theme-setting', mode);
    var tokens = computeSurfaceTokens(bgColor);
    if (toneInfo) {
      if (mode !== 'dark') {
        root.setAttribute('data-tone', mode);
      } else {
        root.removeAttribute('data-tone');
      }
      root.setAttribute('data-shade-index', String(shadeIdx));
      root.style.setProperty('--surface-base', tokens.baseHex);
      root.style.setProperty('--bg-base', tokens.baseHex);
      root.style.setProperty('--surface-card', tokens.cardHex);
      root.style.setProperty('--surface-elevated', tokens.elevatedHex);
      root.style.setProperty('--surface-subtle', tokens.subtleHex);
      root.style.setProperty('--surface-inset', tokens.insetCss);
      root.style.setProperty('--surface-glass', tokens.glassCss);
      root.style.setProperty('--surface-glass-border', tokens.glassBorderCss);
      root.style.setProperty('--text-primary', tokens.textPrimary);
      root.style.setProperty('--text-secondary', tokens.textSecondary);
      root.style.setProperty('--text-tertiary', tokens.textTertiary);
      root.style.setProperty('--text-muted', tokens.textSecondary);
      root.style.setProperty('--border-subtle', tokens.borderSubtle);
      root.style.setProperty('--border-strong', tokens.borderStrong);
      root.style.setProperty('--bg-app', tokens.baseHex);
      root.style.setProperty('--bg-surface', tokens.cardHex);
      root.style.setProperty('--bg-surface-hover', tokens.elevatedHex);
      root.style.setProperty('--bg-sidebar', tokens.baseHex);
      root.style.setProperty('--surface-panel-gradient', tokens.panelGradient);
      root.style.setProperty('--surface-panel-gradient-hover', tokens.panelGradientHover);
      root.style.setProperty('--surface-panel-border', tokens.panelBorder);
      root.style.setProperty('--surface-panel-border-top', tokens.panelBorderTop);
      root.style.setProperty('--surface-panel-border-left', tokens.panelBorderLeft);
      root.style.setProperty('--surface-panel-shadow', tokens.panelShadow);
      root.style.setProperty('--surface-panel-shadow-hover', tokens.panelShadowHover);
      root.style.setProperty('--state-new', tokens.stateNew);
      root.style.setProperty('--state-new-subtle', tokens.stateNewSubtle);
      root.style.setProperty('--state-learning', tokens.stateLearning);
      root.style.setProperty('--state-learning-subtle', tokens.stateLearningSubtle);
      root.style.setProperty('--state-review', tokens.stateReview);
      root.style.setProperty('--state-review-subtle', tokens.stateReviewSubtle);
    } else {
      root.removeAttribute('data-tone');
      root.removeAttribute('data-shade-index');
    }

    root.classList.toggle('dark', isDark);
    root.classList.toggle('theme-sepia', !isDark);

    var accentBgs = [bgColor, tokens.cardHex];
    function pickFg(accentHex, preferredDark) {
      var darkInk = preferredDark || '#0d1117';
      return contrast('#ffffff', accentHex) >= contrast(darkInk, accentHex) ? '#ffffff' : darkInk;
    }
    function buildAdaptiveAccent(preferred, preferredDarkFg) {
      var acc = ensureMin(preferred, isDark ? '#ffffff' : '#0b0e14', accentBgs, 4.5);
      var hov = isDark ? mixHex(acc, '#ffffff', 0.14) : mixHex(acc, '#000000', 0.18);
      return {
        accent: acc,
        hover: hov,
        subtle: rgbaStr(acc, isDark ? 0.16 : 0.13),
        glow: rgbaStr(acc, isDark ? 0.34 : 0.28),
        fg: pickFg(acc, preferredDarkFg)
      };
    }

    var accents;
    if (preset === 'emerald') {
      accents = buildAdaptiveAccent(isDark ? '#34d399' : '#047857');
    } else if (preset === 'indigo') {
      accents = buildAdaptiveAccent(isDark ? '#818cf8' : '#4338ca');
    } else if (preset === 'cyan') {
      accents = buildAdaptiveAccent(isDark ? '#38bdf8' : '#0369a1');
    } else if (preset === 'apricot') {
      if (isDark && mode === 'brown') {
        accents = { accent: '#dec1b1', hover: '#ebd2c4', subtle: 'rgba(222, 193, 177, 0.18)', glow: 'rgba(222, 193, 177, 0.35)', fg: '#271e18' };
      } else {
        accents = buildAdaptiveAccent(isDark ? '#f59e0b' : '#9a431f');
      }
    } else if (preset === 'rose') {
      accents = buildAdaptiveAccent(isDark ? '#fb7185' : '#be123c');
    } else if (preset === 'monochrome') {
      accents = buildAdaptiveAccent(isDark ? '#e4e4e7' : '#18181b', '#0a0c10');
    } else if (isDark) {
      accents = {
        accent: mode === 'dusk' ? '#f3f4f2' : '#ffffff',
        hover: mode === 'dusk' ? '#ffffff' : '#f5ece5',
        subtle: 'rgba(255, 255, 255, 0.14)',
        glow: 'rgba(255, 255, 255, 0.28)',
        fg: mode === 'dusk' ? '#1b201e' : mode === 'brown' ? '#271e18' : '#0a0c10'
      };
    } else {
      var darkInkAcc = ensureMin(mode !== 'sepia' ? mixHex(bgColor, '#080b0e', 0.86) : '#2c2218', '#080b0e', accentBgs, 6.0);
      accents = {
        accent: darkInkAcc,
        hover: mixHex(darkInkAcc, '#000000', 0.25),
        subtle: rgbaStr(darkInkAcc, 0.1),
        glow: rgbaStr(darkInkAcc, 0.2),
        fg: pickFg(darkInkAcc)
      };
    }

    root.style.setProperty('--accent', accents.accent);
    root.style.setProperty('--accent-primary', accents.accent);
    root.style.setProperty('--accent-hover', accents.hover);
    root.style.setProperty('--accent-subtle', accents.subtle);
    root.style.setProperty('--accent-glow', accents.glow);
    root.style.setProperty('--accent-foreground', accents.fg);
    root.style.setProperty('--accent-fg', accents.fg);
    root.style.setProperty('--on-accent', accents.fg);

    root.style.colorScheme = isDark ? 'dark' : 'light';
    root.style.backgroundColor = bgColor;

    root.setAttribute('data-font-mode', fontMode);
    if (fontMode === 'default') {
      root.style.setProperty('--font-card', 'var(--font-serif)');
      root.style.setProperty('--font-ui', 'var(--font-serif)');
    } else if (fontMode === 'mono') {
      root.style.setProperty('--font-card', 'var(--font-mono)');
      root.style.setProperty('--font-ui', 'var(--font-mono)');
    } else if (fontMode === 'brutalist-mono') {
      root.style.setProperty('--font-card', 'var(--font-brutalist-mono)');
      root.style.setProperty('--font-ui', 'var(--font-brutalist-mono)');
    } else {
      root.style.setProperty('--font-card', 'var(--font-sans)');
      root.style.setProperty('--font-ui', 'var(--font-sans)');
    }

    var savedDensity = localStorage.getItem('recall.density');
    if (savedDensity === 'compact' || savedDensity === 'comfortable') {
      root.setAttribute('data-density', savedDensity);
    } else if (!root.getAttribute('data-density')) {
      root.setAttribute('data-density', 'comfortable');
    }

    var metaThemes = document.querySelectorAll('meta[name="theme-color"]');
    metaThemes.forEach(function (m) {
      m.setAttribute('content', bgColor.toLowerCase());
    });

    if (document.body) {
      document.body.style.backgroundColor = bgColor;
      document.body.style.colorScheme = isDark ? 'dark' : 'light';
    } else {
      document.addEventListener(
        'DOMContentLoaded',
        function () {
          if (document.body && !document.body.style.backgroundColor) {
            document.body.style.backgroundColor = bgColor;
            document.body.style.colorScheme = isDark ? 'dark' : 'light';
          }
        },
        { once: true }
      );
    }
  } catch (e) {}
})();
