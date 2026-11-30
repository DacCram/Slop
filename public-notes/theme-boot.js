// Paint the saved surface colour before React boots so the iPad status-bar area never flashes
// the default parchment on dark surface modes. Loaded as a same-origin file (CSP disallows
// inline scripts).
(function () {
  try {
    var c = window.localStorage.getItem('slopnotes.theme.topBarColor');
    if (!c || !/^#[0-9a-f]{6}$/i.test(c)) return;
    var r = parseInt(c.slice(1, 3), 16);
    var g = parseInt(c.slice(3, 5), 16);
    var b = parseInt(c.slice(5, 7), 16);
    var dark = 0.2126 * r + 0.7152 * g + 0.0722 * b < 140;
    var root = document.documentElement;
    root.style.backgroundColor = c;
    root.setAttribute('data-appearance', dark ? 'dark' : 'light');
    var meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', c);
  } catch (e) {
    /* storage unavailable: keep defaults */
  }
})();
