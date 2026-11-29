import JSZip from 'jszip';
import type { PrintoutDocument, PrintoutPageInfo } from './types';

export interface PptxRun {
  text: string;
  fontSizePt: number;
  bold: boolean;
  italic: boolean;
  color: string;
}

export interface PptxParagraph {
  align: 'left' | 'center' | 'right';
  bullet: boolean;
  bulletPrefix?: string;
  continuation?: boolean;
  level: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
  lineSpacingMul?: number;
  marLPx?: number;
  indentPx?: number;
  emptyFontSizePt?: number;
  runs: PptxRun[];
}

export interface PptxShapeElement {
  kind: 'shape';
  geom?: string;
  x: number;
  y: number;
  w: number;
  h: number;
  fillColor?: string;
  fillImagePath?: string;
  strokeColor?: string;
  strokeWidth?: number;
  customPaths?: Array<Array<{ x: number; y: number }>>;
  anchor?: 'top' | 'middle' | 'bottom';
  lInsPx?: number;
  tInsPx?: number;
  rInsPx?: number;
  bInsPx?: number;
  spcFirstLastPara?: boolean;
  fontScale?: number;
  lnSpcReduction?: number;
  txBox?: { x: number; y: number; w: number; h: number };
  isBoundedBox?: boolean;
  paragraphs: PptxParagraph[];
}

export interface PptxImageElement {
  kind: 'image';
  x: number;
  y: number;
  w: number;
  h: number;
  mediaPath: string;
}

export interface PptxBorderSide {
  color?: string;
  width?: number;
  none?: boolean;
}

export interface PptxTableCellParagraph {
  text: string;
  bullet: boolean;
  bulletPrefix?: string;
  level: number;
}

export interface PptxTableCell {
  /** Cell text with one line per source paragraph (kept for outline/search). */
  text: string;
  /** Source paragraphs, so renderers keep separate items and bullets apart. */
  paragraphs?: PptxTableCellParagraph[];
  rowSpan?: number;
  gridSpan?: number;
  /** True for a cell covered by a horizontal or vertical merge. */
  merged?: boolean;
  fillColor?: string;
  bold: boolean;
  color: string;
  fontSizePt: number;
  borderTop?: PptxBorderSide;
  borderBottom?: PptxBorderSide;
  borderLeft?: PptxBorderSide;
  borderRight?: PptxBorderSide;
}

export interface PptxTableElement {
  kind: 'table';
  x: number;
  y: number;
  w: number;
  h: number;
  colWidths: number[];
  rowHeights: number[];
  rows: PptxTableCell[][];
}

export type PptxElement = PptxShapeElement | PptxImageElement | PptxTableElement;

export interface ParsedPptxSection {
  name: string;
  slideNumbers: number[]; // 1-based slide numbers
}

export interface ParsedPptxSlide {
  index: number;
  width: number;
  height: number;
  backgroundColor: string;
  backgroundImage?: string;
  title?: string;
  elements: PptxElement[];
}

export interface ParsedPptxPackage {
  slides: ParsedPptxSlide[];
  sections: ParsedPptxSection[];
  media: Map<string, { mime: string; bytes: Uint8Array }>;
}

export interface PptxOutlineItem {
  title: string;
  level: number;
  slideNumber: number;
  isSection?: boolean;
}

const LOGICAL_WIDTH = 960;

function parseXml(xmlStr: string): Document {
  const parser = new DOMParser();
  return parser.parseFromString(xmlStr, 'application/xml');
}

function resolveZipPath(baseFile: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseFile.split('/');
  parts.pop(); // remove filename
  for (const seg of target.split('/')) {
    if (!seg || seg === '.') continue;
    if (seg === '..') {
      parts.pop();
    } else {
      parts.push(seg);
    }
  }
  return parts.join('/');
}

function getElementsByLocalName(root: Document | Element, localName: string): Element[] {
  const out: Element[] = [];
  const all = root.getElementsByTagName('*');
  for (let i = 0; i < all.length; i++) {
    const el = all[i];
    if (el.localName === localName) {
      out.push(el);
    }
  }
  return out;
}

function getDirectChildrenByLocalName(parent: Element, localName: string): Element[] {
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const child = parent.children[i];
    if (child.localName === localName) out.push(child);
  }
  return out;
}

function getFirstDescendant(parent: Element, localName: string): Element | null {
  const list = getElementsByLocalName(parent, localName);
  return list.length > 0 ? list[0] : null;
}

const SCHEME_COLOR_MAP: Record<string, string> = {
  lt1: '#ffffff',
  lt2: '#f3f4f6',
  bg1: '#ffffff',
  bg2: '#f3f4f6',
  dk1: '#1c1f24',
  dk2: '#334155',
  tx1: '#1c1f24',
  tx2: '#475569',
  accent1: '#2563eb',
  accent2: '#dc2626',
  accent3: '#16a34a',
  accent4: '#7c3aed',
  accent5: '#0891b2',
  accent6: '#d97706',
};

const PRESET_COLOR_MAP: Record<string, string> = {
  black: '#000000',
  white: '#ffffff',
  red: '#dc2626',
  blue: '#2563eb',
  green: '#16a34a',
  yellow: '#eab308',
  orange: '#ea580c',
  purple: '#7c3aed',
  gray: '#64748b',
  grey: '#64748b',
  ltGray: '#cbd5e1',
  dkGray: '#334155',
};

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [
    parseInt(clean.slice(0, 2), 16) || 0,
    parseInt(clean.slice(2, 4), 16) || 0,
    parseInt(clean.slice(4, 6), 16) || 0,
  ];
}

function rgbToHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return (
    '#' +
    [clamp(r), clamp(g), clamp(b)]
      .map((n) => n.toString(16).padStart(2, '0'))
      .join('')
  );
}

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  r /= 255;
  g /= 255;
  b /= 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h /= 6;
  }
  return [h, s, l];
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  if (s === 0) {
    const v = Math.round(l * 255);
    return [v, v, v];
  }
  const hue2rgb = (p: number, q: number, t: number) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;
  return [
    Math.round(hue2rgb(p, q, h + 1 / 3) * 255),
    Math.round(hue2rgb(p, q, h) * 255),
    Math.round(hue2rgb(p, q, h - 1 / 3) * 255),
  ];
}

function applyColorModifiers(baseHex: string, colorEl: Element): string {
  let [r, g, b] = hexToRgb(baseHex);
  const lumModEl = getDirectChildrenByLocalName(colorEl, 'lumMod')[0];
  const lumOffEl = getDirectChildrenByLocalName(colorEl, 'lumOff')[0];
  const tintEl = getDirectChildrenByLocalName(colorEl, 'tint')[0];
  const shadeEl = getDirectChildrenByLocalName(colorEl, 'shade')[0];

  if (lumModEl || lumOffEl) {
    const [h, s, l0] = rgbToHsl(r, g, b);
    let l = l0;
    if (lumModEl) {
      const val = Number(lumModEl.getAttribute('val') ?? 100000) / 100000;
      l = l * val;
    }
    if (lumOffEl) {
      const val = Number(lumOffEl.getAttribute('val') ?? 0) / 100000;
      l = l + val;
    }
    [r, g, b] = hslToRgb(h, s, Math.max(0, Math.min(1, l)));
  }
  if (tintEl) {
    const f = Number(tintEl.getAttribute('val') ?? 100000) / 100000;
    r = r * f + 255 * (1 - f);
    g = g * f + 255 * (1 - f);
    b = b * f + 255 * (1 - f);
  }
  if (shadeEl) {
    const f = Number(shadeEl.getAttribute('val') ?? 100000) / 100000;
    r = r * f;
    g = g * f;
    b = b * f;
  }
  return rgbToHex(r, g, b);
}

function parseThemeColorScheme(themeXml: string | undefined): Record<string, string> {
  const map: Record<string, string> = { ...SCHEME_COLOR_MAP };
  if (!themeXml) return map;
  const doc = parseXml(themeXml);
  const clrScheme = getElementsByLocalName(doc, 'clrScheme')[0];
  if (!clrScheme) return map;
  for (let i = 0; i < clrScheme.children.length; i++) {
    const child = clrScheme.children[i];
    const name = child.localName;
    const srgb = getFirstDescendant(child, 'srgbClr');
    const sys = getFirstDescendant(child, 'sysClr');
    const hex = srgb?.getAttribute('val') ?? sys?.getAttribute('lastClr');
    if (hex && /^[0-9a-fA-F]{6}$/.test(hex)) {
      map[name] = `#${hex}`;
    }
  }
  if (map.lt1) map.bg1 = map.lt1;
  if (map.lt2) map.bg2 = map.lt2;
  if (map.dk1) map.tx1 = map.dk1;
  if (map.dk2) map.tx2 = map.dk2;
  return map;
}

function parseColorElement(
  container: Element | null,
  schemeMap: Record<string, string> = SCHEME_COLOR_MAP,
): string | undefined {
  if (!container) return undefined;
  if (getDirectChildrenByLocalName(container, 'noFill').length > 0) return undefined;
  const srgb = getFirstDescendant(container, 'srgbClr');
  if (srgb) {
    const val = srgb.getAttribute('val');
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) return applyColorModifiers(`#${val}`, srgb);
  }
  const scheme = getFirstDescendant(container, 'schemeClr');
  if (scheme) {
    const val = scheme.getAttribute('val') ?? '';
    if (schemeMap[val]) return applyColorModifiers(schemeMap[val], scheme);
  }
  const sys = getFirstDescendant(container, 'sysClr');
  if (sys) {
    const val = sys.getAttribute('lastClr');
    if (val && /^[0-9a-fA-F]{6}$/.test(val)) return applyColorModifiers(`#${val}`, sys);
  }
  const prst = getFirstDescendant(container, 'prstClr');
  if (prst) {
    const val = prst.getAttribute('val') ?? '';
    if (PRESET_COLOR_MAP[val]) return applyColorModifiers(PRESET_COLOR_MAP[val], prst);
  }
  return undefined;
}

interface TextLevelStyle {
  fontSizePt?: number;
  bold?: boolean;
  italic?: boolean;
  color?: string;
  align?: 'left' | 'center' | 'right';
  lineSpacingMul?: number;
  spaceBeforePt?: number;
  spaceAfterPt?: number;
  marLPx?: number;
  indentPx?: number;
}

function parseLineSpacingMul(pPr: Element | null, refFontPt: number): number | undefined {
  if (!pPr) return undefined;
  const lnSpc = getDirectChildrenByLocalName(pPr, 'lnSpc')[0];
  if (!lnSpc) return undefined;
  const pctEl = getDirectChildrenByLocalName(lnSpc, 'spcPct')[0];
  if (pctEl) {
    const val = Number(pctEl.getAttribute('val') ?? 0);
    if (Number.isFinite(val) && val > 0) return Math.max(0.6, Math.min(3.0, val / 100000));
  }
  const ptsEl = getDirectChildrenByLocalName(lnSpc, 'spcPts')[0];
  if (ptsEl) {
    const val = Number(ptsEl.getAttribute('val') ?? 0);
    if (Number.isFinite(val) && val > 0) {
      return Math.max(0.6, Math.min(3.0, (val / 100) / Math.max(8, refFontPt)));
    }
  }
  return undefined;
}

interface ParsedBodyProps {
  lInsPx: number;
  tInsPx: number;
  rInsPx: number;
  bInsPx: number;
  spcFirstLastPara: boolean;
  anchor?: 'top' | 'middle' | 'bottom';
  fontScale?: number;
  lnSpcReduction?: number;
  hasExplicitFit: boolean;
}

function parseBodyProps(txBody: Element | null, emuToPx: number): ParsedBodyProps {
  const defaultHorz = 91440 * emuToPx;
  const defaultVert = 45720 * emuToPx;
  const bodyPr = txBody ? getDirectChildrenByLocalName(txBody, 'bodyPr')[0] ?? null : null;
  if (!bodyPr) {
    return {
      lInsPx: defaultHorz,
      tInsPx: defaultVert,
      rInsPx: defaultHorz,
      bInsPx: defaultVert,
      spcFirstLastPara: true,
      hasExplicitFit: false,
    };
  }
  const numAttr = (attrName: string, fallback: number): number => {
    const raw = bodyPr.getAttribute(attrName);
    if (raw === null || raw === '') return fallback;
    const n = Number(raw);
    return Number.isFinite(n) && n >= 0 ? n * emuToPx : fallback;
  };
  const a = bodyPr.getAttribute('anchor');
  const anchor: 'top' | 'middle' | 'bottom' | undefined =
    a === 'ctr' ? 'middle' : a === 'b' ? 'bottom' : a === 't' ? 'top' : undefined;
  const spcFirstLastPara = bodyPr.getAttribute('spcFirstLastPara') === '0' ? false : true;
  const normAutofit = getDirectChildrenByLocalName(bodyPr, 'normAutofit')[0] ?? null;
  const noAutofit = getDirectChildrenByLocalName(bodyPr, 'noAutofit')[0] ?? null;
  const fsAttr = normAutofit?.getAttribute('fontScale');
  const lrAttr = normAutofit?.getAttribute('lnSpcReduction');
  const fontScale =
    fsAttr && Number.isFinite(Number(fsAttr))
      ? Math.max(0.4, Math.min(1, Number(fsAttr) / 100000))
      : undefined;
  const lnSpcReduction =
    lrAttr && Number.isFinite(Number(lrAttr))
      ? Math.max(0, Math.min(0.5, Number(lrAttr) / 100000))
      : undefined;

  return {
    lInsPx: numAttr('lIns', defaultHorz),
    tInsPx: numAttr('tIns', defaultVert),
    rInsPx: numAttr('rIns', defaultHorz),
    bInsPx: numAttr('bIns', defaultVert),
    spcFirstLastPara,
    anchor,
    fontScale,
    lnSpcReduction,
    hasExplicitFit: Boolean(normAutofit || noAutofit),
  };
}

function parseLstStyleLevels(
  styleContainer: Element | null,
  schemeMap: Record<string, string>,
  emuToPx = 960 / 12192000,
): Map<number, TextLevelStyle> {
  const map = new Map<number, TextLevelStyle>();
  if (!styleContainer) return map;
  for (let lvl = 1; lvl <= 5; lvl++) {
    const pPr = getDirectChildrenByLocalName(styleContainer, `lvl${lvl}pPr`)[0];
    if (!pPr) continue;
    const defRPr = getDirectChildrenByLocalName(pPr, 'defRPr')[0] ?? null;
    const szAttr = defRPr?.getAttribute('sz');
    const bAttr = defRPr?.getAttribute('b');
    const iAttr = defRPr?.getAttribute('i');
    const fillEl = defRPr ? getDirectChildrenByLocalName(defRPr, 'solidFill')[0] ?? null : null;
    const algn = pPr.getAttribute('algn');
    const fontSizePt = szAttr ? Math.max(8, Math.min(72, Number(szAttr) / 100)) : undefined;
    const marLAttr = pPr.getAttribute('marL');
    const indentAttr = pPr.getAttribute('indent');
    const spcBefEl = getDirectChildrenByLocalName(pPr, 'spcBef')[0] ?? null;
    const spcAftEl = getDirectChildrenByLocalName(pPr, 'spcAft')[0] ?? null;
    map.set(lvl - 1, {
      fontSizePt,
      bold: bAttr === '1' ? true : bAttr === '0' ? false : undefined,
      italic: iAttr === '1' ? true : iAttr === '0' ? false : undefined,
      color: parseColorElement(fillEl, schemeMap),
      align: algn === 'ctr' ? 'center' : algn === 'r' ? 'right' : algn === 'l' ? 'left' : undefined,
      lineSpacingMul: parseLineSpacingMul(pPr, fontSizePt ?? 14),
      spaceBeforePt: parseSpacingPt(spcBefEl, fontSizePt ?? 14),
      spaceAfterPt: parseSpacingPt(spcAftEl, fontSizePt ?? 14),
      marLPx: marLAttr !== null && marLAttr !== '' ? Number(marLAttr) * emuToPx : undefined,
      indentPx: indentAttr !== null && indentAttr !== '' ? Number(indentAttr) * emuToPx : undefined,
    });
  }
  return map;
}

function defaultTextStyleForPlaceholder(phType: string, level: number): TextLevelStyle {
  if (phType === 'ctrTitle') return { fontSizePt: 40, bold: false, align: 'center', color: '#1c1f24' };
  if (phType === 'title') return { fontSizePt: 28, bold: false, align: 'left', color: '#1c1f24' };
  if (phType === 'subTitle') return { fontSizePt: 20, bold: false, align: 'center', color: '#334155' };
  if (phType === 'body' || phType === 'obj') {
    const sizes = [18, 16, 14, 13, 12];
    return { fontSizePt: sizes[Math.min(4, level)] ?? 16, bold: false, align: 'left', color: '#1c1f24' };
  }
  return { fontSizePt: 14, bold: false, align: 'left', color: '#1c1f24' };
}

function parseSpacingPt(spcEl: Element | null, refFontPt: number): number | undefined {
  if (!spcEl) return undefined;
  const ptsEl = getDirectChildrenByLocalName(spcEl, 'spcPts')[0];
  if (ptsEl) {
    const val = Number(ptsEl.getAttribute('val') ?? 0);
    if (Number.isFinite(val)) return val / 100;
  }
  const pctEl = getDirectChildrenByLocalName(spcEl, 'spcPct')[0];
  if (pctEl) {
    const val = Number(pctEl.getAttribute('val') ?? 0);
    if (Number.isFinite(val)) return (val / 100000) * refFontPt;
  }
  return undefined;
}

function parseParagraphs(
  txBody: Element | null,
  emuToPx: number,
  isBodyPlaceholder = false,
  schemeMap: Record<string, string> = SCHEME_COLOR_MAP,
  inheritedLevels?: Map<number, TextLevelStyle>,
  phType = '',
  shapeFontColor?: string,
): PptxParagraph[] {
  if (!txBody) return [];
  const lstStyleEl = getDirectChildrenByLocalName(txBody, 'lstStyle')[0] ?? null;
  const localLevels = parseLstStyleLevels(lstStyleEl, schemeMap, emuToPx);
  const pEls = getDirectChildrenByLocalName(txBody, 'p');
  const paragraphs: PptxParagraph[] = [];
  const autoIdxByLevel = new Map<number, number>();
  const ptScale = emuToPx * 12700;

  for (const pEl of pEls) {
    const pPr = getDirectChildrenByLocalName(pEl, 'pPr')[0] ?? null;
    const level = Math.max(0, Math.min(4, Number(pPr?.getAttribute('lvl') ?? 0)));
    const fallbackStyle = defaultTextStyleForPlaceholder(phType, level);
    const inhStyle = inheritedLevels?.get(level) ?? inheritedLevels?.get(0);
    const locStyle = localLevels.get(level) ?? localLevels.get(0);
    const pDefRPr = pPr ? getDirectChildrenByLocalName(pPr, 'defRPr')[0] ?? null : null;
    const endParaRPr = getDirectChildrenByLocalName(pEl, 'endParaRPr')[0] ?? null;

    const algnAttr = pPr?.getAttribute('algn');
    const align: 'left' | 'center' | 'right' =
      algnAttr === 'ctr'
        ? 'center'
        : algnAttr === 'r'
          ? 'right'
          : algnAttr === 'l'
            ? 'left'
            : (locStyle?.align ?? inhStyle?.align ?? fallbackStyle.align ?? 'left');

    const buNone = pPr ? getFirstDescendant(pPr, 'buNone') !== null : false;
    const buAutoEl = pPr ? getFirstDescendant(pPr, 'buAutoNum') : null;
    const buAuto = buAutoEl !== null;
    const buCharEl = pPr ? getFirstDescendant(pPr, 'buChar') : null;
    const hasBullet = !buNone && (buAuto || buCharEl !== null || isBodyPlaceholder);
    let bulletPrefix: string | undefined;
    if (buAuto && !buNone) {
      const startAtAttr = buAutoEl?.getAttribute('startAt');
      const cur = autoIdxByLevel.get(level) ?? (startAtAttr ? Math.max(1, Number(startAtAttr)) : 1);
      autoIdxByLevel.set(level, cur + 1);
      const autoType = buAutoEl?.getAttribute('type') ?? '';
      if (autoType.startsWith('alphaLc')) {
        bulletPrefix = `${String.fromCharCode(96 + ((cur - 1) % 26) + 1)}. `;
      } else if (autoType.startsWith('alphaUc')) {
        bulletPrefix = `${String.fromCharCode(64 + ((cur - 1) % 26) + 1)}. `;
      } else {
        bulletPrefix = `${cur}. `;
      }
    } else if (hasBullet) {
      bulletPrefix = `${buCharEl?.getAttribute('char') || '•'} `;
    }

    const baseParaSizePt =
      (endParaRPr?.getAttribute('sz') ? Number(endParaRPr.getAttribute('sz')) / 100 : undefined) ??
      locStyle?.fontSizePt ??
      inhStyle?.fontSizePt ??
      fallbackStyle.fontSizePt ??
      14;
    const spcBefEl = pPr ? getDirectChildrenByLocalName(pPr, 'spcBef')[0] ?? null : null;
    const spcAftEl = pPr ? getDirectChildrenByLocalName(pPr, 'spcAft')[0] ?? null : null;
    const spaceBeforePt = parseSpacingPt(spcBefEl, baseParaSizePt) ?? locStyle?.spaceBeforePt ?? inhStyle?.spaceBeforePt;
    const spaceAfterPt = parseSpacingPt(spcAftEl, baseParaSizePt) ?? locStyle?.spaceAfterPt ?? inhStyle?.spaceAfterPt;
    const lineSpacingMul =
      parseLineSpacingMul(pPr, baseParaSizePt) ?? locStyle?.lineSpacingMul ?? inhStyle?.lineSpacingMul;

    const marLAttr = pPr?.getAttribute('marL');
    const indentAttr = pPr?.getAttribute('indent');
    const marLPx =
      marLAttr !== null && marLAttr !== undefined && marLAttr !== ''
        ? Number(marLAttr) * emuToPx
        : (locStyle?.marLPx ?? inhStyle?.marLPx);
    const indentPx =
      indentAttr !== null && indentAttr !== undefined && indentAttr !== ''
        ? Number(indentAttr) * emuToPx
        : (locStyle?.indentPx ?? inhStyle?.indentPx);

    // Split by <a:br/> so soft line breaks inside a paragraph never flatten together
    const lineGroups: PptxRun[][] = [[]];
    for (let i = 0; i < pEl.children.length; i++) {
      const child = pEl.children[i];
      if (child.localName === 'br') {
        lineGroups.push([]);
        continue;
      }
      if (child.localName !== 'r' && child.localName !== 'fld') continue;
      const tEl = getFirstDescendant(child, 't');
      const text = tEl?.textContent ?? '';
      if (!text) continue;
      const rPr = getDirectChildrenByLocalName(child, 'rPr')[0] ?? null;
      const szAttr = rPr?.getAttribute('sz') ?? pDefRPr?.getAttribute('sz');
      const rawPt = szAttr
        ? Math.max(8, Math.min(72, Number(szAttr) / 100))
        : (locStyle?.fontSizePt ?? inhStyle?.fontSizePt ?? fallbackStyle.fontSizePt ?? 14);
      const bAttr = rPr?.getAttribute('b') ?? pDefRPr?.getAttribute('b');
      const iAttr = rPr?.getAttribute('i') ?? pDefRPr?.getAttribute('i');
      const bold = bAttr === '1' ? true : bAttr === '0' ? false : (locStyle?.bold ?? inhStyle?.bold ?? fallbackStyle.bold ?? false);
      const italic = iAttr === '1' ? true : iAttr === '0' ? false : (locStyle?.italic ?? inhStyle?.italic ?? fallbackStyle.italic ?? false);
      const fillEl = rPr ? getDirectChildrenByLocalName(rPr, 'solidFill')[0] ?? null : null;
      const pFillEl = pDefRPr ? getDirectChildrenByLocalName(pDefRPr, 'solidFill')[0] ?? null : null;
      const color =
        parseColorElement(fillEl, schemeMap) ??
        parseColorElement(pFillEl, schemeMap) ??
        locStyle?.color ??
        inhStyle?.color ??
        shapeFontColor ??
        fallbackStyle.color ??
        '#1c1f24';
      lineGroups[lineGroups.length - 1].push({
        text,
        fontSizePt: rawPt * ptScale,
        bold,
        italic,
        color,
      });
    }

    const hasAnyRuns = lineGroups.some((g) => g.length > 0);
    if (!hasAnyRuns) {
      // Preserve intentional blank spacer lines between sections
      paragraphs.push({
        align,
        bullet: false,
        level,
        spaceBeforePt: spaceBeforePt !== undefined ? spaceBeforePt * ptScale : undefined,
        spaceAfterPt: spaceAfterPt !== undefined ? spaceAfterPt * ptScale : undefined,
        lineSpacingMul,
        marLPx,
        indentPx,
        emptyFontSizePt: Math.max(6, baseParaSizePt) * ptScale,
        runs: [],
      });
      continue;
    }

    lineGroups.forEach((runs, gi) => {
      if (runs.length > 0) {
        paragraphs.push({
          align,
          bullet: hasBullet,
          bulletPrefix,
          continuation: gi > 0,
          level,
          spaceBeforePt: gi === 0 && spaceBeforePt !== undefined ? spaceBeforePt * ptScale : undefined,
          spaceAfterPt:
            gi === lineGroups.length - 1 && spaceAfterPt !== undefined
              ? spaceAfterPt * ptScale
              : undefined,
          lineSpacingMul,
          marLPx,
          indentPx,
          runs,
        });
      }
    });
  }
  return paragraphs;
}

function parseRelsWithTypes(
  xmlStr: string | null,
  basePath: string,
): { byId: Map<string, string>; byType: Map<string, string> } {
  const byId = new Map<string, string>();
  const byType = new Map<string, string>();
  if (!xmlStr) return { byId, byType };
  const doc = parseXml(xmlStr);
  for (const rel of getElementsByLocalName(doc, 'Relationship')) {
    const id = rel.getAttribute('Id');
    const target = rel.getAttribute('Target');
    const type = rel.getAttribute('Type');
    if (id && target) {
      const resolved = resolveZipPath(basePath, target);
      byId.set(id, resolved);
      if (type) byType.set(type, resolved);
    }
  }
  return { byId, byType };
}

interface PlaceholderInfo {
  x: number;
  y: number;
  w: number;
  h: number;
  levels: Map<number, TextLevelStyle>;
  anchor?: 'top' | 'middle' | 'bottom';
}

interface GroupTransform {
  offX: number;
  offY: number;
  extX: number;
  extY: number;
  chOffX: number;
  chOffY: number;
  chExtX: number;
  chExtY: number;
}

function mapCoordsThroughGroups(
  rawX: number,
  rawY: number,
  rawW: number,
  rawH: number,
  groupStack: GroupTransform[],
  emuToPx: number,
): { x: number; y: number; w: number; h: number } {
  let x = rawX;
  let y = rawY;
  let w = rawW;
  let h = rawH;
  for (let i = groupStack.length - 1; i >= 0; i--) {
    const g = groupStack[i];
    if (g.chExtX > 0 && g.chExtY > 0) {
      x = g.offX + ((x - g.chOffX) / g.chExtX) * g.extX;
      y = g.offY + ((y - g.chOffY) / g.chExtY) * g.extY;
      w = (w / g.chExtX) * g.extX;
      h = (h / g.chExtY) * g.extY;
    }
  }
  return { x: x * emuToPx, y: y * emuToPx, w: w * emuToPx, h: h * emuToPx };
}

function parseAnchorAttr(txBody: Element | null): 'top' | 'middle' | 'bottom' | undefined {
  const bodyPr = txBody ? getDirectChildrenByLocalName(txBody, 'bodyPr')[0] : null;
  const a = bodyPr?.getAttribute('anchor');
  if (a === 'ctr') return 'middle';
  if (a === 'b') return 'bottom';
  if (a === 't') return 'top';
  return undefined;
}

function parsePlaceholderInfos(
  xml: string | undefined,
  emuToPx: number,
  schemeMap: Record<string, string>,
): Map<string, PlaceholderInfo> {
  const map = new Map<string, PlaceholderInfo>();
  if (!xml) return map;
  const doc = parseXml(xml);
  for (const sp of getElementsByLocalName(doc, 'sp')) {
    const ph = getFirstDescendant(sp, 'ph');
    if (!ph) continue;
    const spPr = getDirectChildrenByLocalName(sp, 'spPr')[0] ?? null;
    const xfrm = spPr ? getFirstDescendant(spPr, 'xfrm') : null;
    const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
    const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
    const txBody = getDirectChildrenByLocalName(sp, 'txBody')[0] ?? null;
    const lstStyle = txBody ? getDirectChildrenByLocalName(txBody, 'lstStyle')[0] ?? null : null;
    const levels = parseLstStyleLevels(lstStyle, schemeMap, emuToPx);
    const anchor = parseAnchorAttr(txBody);
    const info: PlaceholderInfo = {
      x: off ? Number(off.getAttribute('x') ?? 0) * emuToPx : 0,
      y: off ? Number(off.getAttribute('y') ?? 0) * emuToPx : 0,
      w: ext ? Number(ext.getAttribute('cx') ?? 0) * emuToPx : 0,
      h: ext ? Number(ext.getAttribute('cy') ?? 0) * emuToPx : 0,
      levels,
      anchor,
    };
    const phType = ph.getAttribute('type');
    const phIdx = ph.getAttribute('idx');
    if (phType) map.set(`type:${phType}`, info);
    if (phIdx) map.set(`idx:${phIdx}`, info);
  }
  return map;
}

function parseMasterTxStyles(
  masterXml: string | undefined,
  schemeMap: Record<string, string>,
  emuToPx = 960 / 12192000,
): {
  titleStyle: Map<number, TextLevelStyle>;
  bodyStyle: Map<number, TextLevelStyle>;
  otherStyle: Map<number, TextLevelStyle>;
} {
  if (!masterXml) {
    return { titleStyle: new Map(), bodyStyle: new Map(), otherStyle: new Map() };
  }
  const doc = parseXml(masterXml);
  const txStyles = getElementsByLocalName(doc, 'txStyles')[0];
  if (!txStyles) {
    return { titleStyle: new Map(), bodyStyle: new Map(), otherStyle: new Map() };
  }
  return {
    titleStyle: parseLstStyleLevels(getDirectChildrenByLocalName(txStyles, 'titleStyle')[0] ?? null, schemeMap, emuToPx),
    bodyStyle: parseLstStyleLevels(getDirectChildrenByLocalName(txStyles, 'bodyStyle')[0] ?? null, schemeMap, emuToPx),
    otherStyle: parseLstStyleLevels(getDirectChildrenByLocalName(txStyles, 'otherStyle')[0] ?? null, schemeMap, emuToPx),
  };
}

function mergeLevelStyles(
  base: Map<number, TextLevelStyle> | undefined,
  override: Map<number, TextLevelStyle> | undefined,
): Map<number, TextLevelStyle> {
  const out = new Map<number, TextLevelStyle>();
  const keys = new Set<number>([...(base?.keys() ?? []), ...(override?.keys() ?? [])]);
  for (const k of keys) {
    const b = base?.get(k);
    const o = override?.get(k);
    out.set(k, {
      fontSizePt: o?.fontSizePt ?? b?.fontSizePt,
      bold: o?.bold ?? b?.bold,
      italic: o?.italic ?? b?.italic,
      color: o?.color ?? b?.color,
      align: o?.align ?? b?.align,
      lineSpacingMul: o?.lineSpacingMul ?? b?.lineSpacingMul,
      spaceBeforePt: o?.spaceBeforePt ?? b?.spaceBeforePt,
      spaceAfterPt: o?.spaceAfterPt ?? b?.spaceAfterPt,
      marLPx: o?.marLPx ?? b?.marLPx,
      indentPx: o?.indentPx ?? b?.indentPx,
    });
  }
  return out;
}

function parseBackground(
  doc: Document,
  rels: Map<string, string>,
  media: Map<string, { mime: string; bytes: Uint8Array }>,
  schemeMap: Record<string, string>,
): { color?: string; image?: string } {
  const bgEl = getElementsByLocalName(doc, 'bg')[0] ?? null;
  if (!bgEl) return {};
  const blip = getFirstDescendant(bgEl, 'blip');
  const rId =
    blip?.getAttribute('r:embed') ||
    blip?.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
  const target = rId ? rels.get(rId) : undefined;
  const image = target && media.has(target) ? target : undefined;
  const color = parseColorElement(bgEl, schemeMap);
  return { color, image };
}

function guessMime(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  if (lower.endsWith('.svg')) return 'image/svg+xml';
  return 'application/octet-stream';
}

export async function parsePptxPackage(buffer: ArrayBuffer | Uint8Array): Promise<ParsedPptxPackage> {
  const zip = await JSZip.loadAsync(buffer);
  const presXml = await zip.file('ppt/presentation.xml')?.async('string');
  if (!presXml) {
    throw new Error('Invalid PPTX file: missing ppt/presentation.xml');
  }
  const presDoc = parseXml(presXml);
  const presRelsStr = await zip.file('ppt/_rels/presentation.xml.rels')?.async('string');
  const presRels = parseRelsWithTypes(presRelsStr ?? null, 'ppt/presentation.xml').byId;

  const sldSz = getElementsByLocalName(presDoc, 'sldSz')[0];
  const slideCx = Number(sldSz?.getAttribute('cx') ?? 12192000);
  const slideCy = Number(sldSz?.getAttribute('cy') ?? 6858000);
  const emuToPx = LOGICAL_WIDTH / Math.max(1, slideCx);
  const logicalHeight = Math.round(slideCy * emuToPx);

  const slidePaths: string[] = [];
  const slideIdToNumber = new Map<string, number>();
  const topSldIdLst = getDirectChildrenByLocalName(presDoc.documentElement, 'sldIdLst')[0];
  const topSldIds = topSldIdLst
    ? getDirectChildrenByLocalName(topSldIdLst, 'sldId')
    : getElementsByLocalName(presDoc, 'sldId');

  for (const sldId of topSldIds) {
    const rId =
      sldId.getAttribute('r:id') ||
      sldId.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
    const idAttr = sldId.getAttribute('id');
    if (rId && presRels.has(rId)) {
      slidePaths.push(presRels.get(rId)!);
      if (idAttr) {
        slideIdToNumber.set(idAttr, slidePaths.length);
      }
    }
  }

  // Fallback if sldId order wasn't resolved
  if (slidePaths.length === 0) {
    const fallback = Object.keys(zip.files)
      .filter((k) => /^ppt\/slides\/slide\d+\.xml$/i.test(k))
      .sort((a, b) => {
        const na = Number(a.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        const nb = Number(b.match(/slide(\d+)\.xml/i)?.[1] ?? 0);
        return na - nb;
      });
    slidePaths.push(...fallback);
  }

  if (slidePaths.length === 0) {
    throw new Error('Invalid PPTX file: no slides found in package');
  }

  // Parse PowerPoint section lists (p14:sectionLst / section)
  const sections: ParsedPptxSection[] = [];
  for (const secLst of getElementsByLocalName(presDoc, 'sectionLst')) {
    for (const secEl of getDirectChildrenByLocalName(secLst, 'section')) {
      const secName = (secEl.getAttribute('name') ?? '').trim();
      const sldIds = getElementsByLocalName(secEl, 'sldId');
      const slideNumbers = sldIds
        .map((el) => {
          const sid = el.getAttribute('id');
          return sid ? slideIdToNumber.get(sid) : undefined;
        })
        .filter((n): n is number => typeof n === 'number' && n >= 1)
        .sort((a, b) => a - b);
      if (secName && slideNumbers.length > 0) {
        sections.push({ name: secName, slideNumbers });
      }
    }
  }

  const media = new Map<string, { mime: string; bytes: Uint8Array }>();
  const diagramDrawings = new Map<string, string>();
  for (const [fileName, fileObj] of Object.entries(zip.files)) {
    if (fileObj.dir) continue;
    if (fileName.startsWith('ppt/media/')) {
      const bytes = await fileObj.async('uint8array');
      media.set(fileName, { mime: guessMime(fileName), bytes });
    } else if (/^ppt\/diagrams\/drawing\d+\.xml$/i.test(fileName)) {
      diagramDrawings.set(fileName, await fileObj.async('string'));
    }
  }

  // Load theme color scheme (theme1.xml)
  const themeXml = await zip.file('ppt/theme/theme1.xml')?.async('string');
  const schemeMap = parseThemeColorScheme(themeXml);

  const slides: ParsedPptxSlide[] = [];

  interface CachedLayoutData {
    placeholders: Map<string, PlaceholderInfo>;
    masterTxStyles: {
      titleStyle: Map<number, TextLevelStyle>;
      bodyStyle: Map<number, TextLevelStyle>;
      otherStyle: Map<number, TextLevelStyle>;
    };
    bgColor?: string;
    bgImage?: string;
    decorativeElements: PptxElement[];
  }

  const collectDecorativeElements = (
    xmlStr: string | undefined,
    rels: Map<string, string>,
  ): PptxElement[] => {
    if (!xmlStr) return [];
    const doc = parseXml(xmlStr);
    const spTree = getElementsByLocalName(doc, 'spTree')[0];
    if (!spTree) return [];
    const out: PptxElement[] = [];

    const walk = (container: Element, groupStack: GroupTransform[]) => {
      for (let c = 0; c < container.children.length; c++) {
        const node = container.children[c];
        if (node.localName === 'AlternateContent') {
          const choice = getDirectChildrenByLocalName(node, 'Choice')[0];
          const fallback = getDirectChildrenByLocalName(node, 'Fallback')[0];
          if (choice) walk(choice, groupStack);
          else if (fallback) walk(fallback, groupStack);
          continue;
        }
        if (node.localName === 'grpSp') {
          const grpSpPr = getDirectChildrenByLocalName(node, 'grpSpPr')[0] ?? null;
          const xfrm = grpSpPr ? getFirstDescendant(grpSpPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          const chOff = xfrm ? getFirstDescendant(xfrm, 'chOff') : null;
          const chExt = xfrm ? getFirstDescendant(xfrm, 'chExt') : null;
          const nextStack =
            off && ext && chOff && chExt
              ? [
                  ...groupStack,
                  {
                    offX: Number(off.getAttribute('x') ?? 0),
                    offY: Number(off.getAttribute('y') ?? 0),
                    extX: Number(ext.getAttribute('cx') ?? 0),
                    extY: Number(ext.getAttribute('cy') ?? 0),
                    chOffX: Number(chOff.getAttribute('x') ?? 0),
                    chOffY: Number(chOff.getAttribute('y') ?? 0),
                    chExtX: Number(chExt.getAttribute('cx') ?? 0),
                    chExtY: Number(chExt.getAttribute('cy') ?? 0),
                  },
                ]
              : groupStack;
          walk(node, nextStack);
          continue;
        }
        if (node.localName === 'sp') {
          // Skip placeholder shapes in master/layout — only keep decorative template shapes
          if (getFirstDescendant(node, 'ph')) continue;
          const spPr = getDirectChildrenByLocalName(node, 'spPr')[0] ?? null;
          const xfrm = spPr ? getFirstDescendant(spPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          if (!off || !ext) continue;
          const { x, y, w, h } = mapCoordsThroughGroups(
            Number(off.getAttribute('x') ?? 0),
            Number(off.getAttribute('y') ?? 0),
            Number(ext.getAttribute('cx') ?? 0),
            Number(ext.getAttribute('cy') ?? 0),
            groupStack,
            emuToPx,
          );
          const spStyle = getDirectChildrenByLocalName(node, 'style')[0] ?? null;
          const hasNoFill = spPr ? getDirectChildrenByLocalName(spPr, 'noFill').length > 0 : false;
          const solidFill = spPr ? getDirectChildrenByLocalName(spPr, 'solidFill')[0] ?? null : null;
          const gradFill = spPr ? getDirectChildrenByLocalName(spPr, 'gradFill')[0] ?? null : null;
          const fillRef = spStyle ? getDirectChildrenByLocalName(spStyle, 'fillRef')[0] ?? null : null;
          const fillColor = hasNoFill
            ? undefined
            : (parseColorElement(solidFill, schemeMap) ??
              parseColorElement(gradFill, schemeMap) ??
              (fillRef && fillRef.getAttribute('idx') !== '0'
                ? parseColorElement(fillRef, schemeMap)
                : undefined));
          const ln = spPr ? getDirectChildrenByLocalName(spPr, 'ln')[0] ?? null : null;
          const hasNoLine = ln ? getDirectChildrenByLocalName(ln, 'noFill').length > 0 : false;
          const lnRef = spStyle ? getDirectChildrenByLocalName(spStyle, 'lnRef')[0] ?? null : null;
          const strokeColor = hasNoLine
            ? undefined
            : (parseColorElement(ln, schemeMap) ??
              (lnRef && lnRef.getAttribute('idx') !== '0'
                ? parseColorElement(lnRef, schemeMap)
                : undefined));
          const strokeWidth = ln?.getAttribute('w') ? Number(ln.getAttribute('w')) * emuToPx : undefined;
          const geom = spPr ? getFirstDescendant(spPr, 'prstGeom')?.getAttribute('prst') ?? undefined : undefined;
          if (fillColor || strokeColor) {
            out.push({
              kind: 'shape',
              geom,
              x,
              y,
              w,
              h,
              fillColor,
              strokeColor,
              strokeWidth,
              paragraphs: [],
            });
          }
        } else if (node.localName === 'pic') {
          const spPr = getDirectChildrenByLocalName(node, 'spPr')[0] ?? null;
          const xfrm = spPr ? getFirstDescendant(spPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          const blip = getFirstDescendant(node, 'blip');
          const rId =
            blip?.getAttribute('r:embed') ||
            blip?.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed',
            );
          if (!off || !ext || !rId) continue;
          const target = rels.get(rId);
          if (!target || !media.has(target)) continue;
          const { x, y, w, h } = mapCoordsThroughGroups(
            Number(off.getAttribute('x') ?? 0),
            Number(off.getAttribute('y') ?? 0),
            Number(ext.getAttribute('cx') ?? 0),
            Number(ext.getAttribute('cy') ?? 0),
            groupStack,
            emuToPx,
          );
          out.push({ kind: 'image', x, y, w, h, mediaPath: target });
        }
      }
    };

    walk(spTree, []);
    return out;
  };

  const layoutCache = new Map<string, CachedLayoutData>();

  for (let i = 0; i < slidePaths.length; i++) {
    const slidePath = slidePaths[i];
    const slideXml = await zip.file(slidePath)?.async('string');
    if (!slideXml) continue;

    const relsPath = slidePath.replace('ppt/slides/', 'ppt/slides/_rels/') + '.rels';
    const relsStr = await zip.file(relsPath)?.async('string');
    const { byId: slideRels, byType: slideRelsByType } = parseRelsWithTypes(relsStr ?? null, slidePath);

    const layoutPath = slideRelsByType.get(
      'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout',
    );
    let layoutData: CachedLayoutData = {
      placeholders: new Map(),
      masterTxStyles: { titleStyle: new Map(), bodyStyle: new Map(), otherStyle: new Map() },
      decorativeElements: [],
    };
    if (layoutPath) {
      if (!layoutCache.has(layoutPath)) {
        const merged = new Map<string, PlaceholderInfo>();
        const layoutRelsPath =
          layoutPath.replace('ppt/slideLayouts/', 'ppt/slideLayouts/_rels/') + '.rels';
        const layoutRelsStr = await zip.file(layoutRelsPath)?.async('string');
        const { byId: layoutRels, byType: layoutRelsByType } = parseRelsWithTypes(
          layoutRelsStr ?? null,
          layoutPath,
        );
        const masterPath = layoutRelsByType.get(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster',
        );
        let masterTxStyles = {
          titleStyle: new Map<number, TextLevelStyle>(),
          bodyStyle: new Map<number, TextLevelStyle>(),
          otherStyle: new Map<number, TextLevelStyle>(),
        };
        let bgColor: string | undefined;
        let bgImage: string | undefined;
        const decorativeElements: PptxElement[] = [];

        if (masterPath) {
          const mXml = await zip.file(masterPath)?.async('string');
          const mRelsPath =
            masterPath.replace('ppt/slideMasters/', 'ppt/slideMasters/_rels/') + '.rels';
          const mRelsStr = await zip.file(mRelsPath)?.async('string');
          const mRels = parseRelsWithTypes(mRelsStr ?? null, masterPath).byId;
          masterTxStyles = parseMasterTxStyles(mXml, schemeMap, emuToPx);
          for (const [k, v] of parsePlaceholderInfos(mXml, emuToPx, schemeMap)) merged.set(k, v);
          if (mXml) {
            const mBg = parseBackground(parseXml(mXml), mRels, media, schemeMap);
            bgColor = mBg.color ?? bgColor;
            bgImage = mBg.image ?? bgImage;
          }
          decorativeElements.push(...collectDecorativeElements(mXml, mRels));
        }

        const lXml = await zip.file(layoutPath)?.async('string');
        for (const [k, v] of parsePlaceholderInfos(lXml, emuToPx, schemeMap)) {
          const prev = merged.get(k);
          merged.set(k, {
            x: v.w > 0 ? v.x : (prev?.x ?? 0),
            y: v.h > 0 ? v.y : (prev?.y ?? 0),
            w: v.w > 0 ? v.w : (prev?.w ?? 0),
            h: v.h > 0 ? v.h : (prev?.h ?? 0),
            levels: mergeLevelStyles(prev?.levels, v.levels),
            anchor: v.anchor ?? prev?.anchor,
          });
        }
        if (lXml) {
          const lBg = parseBackground(parseXml(lXml), layoutRels, media, schemeMap);
          bgColor = lBg.color ?? bgColor;
          bgImage = lBg.image ?? bgImage;
        }
        decorativeElements.push(...collectDecorativeElements(lXml, layoutRels));

        layoutCache.set(layoutPath, {
          placeholders: merged,
          masterTxStyles,
          bgColor,
          bgImage,
          decorativeElements,
        });
      }
      layoutData = layoutCache.get(layoutPath)!;
    }

    const slideDoc = parseXml(slideXml);
    const showMasterSp = slideDoc.documentElement.getAttribute('showMasterSp') !== '0';
    const sBg = parseBackground(slideDoc, slideRels, media, schemeMap);
    const bgColor = sBg.color ?? layoutData.bgColor ?? '#ffffff';
    const bgImage = sBg.image ?? layoutData.bgImage;

    const spTree = getElementsByLocalName(slideDoc, 'spTree')[0];
    const elements: PptxElement[] = showMasterSp ? [...layoutData.decorativeElements] : [];
    let bodyStackCount = 0;
    let detectedTitle = '';

    const parseBorderSide = (lnEl: Element | null | undefined): PptxBorderSide | undefined => {
      if (!lnEl) return undefined;
      if (getDirectChildrenByLocalName(lnEl, 'noFill').length > 0) {
        return { none: true };
      }
      const color = parseColorElement(lnEl, schemeMap);
      const width = lnEl.getAttribute('w') ? Math.max(0.6, Number(lnEl.getAttribute('w')) * emuToPx) : 1;
      return color ? { color, width } : undefined;
    };

    const parseCustomPaths = (
      custGeom: Element | null,
      originX: number,
      originY: number,
      shapeW: number,
      shapeH: number,
      xfrmEl?: Element | null,
    ): Array<Array<{ x: number; y: number }>> | undefined => {
      if (!custGeom) return undefined;
      const pathLst = getFirstDescendant(custGeom, 'pathLst');
      if (!pathLst) return undefined;
      const rotAttr = xfrmEl?.getAttribute('rot');
      const rotRad = rotAttr ? (Number(rotAttr) / 60000) * (Math.PI / 180) : 0;
      const flipH = xfrmEl?.getAttribute('flipH') === '1';
      const flipV = xfrmEl?.getAttribute('flipV') === '1';
      const cx = originX + shapeW * 0.5;
      const cy = originY + shapeH * 0.5;
      const cosR = rotRad ? Math.cos(rotRad) : 1;
      const sinR = rotRad ? Math.sin(rotRad) : 0;
      const transformPt = (px: number, py: number) => {
        let dx = px - cx;
        let dy = py - cy;
        if (flipH) dx = -dx;
        if (flipV) dy = -dy;
        if (rotRad) {
          const rx = dx * cosR - dy * sinR;
          const ry = dx * sinR + dy * cosR;
          dx = rx;
          dy = ry;
        }
        return { x: cx + dx, y: cy + dy };
      };
      const out: Array<Array<{ x: number; y: number }>> = [];

      for (const pathEl of getDirectChildrenByLocalName(pathLst, 'path')) {
        const pw = Number(pathEl.getAttribute('w') ?? 0);
        const ph = Number(pathEl.getAttribute('h') ?? 0);
        const sx = pw > 0 ? shapeW / pw : emuToPx;
        const sy = ph > 0 ? shapeH / ph : emuToPx;
        let pts: Array<{ x: number; y: number }> = [];

        for (let pi = 0; pi < pathEl.children.length; pi++) {
          const cmd = pathEl.children[pi];
          if (cmd.localName === 'moveTo') {
            if (pts.length >= 2) out.push(pts);
            pts = [];
            const pt = getFirstDescendant(cmd, 'pt');
            if (pt) {
              pts.push(
                transformPt(
                  originX + Number(pt.getAttribute('x') ?? 0) * sx,
                  originY + Number(pt.getAttribute('y') ?? 0) * sy,
                ),
              );
            }
          } else if (cmd.localName === 'lnTo') {
            const pt = getFirstDescendant(cmd, 'pt');
            if (pt) {
              pts.push(
                transformPt(
                  originX + Number(pt.getAttribute('x') ?? 0) * sx,
                  originY + Number(pt.getAttribute('y') ?? 0) * sy,
                ),
              );
            }
          } else if (cmd.localName === 'close' && pts.length >= 2) {
            pts.push({ ...pts[0] });
          }
        }
        if (pts.length >= 2) out.push(pts);
      }
      return out.length > 0 ? out : undefined;
    };

    const collectFromContainer = (container: Element, groupStack: GroupTransform[]) => {
      for (let c = 0; c < container.children.length; c++) {
        const node = container.children[c];

        if (node.localName === 'AlternateContent') {
          const choice = getDirectChildrenByLocalName(node, 'Choice')[0];
          const fallback = getDirectChildrenByLocalName(node, 'Fallback')[0];
          const beforeCount = elements.length;
          if (choice) collectFromContainer(choice, groupStack);
          if (elements.length === beforeCount && fallback) {
            collectFromContainer(fallback, groupStack);
          }
          continue;
        }

        if (node.localName === 'grpSp') {
          const grpSpPr = getDirectChildrenByLocalName(node, 'grpSpPr')[0] ?? null;
          const xfrm = grpSpPr ? getFirstDescendant(grpSpPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          const chOff = xfrm ? getFirstDescendant(xfrm, 'chOff') : null;
          const chExt = xfrm ? getFirstDescendant(xfrm, 'chExt') : null;
          const nextStack =
            off && ext && chOff && chExt
              ? [
                  ...groupStack,
                  {
                    offX: Number(off.getAttribute('x') ?? 0),
                    offY: Number(off.getAttribute('y') ?? 0),
                    extX: Number(ext.getAttribute('cx') ?? 0),
                    extY: Number(ext.getAttribute('cy') ?? 0),
                    chOffX: Number(chOff.getAttribute('x') ?? 0),
                    chOffY: Number(chOff.getAttribute('y') ?? 0),
                    chExtX: Number(chExt.getAttribute('cx') ?? 0),
                    chExtY: Number(chExt.getAttribute('cy') ?? 0),
                  },
                ]
              : groupStack;
          collectFromContainer(node, nextStack);
          continue;
        }

        if (node.localName === 'sp') {
          const spPr = getDirectChildrenByLocalName(node, 'spPr')[0] ?? null;
          const xfrm = spPr ? getFirstDescendant(spPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;

          const phEl = getFirstDescendant(node, 'ph');
          const phType = phEl?.getAttribute('type') ?? '';
          const phIdx = phEl?.getAttribute('idx') ?? '';
          const phInfo =
            (phType ? layoutData.placeholders.get(`type:${phType}`) : undefined) ??
            (phIdx ? layoutData.placeholders.get(`idx:${phIdx}`) : undefined);

          let x = 0;
          let y = 0;
          let w = 0;
          let h = 0;
          if (off && ext) {
            const mapped = mapCoordsThroughGroups(
              Number(off.getAttribute('x') ?? 0),
              Number(off.getAttribute('y') ?? 0),
              Number(ext.getAttribute('cx') ?? 0),
              Number(ext.getAttribute('cy') ?? 0),
              groupStack,
              emuToPx,
            );
            x = mapped.x;
            y = mapped.y;
            w = mapped.w;
            h = mapped.h;
          } else if (phInfo && phInfo.w > 0) {
            x = phInfo.x;
            y = phInfo.y;
            w = phInfo.w;
            h = phInfo.h;
          } else if (/title/i.test(phType)) {
            x = 48;
            y = 36;
            w = LOGICAL_WIDTH - 96;
            h = 110;
          } else {
            x = 48;
            y = 164 + bodyStackCount * 90;
            w = LOGICAL_WIDTH - 96;
            h = Math.max(120, logicalHeight - y - 40);
            bodyStackCount++;
          }

          const spStyle = getDirectChildrenByLocalName(node, 'style')[0] ?? null;
          const hasNoFill = spPr ? getDirectChildrenByLocalName(spPr, 'noFill').length > 0 : false;
          const blipFillEl = spPr ? getDirectChildrenByLocalName(spPr, 'blipFill')[0] ?? null : null;
          const blipEl = blipFillEl ? getFirstDescendant(blipFillEl, 'blip') : null;
          const blipRId =
            blipEl?.getAttribute('r:embed') ||
            blipEl?.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed',
            );
          const blipTarget = blipRId ? slideRels.get(blipRId) : undefined;
          const fillImagePath = blipTarget && media.has(blipTarget) ? blipTarget : undefined;

          const solidFill = spPr ? getDirectChildrenByLocalName(spPr, 'solidFill')[0] ?? null : null;
          const gradFill = spPr ? getDirectChildrenByLocalName(spPr, 'gradFill')[0] ?? null : null;
          const fillRef = spStyle ? getDirectChildrenByLocalName(spStyle, 'fillRef')[0] ?? null : null;
          const fillColor = hasNoFill
            ? undefined
            : (parseColorElement(solidFill, schemeMap) ??
              parseColorElement(gradFill, schemeMap) ??
              (fillRef && fillRef.getAttribute('idx') !== '0'
                ? parseColorElement(fillRef, schemeMap)
                : undefined));

          const ln = spPr ? getDirectChildrenByLocalName(spPr, 'ln')[0] ?? null : null;
          const hasNoLine = ln ? getDirectChildrenByLocalName(ln, 'noFill').length > 0 : false;
          const lnRef = spStyle ? getDirectChildrenByLocalName(spStyle, 'lnRef')[0] ?? null : null;
          const strokeColor = hasNoLine
            ? undefined
            : (parseColorElement(ln, schemeMap) ??
              (lnRef && lnRef.getAttribute('idx') !== '0'
                ? parseColorElement(lnRef, schemeMap)
                : undefined));
          const strokeWidth = ln?.getAttribute('w') ? Number(ln.getAttribute('w')) * emuToPx : undefined;
          const prstGeom = spPr ? getFirstDescendant(spPr, 'prstGeom') : null;
          const geom = prstGeom?.getAttribute('prst') ?? undefined;
          const custGeom = spPr ? getDirectChildrenByLocalName(spPr, 'custGeom')[0] ?? null : null;
          const customPaths = parseCustomPaths(custGeom, x, y, w, h, xfrm);

          const fontRefEl = spStyle ? getDirectChildrenByLocalName(spStyle, 'fontRef')[0] ?? null : null;
          const shapeFontColor = parseColorElement(fontRefEl, schemeMap);

          const isBodyPlaceholder = phType === 'body' || phType === 'obj' || (Boolean(phEl) && phType === '');
          const masterLevels = /title/i.test(phType) && phType !== 'subTitle'
            ? layoutData.masterTxStyles.titleStyle
            : phEl
              ? layoutData.masterTxStyles.bodyStyle
              : layoutData.masterTxStyles.otherStyle;
          const inheritedLevels = mergeLevelStyles(masterLevels, phInfo?.levels);

          const txBody = getDirectChildrenByLocalName(node, 'txBody')[0] ?? null;
          const bodyProps = parseBodyProps(txBody, emuToPx);
          const anchor = bodyProps.anchor ?? phInfo?.anchor;
          const paragraphs = parseParagraphs(
            txBody,
            emuToPx,
            isBodyPlaceholder && !geom,
            schemeMap,
            inheritedLevels,
            phType,
            shapeFontColor,
          );

          if (/title/i.test(phType) && paragraphs.length > 0 && !detectedTitle) {
            const txt = paragraphs
              .map((p) => p.runs.map((r) => r.text).join(''))
              .join(' ')
              .replace(/\s+/g, ' ')
              .trim();
            if (txt && !/^\d+$/.test(txt)) {
              detectedTitle = txt.slice(0, 100);
            }
          }

          if (fillColor || fillImagePath || strokeColor || customPaths || paragraphs.some((p) => p.runs.length > 0)) {
            elements.push({
              kind: 'shape',
              geom,
              x,
              y,
              w,
              h,
              fillColor,
              fillImagePath,
              strokeColor,
              strokeWidth,
              customPaths,
              anchor,
              lInsPx: bodyProps.lInsPx,
              tInsPx: bodyProps.tInsPx,
              rInsPx: bodyProps.rInsPx,
              bInsPx: bodyProps.bInsPx,
              spcFirstLastPara: bodyProps.spcFirstLastPara,
              fontScale: bodyProps.fontScale,
              lnSpcReduction: bodyProps.lnSpcReduction,
              isBoundedBox: Boolean(fillColor || strokeColor || bodyProps.hasExplicitFit),
              paragraphs,
            });
          }
        } else if (node.localName === 'cxnSp') {
          const spPr = getDirectChildrenByLocalName(node, 'spPr')[0] ?? null;
          const xfrm = spPr ? getFirstDescendant(spPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          if (!off || !ext) continue;
          const ln = spPr ? getDirectChildrenByLocalName(spPr, 'ln')[0] ?? null : null;
          const strokeColor = parseColorElement(ln, schemeMap) ?? '#334155';
          const strokeWidth = ln?.getAttribute('w') ? Number(ln.getAttribute('w')) * emuToPx : 2;
          const mapped = mapCoordsThroughGroups(
            Number(off.getAttribute('x') ?? 0),
            Number(off.getAttribute('y') ?? 0),
            Number(ext.getAttribute('cx') ?? 0),
            Number(ext.getAttribute('cy') ?? 0),
            groupStack,
            emuToPx,
          );
          elements.push({
            kind: 'shape',
            geom: 'line',
            x: mapped.x,
            y: mapped.y,
            w: mapped.w,
            h: mapped.h,
            strokeColor,
            strokeWidth,
            paragraphs: [],
          });
        } else if (node.localName === 'pic') {
          const spPr = getDirectChildrenByLocalName(node, 'spPr')[0] ?? null;
          const xfrm = spPr ? getFirstDescendant(spPr, 'xfrm') : null;
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          const blip = getFirstDescendant(node, 'blip');
          const rId =
            blip?.getAttribute('r:embed') ||
            blip?.getAttributeNS(
              'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
              'embed',
            );
          if (!off || !ext || !rId) continue;

          const target = slideRels.get(rId);
          if (!target || !media.has(target)) continue;

          const mapped = mapCoordsThroughGroups(
            Number(off.getAttribute('x') ?? 0),
            Number(off.getAttribute('y') ?? 0),
            Number(ext.getAttribute('cx') ?? 0),
            Number(ext.getAttribute('cy') ?? 0),
            groupStack,
            emuToPx,
          );

          elements.push({
            kind: 'image',
            x: mapped.x,
            y: mapped.y,
            w: mapped.w,
            h: mapped.h,
            mediaPath: target,
          });
        } else if (node.localName === 'graphicFrame') {
          const xfrm = getFirstDescendant(node, 'xfrm');
          const off = xfrm ? getFirstDescendant(xfrm, 'off') : null;
          const ext = xfrm ? getFirstDescendant(xfrm, 'ext') : null;
          if (!off || !ext) continue;

          const mapped = mapCoordsThroughGroups(
            Number(off.getAttribute('x') ?? 0),
            Number(off.getAttribute('y') ?? 0),
            Number(ext.getAttribute('cx') ?? 0),
            Number(ext.getAttribute('cy') ?? 0),
            groupStack,
            emuToPx,
          );
          const { x, y, w, h } = mapped;

          const tbl = getFirstDescendant(node, 'tbl');
          if (tbl) {
            const gridCols = getElementsByLocalName(tbl, 'gridCol');
            const colWidths = gridCols.map((gc) => Number(gc.getAttribute('w') ?? 0) * emuToPx);
            const trEls = getDirectChildrenByLocalName(tbl, 'tr');
            const rowHeights: number[] = [];
            const rows: PptxTableCell[][] = [];

            for (const tr of trEls) {
              rowHeights.push(Number(tr.getAttribute('h') ?? 360000) * emuToPx);
              const rowCells: PptxTableCell[] = [];
              for (const tc of getDirectChildrenByLocalName(tr, 'tc')) {
                const tcPr = getDirectChildrenByLocalName(tc, 'tcPr')[0] ?? null;
                const fill = tcPr ? getDirectChildrenByLocalName(tcPr, 'solidFill')[0] ?? null : null;
                const fillColor = parseColorElement(fill, schemeMap);
                const borderLeft = parseBorderSide(tcPr ? getDirectChildrenByLocalName(tcPr, 'lnL')[0] : null);
                const borderRight = parseBorderSide(tcPr ? getDirectChildrenByLocalName(tcPr, 'lnR')[0] : null);
                const borderTop = parseBorderSide(tcPr ? getDirectChildrenByLocalName(tcPr, 'lnT')[0] : null);
                const borderBottom = parseBorderSide(tcPr ? getDirectChildrenByLocalName(tcPr, 'lnB')[0] : null);
                const txBody = getDirectChildrenByLocalName(tc, 'txBody')[0] ?? null;
                const paras = parseParagraphs(txBody, emuToPx, false, schemeMap);
                const paragraphs: PptxTableCellParagraph[] = paras
                  .map((p) => ({
                    text: p.runs.map((r) => r.text).join(''),
                    bullet: p.bullet && !p.continuation,
                    bulletPrefix: p.bulletPrefix,
                    level: p.level,
                  }))
                  .filter((p) => p.text.trim().length > 0);
                const text = paragraphs.map((p) => p.text).join('\n');
                const firstRun = paras.find((p) => p.runs.length > 0)?.runs[0];
                const rowSpan = Math.max(1, Number(tc.getAttribute('rowSpan') ?? 1) || 1);
                const gridSpan = Math.max(1, Number(tc.getAttribute('gridSpan') ?? 1) || 1);
                const merged =
                  tc.getAttribute('hMerge') === '1' ||
                  tc.getAttribute('hMerge') === 'true' ||
                  tc.getAttribute('vMerge') === '1' ||
                  tc.getAttribute('vMerge') === 'true';
                rowCells.push({
                  text,
                  paragraphs,
                  rowSpan,
                  gridSpan,
                  merged,
                  fillColor,
                  bold: firstRun?.bold ?? false,
                  color: firstRun?.color ?? '#1c1f24',
                  fontSizePt: firstRun?.fontSizePt ?? 11,
                  borderTop,
                  borderBottom,
                  borderLeft,
                  borderRight,
                });
              }
              rows.push(rowCells);
            }

            elements.push({
              kind: 'table',
              x,
              y,
              w,
              h,
              colWidths,
              rowHeights,
              rows,
            });
            continue;
          }

          // SmartArt Diagram (<dgm:relIds r:dm="..." .../>) -> ppt/diagrams/drawingN.xml
          const relIds = getFirstDescendant(node, 'relIds');
          if (relIds) {
            const dmId =
              relIds.getAttribute('r:dm') ||
              relIds.getAttributeNS(
                'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
                'dm',
              );
            const dmTarget = dmId ? slideRels.get(dmId) : undefined;
            const dmNum = dmTarget?.match(/data(\d+)\.xml$/i)?.[1];
            const drawingPath =
              (dmNum ? `ppt/diagrams/drawing${dmNum}.xml` : undefined) ??
              slideRelsByType.get('http://schemas.microsoft.com/office/2007/relationships/diagramDrawing');
            const drawingXml = drawingPath ? diagramDrawings.get(drawingPath) : undefined;
            if (!drawingXml) continue;

            const dDoc = parseXml(drawingXml);
            const dSpTree = getElementsByLocalName(dDoc, 'spTree')[0];
            if (!dSpTree) continue;

            for (const dsp of getDirectChildrenByLocalName(dSpTree, 'sp')) {
              const dSpPr = getDirectChildrenByLocalName(dsp, 'spPr')[0] ?? null;
              const dXfrm = dSpPr ? getFirstDescendant(dSpPr, 'xfrm') : null;
              const dOff = dXfrm ? getFirstDescendant(dXfrm, 'off') : null;
              const dExt = dXfrm ? getFirstDescendant(dXfrm, 'ext') : null;
              if (!dOff || !dExt) continue;

              const sx = x + Number(dOff.getAttribute('x') ?? 0) * emuToPx;
              const sy = y + Number(dOff.getAttribute('y') ?? 0) * emuToPx;
              const sw = Number(dExt.getAttribute('cx') ?? 0) * emuToPx;
              const sh = Number(dExt.getAttribute('cy') ?? 0) * emuToPx;

              const dStyle = getDirectChildrenByLocalName(dsp, 'style')[0] ?? null;
              const dNoFill = dSpPr ? getDirectChildrenByLocalName(dSpPr, 'noFill').length > 0 : false;
              const dSolidFill = dSpPr ? getDirectChildrenByLocalName(dSpPr, 'solidFill')[0] ?? null : null;
              const dGradFill = dSpPr ? getDirectChildrenByLocalName(dSpPr, 'gradFill')[0] ?? null : null;
              const dFillRef = dStyle ? getDirectChildrenByLocalName(dStyle, 'fillRef')[0] ?? null : null;
              const dFillColor = dNoFill
                ? undefined
                : (parseColorElement(dSolidFill, schemeMap) ??
                  parseColorElement(dGradFill, schemeMap) ??
                  (dFillRef && dFillRef.getAttribute('idx') !== '0'
                    ? parseColorElement(dFillRef, schemeMap)
                    : undefined));

              const dLn = dSpPr ? getDirectChildrenByLocalName(dSpPr, 'ln')[0] ?? null : null;
              const dNoLine = dLn ? getDirectChildrenByLocalName(dLn, 'noFill').length > 0 : false;
              const dLnRef = dStyle ? getDirectChildrenByLocalName(dStyle, 'lnRef')[0] ?? null : null;
              const dStrokeColor = dNoLine
                ? undefined
                : (parseColorElement(dLn, schemeMap) ??
                  (dLnRef && dLnRef.getAttribute('idx') !== '0'
                    ? parseColorElement(dLnRef, schemeMap)
                    : undefined));
              const dStrokeWidth = dLn?.getAttribute('w') ? Number(dLn.getAttribute('w')) * emuToPx : undefined;
              const dGeom = dSpPr ? getFirstDescendant(dSpPr, 'prstGeom')?.getAttribute('prst') ?? undefined : undefined;
              const dCustGeom = dSpPr ? getDirectChildrenByLocalName(dSpPr, 'custGeom')[0] ?? null : null;
              const dCustomPaths = parseCustomPaths(dCustGeom, sx, sy, sw, sh, dXfrm);

              const dTxXfrm = getDirectChildrenByLocalName(dsp, 'txXfrm')[0] ?? null;
              const dTxOff = dTxXfrm ? getFirstDescendant(dTxXfrm, 'off') : null;
              const dTxExt = dTxXfrm ? getFirstDescendant(dTxXfrm, 'ext') : null;
              const dTxBox =
                dTxOff && dTxExt && Number(dTxExt.getAttribute('cx') ?? 0) > 0 && Number(dTxExt.getAttribute('cy') ?? 0) > 0
                  ? {
                      x: x + Number(dTxOff.getAttribute('x') ?? 0) * emuToPx,
                      y: y + Number(dTxOff.getAttribute('y') ?? 0) * emuToPx,
                      w: Number(dTxExt.getAttribute('cx') ?? 0) * emuToPx,
                      h: Number(dTxExt.getAttribute('cy') ?? 0) * emuToPx,
                    }
                  : undefined;

              const dFontRef = dStyle ? getDirectChildrenByLocalName(dStyle, 'fontRef')[0] ?? null : null;
              const dFontColor = parseColorElement(dFontRef, schemeMap);
              const dTxBody = getDirectChildrenByLocalName(dsp, 'txBody')[0] ?? null;
              const dBodyProps = parseBodyProps(dTxBody, emuToPx);
              const dParas = parseParagraphs(
                dTxBody,
                emuToPx,
                false,
                schemeMap,
                undefined,
                '',
                dFontColor,
              );

              if (dFillColor || dStrokeColor || dCustomPaths || dParas.some((p) => p.runs.length > 0)) {
                elements.push({
                  kind: 'shape',
                  geom: dGeom,
                  x: sx,
                  y: sy,
                  w: sw,
                  h: sh,
                  fillColor: dFillColor,
                  strokeColor: dStrokeColor,
                  strokeWidth: dStrokeWidth,
                  customPaths: dCustomPaths,
                  anchor: dBodyProps.anchor,
                  lInsPx: dBodyProps.lInsPx,
                  tInsPx: dBodyProps.tInsPx,
                  rInsPx: dBodyProps.rInsPx,
                  bInsPx: dBodyProps.bInsPx,
                  spcFirstLastPara: dBodyProps.spcFirstLastPara,
                  fontScale: dBodyProps.fontScale,
                  lnSpcReduction: dBodyProps.lnSpcReduction,
                  txBox: dTxBox,
                  isBoundedBox: true,
                  paragraphs: dParas,
                });
              }
            }
          }
        }
      }
    };

    if (spTree) {
      collectFromContainer(spTree, []);
    }

    if (elements.length === 0) {
      const rawTexts = getElementsByLocalName(slideDoc, 't')
        .map((t) => (t.textContent ?? '').trim())
        .filter(Boolean);
      if (rawTexts.length > 0) {
        elements.push({
          kind: 'shape',
          x: 48,
          y: 48,
          w: LOGICAL_WIDTH - 96,
          h: logicalHeight - 96,
          paragraphs: rawTexts.map((txt) => ({
            align: 'left',
            bullet: false,
            level: 0,
            runs: [{ text: txt, fontSizePt: 18, bold: false, italic: false, color: '#1c1f24' }],
          })),
        });
      }
    }

    if (!detectedTitle) {
      for (const el of elements) {
        if (el.kind === 'shape' && el.y < logicalHeight * 0.45 && el.paragraphs.length > 0) {
          const txt = el.paragraphs
            .map((p) => p.runs.map((r) => r.text).join(''))
            .join(' ')
            .replace(/\s+/g, ' ')
            .trim();
          if (txt && !/^\d+$/.test(txt)) {
            detectedTitle = txt.slice(0, 100);
            break;
          }
        }
      }
    }

    slides.push({
      index: i,
      width: LOGICAL_WIDTH,
      height: logicalHeight,
      backgroundColor: bgColor,
      backgroundImage: bgImage,
      title: detectedTitle || `Slide ${i + 1}`,
      elements,
    });
  }

  return { slides, sections, media };
}

export async function extractPptxOutline(
  buffer: ArrayBuffer | Uint8Array,
): Promise<PptxOutlineItem[]> {
  const pkg = await parsePptxPackage(buffer);
  const items: PptxOutlineItem[] = [];

  if (pkg.sections.length > 0) {
    const sectionStarts = new Map<number, string[]>();
    for (const sec of pkg.sections) {
      const first = sec.slideNumbers[0];
      if (!first) continue;
      const list = sectionStarts.get(first) ?? [];
      list.push(sec.name);
      sectionStarts.set(first, list);
    }

    for (const slide of pkg.slides) {
      const slideNumber = slide.index + 1;
      const secNames = sectionStarts.get(slideNumber);
      if (secNames) {
        for (const secName of secNames) {
          items.push({ title: secName, level: 1, slideNumber, isSection: true });
        }
      }
      items.push({
        title: slide.title?.trim() || `Slide ${slideNumber}`,
        level: 2,
        slideNumber,
        isSection: false,
      });
    }
    return items;
  }

  for (const slide of pkg.slides) {
    const slideNumber = slide.index + 1;
    items.push({
      title: slide.title?.trim() || `Slide ${slideNumber}`,
      level: 1,
      slideNumber,
      isSection: false,
    });
  }
  return items;
}

function tableCellBulletGlyph(para: PptxTableCellParagraph): string {
  const raw = (para.bulletPrefix ?? '•').trim();
  // Symbol/Wingdings bullets are private-use code points with no glyph in web fonts.
  return raw.replace(/[-]/g, '•') || '•';
}

function wrapTextLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  if (!text) return [];
  const words = text.split(/\s+/);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const test = line ? `${line} ${word}` : word;
    if (ctx.measureText(test).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else {
      line = test;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export async function loadPptxFromBuffer(
  buffer: ArrayBuffer | Uint8Array,
  name: string,
): Promise<PrintoutDocument> {
  const pkg = await parsePptxPackage(buffer);
  const blobUrls: string[] = [];
  const imageCache = new Map<string, HTMLImageElement>();

  const loadImageForMedia = async (mediaPath: string): Promise<HTMLImageElement | null> => {
    if (imageCache.has(mediaPath)) return imageCache.get(mediaPath)!;
    const entry = pkg.media.get(mediaPath);
    if (!entry) return null;
    const copy = new Uint8Array(entry.bytes.byteLength);
    copy.set(entry.bytes);
    const blob = new Blob([copy.buffer], { type: entry.mime });
    const url = URL.createObjectURL(blob);
    blobUrls.push(url);
    return new Promise((resolve) => {
      const img = new Image();
      img.onload = () => {
        imageCache.set(mediaPath, img);
        resolve(img);
      };
      img.onerror = () => resolve(null);
      img.src = url;
    });
  };

  return {
    id: `pptx:${name}:${pkg.slides.length}`,
    name,
    kind: 'pptx',
    pageCount: Math.max(1, pkg.slides.length),
    getPageInfo(index: number): PrintoutPageInfo {
      const slide = pkg.slides[Math.max(0, Math.min(pkg.slides.length - 1, index))];
      return {
        index: slide?.index ?? 0,
        width: slide?.width ?? LOGICAL_WIDTH,
        height: slide?.height ?? 540,
        label: `Slide ${(slide?.index ?? 0) + 1}`,
      };
    },
    async renderPage(index: number, canvas: HTMLCanvasElement, backingScale: number): Promise<void> {
      const slide = pkg.slides[Math.max(0, Math.min(pkg.slides.length - 1, index))];
      if (!slide) return;

      const pixelW = Math.max(1, Math.round(slide.width * backingScale));
      const pixelH = Math.max(1, Math.round(slide.height * backingScale));
      if (canvas.width !== pixelW) canvas.width = pixelW;
      if (canvas.height !== pixelH) canvas.height = pixelH;

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.save();
      ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
      ctx.fillStyle = slide.backgroundColor || '#ffffff';
      ctx.fillRect(0, 0, slide.width, slide.height);
      if (slide.backgroundImage) {
        const bgImg = await loadImageForMedia(slide.backgroundImage);
        if (bgImg) ctx.drawImage(bgImg, 0, 0, slide.width, slide.height);
      }

      for (const el of slide.elements) {
        if (el.kind === 'image') {
          const img = await loadImageForMedia(el.mediaPath);
          if (img) {
            ctx.drawImage(img, el.x, el.y, el.w, el.h);
          }
        } else if (el.kind === 'shape') {
          const lw = Math.max(1.2, el.strokeWidth ?? 1.5);
          ctx.save();
          if (el.fillImagePath) {
            const fillImg = await loadImageForMedia(el.fillImagePath);
            if (fillImg) ctx.drawImage(fillImg, el.x, el.y, el.w, el.h);
          }
          if (el.customPaths && el.customPaths.length > 0) {
            ctx.strokeStyle = el.strokeColor ?? '#334155';
            ctx.lineWidth = lw;
            for (const pathPts of el.customPaths) {
              if (pathPts.length < 2) continue;
              ctx.beginPath();
              ctx.moveTo(pathPts[0].x, pathPts[0].y);
              for (let pi = 1; pi < pathPts.length; pi++) {
                ctx.lineTo(pathPts[pi].x, pathPts[pi].y);
              }
              ctx.stroke();
            }
          } else if (el.geom === 'ellipse') {
            ctx.beginPath();
            ctx.ellipse(el.x + el.w * 0.5, el.y + el.h * 0.5, Math.max(1, el.w * 0.5), Math.max(1, el.h * 0.5), 0, 0, Math.PI * 2);
            if (el.fillColor) {
              ctx.fillStyle = el.fillColor;
              ctx.fill();
            }
            if (el.strokeColor) {
              ctx.strokeStyle = el.strokeColor;
              ctx.lineWidth = lw;
              ctx.stroke();
            }
          } else if (el.geom === 'triangle') {
            ctx.beginPath();
            ctx.moveTo(el.x + el.w * 0.5, el.y);
            ctx.lineTo(el.x + el.w, el.y + el.h);
            ctx.lineTo(el.x, el.y + el.h);
            ctx.closePath();
            if (el.fillColor) {
              ctx.fillStyle = el.fillColor;
              ctx.fill();
            }
            if (el.strokeColor) {
              ctx.strokeStyle = el.strokeColor;
              ctx.lineWidth = lw;
              ctx.stroke();
            }
          } else if (el.geom === 'line') {
            ctx.beginPath();
            ctx.moveTo(el.x, el.y);
            ctx.lineTo(el.x + el.w, el.y + el.h);
            ctx.strokeStyle = el.strokeColor ?? '#334155';
            ctx.lineWidth = lw;
            ctx.stroke();
          } else {
            if (el.fillColor) {
              ctx.fillStyle = el.fillColor;
              ctx.fillRect(el.x, el.y, el.w, el.h);
            }
            if (el.strokeColor) {
              ctx.strokeStyle = el.strokeColor;
              ctx.lineWidth = lw;
              ctx.strokeRect(el.x, el.y, el.w, el.h);
            }
          }
          ctx.restore();

          const tb = el.txBox ?? { x: el.x, y: el.y, w: el.w, h: el.h };
          const padL = el.lInsPx ?? 9.6;
          const padR = el.rInsPx ?? 9.6;
          const padT = el.tInsPx ?? 4.8;
          const padB = el.bInsPx ?? 4.8;
          const baseScale = el.fontScale ?? 1;
          type CanvasParaLine = {
            text: string;
            font: string;
            color: string;
            fontSize: number;
            lineH: number;
            align: 'left' | 'center' | 'right';
            drawOffsetX: number;
            bulletText?: string;
            bulletX?: number;
          };

          const layoutCanvas = (fitScale: number) => {
            const effScale = baseScale * fitScale;
            const linesOut: CanvasParaLine[] = [];
            let totalH = 0;
            let maxLineW = 0;
            const lastNonEmptyIdx = el.paragraphs.length - 1;

            el.paragraphs.forEach((para, pIdx) => {
              const suppressBef = el.spcFirstLastPara === false && pIdx === 0;
              const suppressAft = el.spcFirstLastPara === false && pIdx === lastNonEmptyIdx;
              if (para.spaceBeforePt && !suppressBef) {
                const bef = para.spaceBeforePt * fitScale;
                linesOut.push({
                  text: '',
                  font: '400 10px sans-serif',
                  color: '#1c1f24',
                  fontSize: 10,
                  lineH: bef,
                  align: para.align,
                  drawOffsetX: padL,
                });
                totalH += bef;
              }
              if (para.runs.length === 0) {
                const spH = Math.max(5, (para.emptyFontSizePt ?? 12) * effScale * 0.95);
                linesOut.push({
                  text: '',
                  font: '400 12px "Plus Jakarta Sans", sans-serif',
                  color: '#1c1f24',
                  fontSize: 12,
                  lineH: spH,
                  align: para.align,
                  drawOffsetX: padL,
                });
                totalH += spH;
                return;
              }
              const firstRun = para.runs[0];
              const fontSize = Math.max(6.5, (firstRun?.fontSizePt ?? 14) * effScale);
              const fontStyle = `${firstRun?.italic ? 'italic ' : ''}${firstRun?.bold ? '700 ' : '400 '}${fontSize}px "Plus Jakarta Sans", -apple-system, sans-serif`;
              ctx.font = fontStyle;
              const marL = para.marLPx ?? (para.level * 18);
              const rawIndent = para.indentPx ?? (para.bullet ? -16 : 0);
              const bulletLabel = para.bullet ? (para.bulletPrefix ?? '• ') : '';
              const measuredBulletW = bulletLabel ? ctx.measureText(bulletLabel).width + 2 : 0;
              const bulletXOff = padL + Math.max(0, marL + rawIndent);
              const textLeftOff = padL + Math.max(
                marL,
                bulletLabel ? Math.max(0, marL + rawIndent) + measuredBulletW : marL,
              );
              const maxW = Math.max(20, tb.w - textLeftOff - padR);
              const fullText = para.runs.map((r) => r.text).join('');
              const lines = wrapTextLines(ctx, fullText, maxW);
              const mul = para.lineSpacingMul
                ? Math.max(1.04, para.lineSpacingMul * (1 - (el.lnSpcReduction ?? 0)) * 1.1)
                : 1.22;
              const lineHeight = fontSize * mul;

              lines.forEach((line, li) => {
                maxLineW = Math.max(maxLineW, ctx.measureText(line).width);
                linesOut.push({
                  text: line,
                  font: fontStyle,
                  color: firstRun?.color ?? '#1c1f24',
                  fontSize,
                  lineH: lineHeight,
                  align: para.align,
                  drawOffsetX: textLeftOff,
                  bulletText: li === 0 && para.bullet && !para.continuation ? bulletLabel.trim() : undefined,
                  bulletX: bulletXOff,
                });
                totalH += lineHeight;
              });
              if (!suppressAft && !(el.anchor === 'middle' && pIdx === lastNonEmptyIdx)) {
                const aft =
                  para.spaceAfterPt !== undefined
                    ? para.spaceAfterPt * effScale
                    : fontSize * 0.22;
                if (aft > 0) {
                  linesOut.push({
                    text: '',
                    font: '400 10px sans-serif',
                    color: '#1c1f24',
                    fontSize: 10,
                    lineH: aft,
                    align: para.align,
                    drawOffsetX: padL,
                  });
                  totalH += aft;
                }
              }
            });
            return { linesOut, totalH, maxLineW };
          };

          const availH = Math.max(10, tb.h - padT - padB);
          const contentW = Math.max(14, tb.w - padL - padR - 4);
          let layoutRes = layoutCanvas(1);
          if (
            (el.isBoundedBox || el.fillColor || el.strokeColor) &&
            (layoutRes.totalH > availH + 1 || layoutRes.maxLineW > contentW)
          ) {
            for (const s of [0.94, 0.88, 0.82, 0.76, 0.7, 0.64, 0.58]) {
              layoutRes = layoutCanvas(s);
              if (layoutRes.totalH <= availH + 0.5 && layoutRes.maxLineW <= contentW) break;
            }
          }

          let cursorY = tb.y + padT;
          if (el.anchor === 'middle') {
            cursorY = tb.y + padT + Math.max(0, (availH - layoutRes.totalH) * 0.5);
          } else if (el.anchor === 'bottom') {
            cursorY = tb.y + Math.max(padT, tb.h - padB - layoutRes.totalH);
          }

          for (const item of layoutRes.linesOut) {
            if (item.text) {
              if (cursorY > tb.y + tb.h + 2) break;
              ctx.font = item.font;
              ctx.fillStyle = item.color;
              ctx.textBaseline = 'top';
              let drawX = tb.x + item.drawOffsetX;
              if (item.align === 'center') {
                drawX = tb.x + padL + Math.max(0, (tb.w - padL - padR - ctx.measureText(item.text).width) / 2);
              } else if (item.align === 'right') {
                drawX = tb.x + Math.max(padL, tb.w - padR - ctx.measureText(item.text).width);
              } else if (item.bulletText && item.bulletX !== undefined) {
                ctx.fillText(item.bulletText, tb.x + item.bulletX, cursorY);
              }
              ctx.fillText(item.text, drawX, cursorY);
            }
            cursorY += item.lineH;
          }
        } else if (el.kind === 'table') {
          const totalGridW = el.colWidths.reduce((a, b) => a + b, 0) || el.w;
          const scaleX = el.w / totalGridW;
          let rowY = el.y;

          for (let r = 0; r < el.rows.length; r++) {
            const row = el.rows[r];
            const fontSize = 10;
            const lineH = fontSize * 1.25;

            const wrappedCells = row.map((cell, c) => {
              const colW = (el.colWidths[c] ?? el.w / Math.max(1, row.length)) * scaleX;
              const cFont = Math.max(9, Math.min(12, Math.round(cell.fontSizePt || fontSize)));
              ctx.font = `${cell.bold ? '600 ' : '400 '}${cFont}px "Plus Jakarta Sans", sans-serif`;
              const cellParas =
                cell.paragraphs && cell.paragraphs.length > 0
                  ? cell.paragraphs
                  : cell.text.split('\n').map((t) => ({ text: t, bullet: false, level: 0 }));
              const lines = cell.merged
                ? []
                : cellParas.flatMap((para) => {
                    const label = para.bullet ? `${tableCellBulletGlyph(para)} ` : '';
                    return wrapTextLines(ctx, `${label}${para.text}`.trim(), Math.max(14, colW - 8));
                  });
              return { cell, colW, cFont, lines };
            });

            const maxLines = Math.max(0, ...wrappedCells.map((wc) => wc.lines.length));
            const rowH =
              maxLines > 0
                ? Math.max(el.rowHeights[r] ?? 22, maxLines * lineH + 8)
                : (el.rowHeights[r] ?? 22);

            let colX = el.x;
            for (const wc of wrappedCells) {
              if (wc.cell.fillColor) {
                ctx.fillStyle = wc.cell.fillColor;
                ctx.fillRect(colX, rowY, wc.colW, rowH);
              }
              const hasCustomBorders =
                wc.cell.borderTop || wc.cell.borderBottom || wc.cell.borderLeft || wc.cell.borderRight;
              if (hasCustomBorders) {
                const drawSide = (
                  side: PptxBorderSide | undefined,
                  x1: number,
                  y1: number,
                  x2: number,
                  y2: number,
                ) => {
                  if (!side || side.none || !side.color) return;
                  ctx.beginPath();
                  ctx.moveTo(x1, y1);
                  ctx.lineTo(x2, y2);
                  ctx.strokeStyle = side.color;
                  ctx.lineWidth = Math.max(0.8, side.width ?? 1);
                  ctx.stroke();
                };
                drawSide(wc.cell.borderTop, colX, rowY, colX + wc.colW, rowY);
                drawSide(wc.cell.borderBottom, colX, rowY + rowH, colX + wc.colW, rowY + rowH);
                drawSide(wc.cell.borderLeft, colX, rowY, colX, rowY + rowH);
                drawSide(wc.cell.borderRight, colX + wc.colW, rowY, colX + wc.colW, rowY + rowH);
              } else {
                ctx.strokeStyle = 'rgba(28, 31, 36, 0.18)';
                ctx.lineWidth = 0.8;
                ctx.strokeRect(colX, rowY, wc.colW, rowH);
              }

              ctx.font = `${wc.cell.bold ? '600 ' : '400 '}${wc.cFont}px "Plus Jakarta Sans", sans-serif`;
              ctx.fillStyle = wc.cell.color || '#1c1f24';
              ctx.textBaseline = 'top';
              let ty = rowY + 4;
              for (const line of wc.lines) {
                ctx.fillText(line, colX + 4, ty);
                ty += wc.cFont * 1.22;
              }
              colX += wc.colW;
            }
            rowY += rowH;
          }
        }
      }

      ctx.restore();
    },
    async extractAllText(): Promise<string> {
      return pkg.slides
        .map((s) =>
          s.elements
            .flatMap((el) => {
              if (el.kind === 'shape') {
                return el.paragraphs.map((p) => p.runs.map((r) => r.text).join(''));
              }
              if (el.kind === 'table') {
                return el.rows.flatMap((r) => r.map((c) => c.text));
              }
              return [];
            })
            .join(' '),
        )
        .join('\n');
    },
    dispose(): void {
      imageCache.clear();
      for (const u of blobUrls) URL.revokeObjectURL(u);
    },
  };
}

export async function loadPptxFromUrl(url: string, name: string): Promise<PrintoutDocument> {
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to fetch PPTX (${res.status}): ${url}`);
  }
  const buf = await res.arrayBuffer();
  return loadPptxFromBuffer(buf, name);
}
