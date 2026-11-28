import { buildStrokeOutline, resolveStrokeRenderColor, type StrokeOutline } from './geometry';
import type { InkStroke, PaperTemplate, PenTool } from './types';

const outlineCache = new WeakMap<
  InkStroke,
  { size: number; tool: PenTool; outline: StrokeOutline }
>();

let cachedGraphiteCanvas: HTMLCanvasElement | null = null;

function getGraphitePattern(ctx: CanvasRenderingContext2D, color: string): CanvasPattern | null {
  if (typeof document === 'undefined') return null;
  if (!cachedGraphiteCanvas) {
    cachedGraphiteCanvas = document.createElement('canvas');
    cachedGraphiteCanvas.width = 48;
    cachedGraphiteCanvas.height = 48;
  }
  const pCtx = cachedGraphiteCanvas.getContext('2d');
  if (!pCtx) return null;

  pCtx.clearRect(0, 0, 48, 48);
  pCtx.fillStyle = color;
  for (let y = 0; y < 48; y += 2) {
    for (let x = 0; x < 48; x += 2) {
      const hash = ((x * 73856093) ^ (y * 19349663)) & 255;
      if (hash > 24) {
        pCtx.globalAlpha = hash > 140 ? 0.98 : 0.82;
        pCtx.fillRect(x, y, 1.8, 1.8);
      }
    }
  }
  pCtx.globalAlpha = 1;
  return ctx.createPattern(cachedGraphiteCanvas, 'repeat');
}

export interface DrawStrokeOptions {
  darkPaper?: boolean;
  offsetX?: number;
  offsetY?: number;
}

export function drawStroke(
  ctx: CanvasRenderingContext2D,
  stroke: InkStroke,
  options?: DrawStrokeOptions,
): void {
  const darkPaper = options?.darkPaper ?? false;
  const ox = options?.offsetX ?? 0;
  const oy = options?.offsetY ?? 0;
  const color = resolveStrokeRenderColor(stroke.color, stroke.tool, darkPaper);

  if (stroke.tool === 'highlighter') {
    const pts = stroke.points;
    if (pts.length === 0) return;
    ctx.save();
    if (ox !== 0 || oy !== 0) {
      ctx.translate(ox, oy);
    }
    ctx.globalAlpha = 1;
    ctx.strokeStyle = color;
    ctx.fillStyle = color;
    ctx.lineWidth = Math.max(2, stroke.size);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    if (pts.length === 1) {
      ctx.beginPath();
      ctx.arc(pts[0].x, pts[0].y, Math.max(1, stroke.size * 0.5), 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
      return;
    }

    ctx.beginPath();
    ctx.moveTo(pts[0].x, pts[0].y);
    if (pts.length === 2) {
      ctx.lineTo(pts[1].x, pts[1].y);
    } else {
      for (let i = 1; i < pts.length - 1; i++) {
        const mx = (pts[i].x + pts[i + 1].x) * 0.5;
        const my = (pts[i].y + pts[i + 1].y) * 0.5;
        ctx.quadraticCurveTo(pts[i].x, pts[i].y, mx, my);
      }
      const last = pts[pts.length - 1];
      ctx.lineTo(last.x, last.y);
    }
    ctx.stroke();
    ctx.restore();
    return;
  }

  let outline: StrokeOutline;
  if (stroke.id !== 'live') {
    const cached = outlineCache.get(stroke);
    if (cached && cached.size === stroke.size && cached.tool === stroke.tool) {
      outline = cached.outline;
    } else {
      outline = buildStrokeOutline(stroke.points, stroke.tool, stroke.size);
      outlineCache.set(stroke, { size: stroke.size, tool: stroke.tool, outline });
    }
  } else {
    outline = buildStrokeOutline(stroke.points, stroke.tool, stroke.size);
  }

  ctx.save();
  if (ox !== 0 || oy !== 0) {
    ctx.translate(ox, oy);
  }

  let alpha = stroke.opacity;
  if (stroke.tool === 'pencil') {
    const avgTilt =
      stroke.points.reduce((acc, pt) => acc + Math.hypot(pt.tx, pt.ty), 0) /
      Math.max(1, stroke.points.length);
    const tiltSoftening = Math.min(0.16, (avgTilt / 60) * 0.16);
    alpha = Math.max(0.76, stroke.opacity - tiltSoftening);
  }
  ctx.globalAlpha = alpha;
  ctx.fillStyle = color;

  if (outline.isDot && outline.dotCenter && outline.dotRadius !== undefined) {
    ctx.beginPath();
    ctx.arc(outline.dotCenter.x, outline.dotCenter.y, outline.dotRadius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
    return;
  }

  const { left, right } = outline;
  if (left.length < 2 || right.length < 2) {
    ctx.restore();
    return;
  }

  ctx.beginPath();
  ctx.moveTo(left[0].x, left[0].y);

  for (let i = 1; i < left.length - 1; i++) {
    const mx = (left[i].x + left[i + 1].x) * 0.5;
    const my = (left[i].y + left[i + 1].y) * 0.5;
    ctx.quadraticCurveTo(left[i].x, left[i].y, mx, my);
  }
  const lastL = left[left.length - 1];
  const lastR = right[right.length - 1];
  ctx.lineTo(lastL.x, lastL.y);

  const endCenterX = (lastL.x + lastR.x) * 0.5;
  const endCenterY = (lastL.y + lastR.y) * 0.5;
  const endRadius = Math.hypot(lastL.x - lastR.x, lastL.y - lastR.y) * 0.5;
  const endAngle = Math.atan2(lastL.y - endCenterY, lastL.x - endCenterX);
  if (endRadius > 0.1) {
    ctx.arc(endCenterX, endCenterY, endRadius, endAngle, endAngle + Math.PI, true);
  } else {
    ctx.lineTo(lastR.x, lastR.y);
  }

  for (let i = right.length - 2; i >= 1; i--) {
    const mx = (right[i].x + right[i - 1].x) * 0.5;
    const my = (right[i].y + right[i - 1].y) * 0.5;
    ctx.quadraticCurveTo(right[i].x, right[i].y, mx, my);
  }
  ctx.lineTo(right[0].x, right[0].y);

  const startCenterX = (left[0].x + right[0].x) * 0.5;
  const startCenterY = (left[0].y + right[0].y) * 0.5;
  const startRadius = Math.hypot(left[0].x - right[0].x, left[0].y - right[0].y) * 0.5;
  const startAngle = Math.atan2(right[0].y - startCenterY, right[0].x - startCenterX);
  if (startRadius > 0.1) {
    ctx.arc(startCenterX, startCenterY, startRadius, startAngle, startAngle + Math.PI, true);
  } else {
    ctx.closePath();
  }

  ctx.fill();
  if (stroke.tool === 'pencil') {
    const pattern = getGraphitePattern(ctx, color);
    if (pattern) {
      ctx.globalAlpha = Math.min(1, alpha * 1.15);
      ctx.fillStyle = pattern;
      ctx.fill();
    }
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 0.28;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    ctx.stroke();
  }
  ctx.restore();
}

export function drawStrokesLayer(
  ctx: CanvasRenderingContext2D,
  strokes: readonly InkStroke[],
  width: number,
  height: number,
  backingScale: number,
  options?: DrawStrokeOptions,
): void {
  ctx.save();
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, Math.ceil(width * backingScale), Math.ceil(height * backingScale));
  ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
  for (const stroke of strokes) {
    drawStroke(ctx, stroke, options);
  }
  ctx.restore();
}

export interface PaperRenderOptions {
  paperColor?: string;
  lineColor?: string;
  darkPaper?: boolean;
}

export function drawPaperTemplate(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  template: PaperTemplate,
  darkPaper: boolean,
  backingScale: number,
  options?: PaperRenderOptions,
): void {
  ctx.save();
  ctx.setTransform(backingScale, 0, 0, backingScale, 0, 0);
  const bg = options?.paperColor ?? (darkPaper ? '#1A1A19' : '#FDFCF9');
  ctx.fillStyle = darkPaper ? '#1A1A19' : bg;
  ctx.fillRect(0, 0, width, height);

  const lineColor =
    options?.lineColor ?? (darkPaper ? 'rgba(245, 243, 238, 0.08)' : 'rgba(28, 27, 25, 0.085)');
  const marginColor = darkPaper ? 'rgba(224, 130, 98, 0.24)' : 'rgba(217, 119, 87, 0.22)';

  if (template === 'lined') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let y = 76; y < height - 24; y += 28) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();

    ctx.strokeStyle = marginColor;
    ctx.beginPath();
    ctx.moveTo(72.5, 0);
    ctx.lineTo(72.5, height);
    ctx.stroke();
  } else if (template === 'grid') {
    ctx.strokeStyle = lineColor;
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = 24; x < width; x += 24) {
      ctx.moveTo(x + 0.5, 0);
      ctx.lineTo(x + 0.5, height);
    }
    for (let y = 24; y < height; y += 24) {
      ctx.moveTo(0, y + 0.5);
      ctx.lineTo(width, y + 0.5);
    }
    ctx.stroke();
  } else if (template === 'dotted') {
    ctx.fillStyle = darkPaper ? 'rgba(245, 243, 238, 0.2)' : 'rgba(28, 27, 25, 0.2)';
    for (let y = 24; y < height - 16; y += 24) {
      for (let x = 24; x < width - 16; x += 24) {
        ctx.beginPath();
        ctx.arc(x, y, 1.15, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  ctx.restore();
}
