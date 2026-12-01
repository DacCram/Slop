// @vitest-environment jsdom
// Class contract for the global notes CSS (C4). Other modules and the editor/app shell rely on
// these classes and variables existing with this behaviour, so a refactor that drops one, or
// lets a hover lift leak onto touch screens again, fails here instead of on an iPad.
import fs from 'node:fs';
import path from 'node:path';
import postcss, { type AtRule, type ChildNode, type Container, type Root, type Rule } from 'postcss';
import { describe, expect, it } from 'vitest';

const NOTES_DIR = path.resolve(process.cwd(), 'src/notes');

function parseCss(rel: string): Root {
  return postcss.parse(fs.readFileSync(path.join(NOTES_DIR, rel), 'utf8'), { from: rel });
}

const notesCss = parseCss('notes.css');
const deskCss = parseCss('motion/deskSurfaces.css');
const surfaceCss = parseCss('motion/surfaceMotion.css');

function mediaAncestors(node: ChildNode): string[] {
  const out: string[] = [];
  let parent: Container | undefined = node.parent as Container | undefined;
  while (parent && parent.type !== 'root') {
    if (parent.type === 'atrule' && (parent as AtRule).name === 'media') {
      out.push((parent as AtRule).params.replace(/\s+/g, ' ').trim());
    }
    parent = parent.parent as Container | undefined;
  }
  return out;
}

function normalizeSelector(sel: string): string {
  return sel.replace(/\s+/g, ' ').replace(/"/g, "'").trim();
}

/** Rules whose selector list contains `selector` exactly (whitespace-normalised). */
function rulesFor(root: Root, selector: string): Rule[] {
  const want = normalizeSelector(selector);
  const found: Rule[] = [];
  root.walkRules((rule) => {
    if (rule.parent?.type === 'atrule' && (rule.parent as AtRule).name === 'keyframes') return;
    if (rule.selectors.map(normalizeSelector).includes(want)) found.push(rule);
  });
  return found;
}

/** Last declared value of `prop` in `rule`, whitespace-normalised, with ` !important` kept
 *  (postcss strips it from `value` into `important`). */
function decl(rule: Rule, prop: string): string | undefined {
  let value: string | undefined;
  rule.walkDecls(prop, (d) => {
    value = d.value.replace(/\s+/g, ' ').trim() + (d.important ? ' !important' : '');
  });
  return value;
}

const isHoverGated = (media: string[]) => media.some((m) => /\(hover:\s*hover\)/.test(m));

describe('notes.css / deskSurfaces.css class contract', () => {
  it('gates every :hover rule behind @media (hover: hover) so taps never stick', () => {
    const offenders: string[] = [];
    for (const [name, root] of [
      ['notes.css', notesCss],
      ['deskSurfaces.css', deskCss],
    ] as const) {
      root.walkRules((rule) => {
        if (!rule.selector.includes(':hover')) return;
        if (!isHoverGated(mediaAncestors(rule))) offenders.push(`${name}: ${rule.selector}`);
      });
    }
    expect(offenders).toEqual([]);

    for (const sel of [
      '.lg-orb:hover:not(:disabled)',
      '.lg-vessel:hover',
      '.sn-folio:hover',
      '.sn-btn-primary:hover:not(:disabled)',
      '.sn-btn-secondary:hover:not(:disabled)',
      '.sn-btn-ghost:hover:not(:disabled)',
    ]) {
      const rules = rulesFor(notesCss, sel);
      expect(rules, sel).toHaveLength(1);
      expect(isHoverGated(mediaAncestors(rules[0])), sel).toBe(true);
    }
    const folioRaise = rulesFor(deskCss, '.sn-folio:hover');
    expect(folioRaise).toHaveLength(1);
    expect(isHoverGated(mediaAncestors(folioRaise[0]))).toBe(true);
    expect(decl(folioRaise[0], 'z-index')).toBe('4');
  });

  it('keeps press (:active) and keyboard focus states ungated', () => {
    for (const sel of [
      '.lg-orb:active:not(:disabled)',
      '.sn-btn-primary:active:not(:disabled)',
      '.sn-btn-secondary:active:not(:disabled)',
      '.sn-btn-ghost:active:not(:disabled)',
    ]) {
      const rules = rulesFor(notesCss, sel);
      expect(rules, sel).toHaveLength(1);
      expect(mediaAncestors(rules[0]), sel).toEqual([]);
    }
    const focus = rulesFor(deskCss, '.sn-folio:focus-within');
    expect(focus).toHaveLength(1);
    expect(mediaAncestors(focus[0])).toEqual([]);
    expect(decl(focus[0], 'z-index')).toBe('4');
  });

  it('turns off the grey tap highlight on html', () => {
    const html = rulesFor(notesCss, 'html').find((r) => decl(r, '-webkit-tap-highlight-color'));
    expect(html).toBeDefined();
    expect(decl(html!, '-webkit-tap-highlight-color')).toBe('transparent');
  });

  it('derives every floating top offset from --sn-float-top (tab and standalone)', () => {
    const roots = rulesFor(notesCss, ':root').filter((r) => decl(r, '--sn-float-top'));
    const plain = roots.find((r) => mediaAncestors(r).length === 0);
    const standalone = roots.find((r) =>
      mediaAncestors(r).some((m) => /display-mode:\s*standalone/.test(m)),
    );
    expect(decl(plain!, '--sn-float-top')).toContain('env(safe-area-inset-top');
    expect(decl(standalone!, '--sn-float-top')).toContain('env(safe-area-inset-top');
    expect(decl(plain!, '--sn-float-top')).not.toBe(decl(standalone!, '--sn-float-top'));

    const top = rulesFor(notesCss, '.sn-float-top');
    expect(top).toHaveLength(1);
    expect(mediaAncestors(top[0])).toEqual([]);
    expect(decl(top[0], 'top')).toBe('var(--sn-float-top)');

    const drawer = rulesFor(notesCss, '.sn-float-drawer');
    expect(drawer).toHaveLength(1);
    expect(decl(drawer[0], 'top')).toBe('calc(var(--sn-float-top) + 62px)');

    const below = rulesFor(notesCss, '.sn-float-below-top');
    expect(below).toHaveLength(1);
    expect(decl(below[0], 'top')).toBe('calc(var(--sn-float-top) + 56px)');
  });

  it('keeps the bottom-right editor stack helpers from 7dfffd3', () => {
    const stack = rulesFor(notesCss, '.sn-editor-br-stack');
    expect(stack).toHaveLength(2);
    expect(stack.some((r) => mediaAncestors(r).some((m) => m.includes('min-width: 1280px')))).toBe(true);
    const br = rulesFor(notesCss, '.sn-safe-float-br');
    expect(br).toHaveLength(1);
    expect(decl(br[0], 'bottom')).toContain('env(safe-area-inset-bottom');
  });

  it('provides a standalone-only, input-transparent status-bar scrim', () => {
    const rules = rulesFor(notesCss, '.sn-statusbar-scrim');
    const base = rules.find((r) => mediaAncestors(r).length === 0);
    const standalone = rules.find((r) =>
      mediaAncestors(r).some((m) => /display-mode:\s*standalone/.test(m)),
    );
    expect(decl(base!, 'display')).toBe('none');
    expect(decl(standalone!, 'display')).toBe('block');
    expect(decl(standalone!, 'position')).toBe('fixed');
    expect(decl(standalone!, 'pointer-events')).toBe('none');
    expect(decl(standalone!, 'height')).toContain('env(safe-area-inset-top, 0px) + 6px');
    // Collapses to 0 when there is no inset (desktop PWA windows) instead of a 6px strip.
    expect(decl(standalone!, 'height')).toContain('env(safe-area-inset-top, 0px) * 1000');
    const bg = decl(standalone!, 'background') ?? '';
    expect(bg).toContain('var(--sn-statusbar-bg, var(--sn-bg))');
    // Solid behind the whole inset, fading only over the extra 6px below it.
    expect(bg).toContain('var(--sn-statusbar-bg, var(--sn-bg)) calc(100% - 6px)');
    expect(bg).toMatch(/transparent 100%\s*\)$/);
    // Above the canvas and the dashboard/library headers (z-30), below modals/popovers (z-50).
    expect(Number(decl(standalone!, 'z-index'))).toBeGreaterThan(30);
    expect(Number(decl(standalone!, 'z-index'))).toBeLessThan(50);
  });

  it('turns tagged modals into bottom sheets at phone width only', () => {
    const atPhone = (sel: string) =>
      rulesFor(notesCss, sel).filter((r) => mediaAncestors(r).includes('(max-width: 640px)'));
    const host = atPhone('.sn-sheet-host');
    expect(host).toHaveLength(1);
    expect(decl(host[0], 'align-items')).toBe('flex-end !important');

    const sheet = atPhone('.sn-sheet');
    expect(sheet).toHaveLength(1);
    expect(decl(sheet[0], 'padding-bottom')).toContain('env(safe-area-inset-bottom');
    expect(decl(sheet[0], 'max-width')).toBe('none !important');
    const animation = decl(sheet[0], 'animation') ?? '';
    expect(animation).toContain('280ms');
    const keyframe = animation.split(' ')[0];
    // deskSurfaces.css already owns `sn-sheet-in` for centred dialogs; sharing it would make
    // one silently replace the other.
    expect(keyframe).not.toBe('sn-sheet-in');
    const keyframes: string[] = [];
    notesCss.walkAtRules('keyframes', (a) => {
      keyframes.push(a.params);
    });
    expect(keyframes).toContain(keyframe);

    const handle = atPhone('.sn-sheet::before');
    expect(handle).toHaveLength(1);
    expect(decl(handle[0], 'width')).toBe('36px');

    // Nothing sheet-related applies above 640px.
    for (const sel of ['.sn-sheet-host', '.sn-sheet', '.sn-sheet::before']) {
      for (const r of rulesFor(notesCss, sel)) {
        expect(mediaAncestors(r).some((m) => m.includes('max-width: 640px')), sel).toBe(true);
      }
    }

    const reduced = rulesFor(notesCss, '.sn-sheet').find((r) =>
      mediaAncestors(r).some((m) => m.includes('prefers-reduced-motion: reduce')),
    );
    expect(decl(reduced!, 'animation')).toBe('none !important');
  });

  it('never defines the same @keyframes name twice across the notes stylesheets', () => {
    const seen = new Map<string, string>();
    const dupes: string[] = [];
    for (const [name, root] of [
      ['notes.css', notesCss],
      ['deskSurfaces.css', deskCss],
      ['surfaceMotion.css', surfaceCss],
    ] as const) {
      root.walkAtRules('keyframes', (a) => {
        const prev = seen.get(a.params);
        if (prev) dupes.push(`${a.params} (${prev} + ${name})`);
        seen.set(a.params, name);
      });
    }
    expect(dupes).toEqual([]);
  });

  it('gives coarse pointers 40px menu rows', () => {
    const row = rulesFor(notesCss, '.sn-menu-row').find((r) =>
      mediaAncestors(r).includes('(pointer: coarse)'),
    );
    expect(decl(row!, 'min-height')).toBe('40px');
  });

  it('sets 16px text fields on phones, leaving toggles and pickers alone', () => {
    let phoneRule: Rule | undefined;
    notesCss.walkRules((r) => {
      if (normalizeSelector(r.selector).startsWith("html[data-device='phone']")) phoneRule = r;
    });
    expect(phoneRule).toBeDefined();
    expect(decl(phoneRule!, 'font-size')).toBe('16px');
    expect(mediaAncestors(phoneRule!)).toEqual([]);

    const selector = normalizeSelector(phoneRule!.selector);
    document.body.innerHTML = `
      <input id="text" />
      <input id="search" type="search" />
      <textarea id="area"></textarea>
      <select id="pick"><option>a</option></select>
      <input id="check" type="checkbox" />
      <input id="radio" type="radio" />
      <input id="range" type="range" />
      <input id="color" type="color" />
      <input id="file" type="file" />`;
    const matches = (id: string) => document.getElementById(id)!.matches(selector);

    delete document.documentElement.dataset.device;
    expect(matches('text')).toBe(false);

    document.documentElement.dataset.device = 'tablet';
    expect(matches('text')).toBe(false);

    document.documentElement.dataset.device = 'phone';
    for (const id of ['text', 'search', 'area', 'pick']) expect(matches(id), id).toBe(true);
    for (const id of ['check', 'radio', 'range', 'color', 'file']) expect(matches(id), id).toBe(false);

    delete document.documentElement.dataset.device;
    document.body.innerHTML = '';
  });
});
