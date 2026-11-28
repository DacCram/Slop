import { PDFDocument, rgb, StandardFonts, type PDFFont } from 'pdf-lib';

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u00A0/g, ' ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    .replace(/\u2026/g, '...')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '');
}

function wrapTextLines(
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidth: number,
): string[] {
  const safe = sanitizeWinAnsi(text).trim();
  if (!safe) return [];
  const words = safe.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    let width = 0;
    try {
      width = font.widthOfTextAtSize(candidate, fontSize);
    } catch {
      width = candidate.length * fontSize * 0.52;
    }
    if (width <= maxWidth || !current) {
      current = candidate;
    } else {
      lines.push(current);
      current = word;
    }
  }
  if (current) lines.push(current);
  return lines;
}

export async function buildWebClipPdfBytes(params: {
  title: string;
  url?: string;
  text: string;
}): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);

  const pageWidth = 595.28; // A4 pt
  const pageHeight = 841.89;
  const marginX = 48;
  const topMargin = 52;
  const bottomMargin = 54;
  const contentWidth = pageWidth - marginX * 2;

  const cleanTitle = sanitizeWinAnsi(params.title.trim() || params.url?.trim() || 'Web Clip');
  const cleanUrl = sanitizeWinAnsi((params.url ?? '').trim());
  const rawParagraphs = params.text
    .split(/\r?\n\s*\r?\n|\r?\n/)
    .map((p) => sanitizeWinAnsi(p).trim())
    .filter(Boolean);

  let page = pdfDoc.addPage([pageWidth, pageHeight]);
  let cursorY = pageHeight - topMargin;

  // Header accent bar
  page.drawRectangle({
    x: marginX,
    y: cursorY - 4,
    width: 36,
    height: 3.5,
    color: rgb(0.85, 0.467, 0.341),
  });
  cursorY -= 22;

  // Title
  const titleLines = wrapTextLines(cleanTitle, fontBold, 18, contentWidth);
  for (const line of titleLines) {
    page.drawText(line, {
      x: marginX,
      y: cursorY,
      size: 18,
      font: fontBold,
      color: rgb(0.08, 0.08, 0.075),
    });
    cursorY -= 24;
  }

  if (cleanUrl) {
    const urlLines = wrapTextLines(cleanUrl, fontRegular, 9.5, contentWidth).slice(0, 2);
    for (const uLine of urlLines) {
      page.drawText(uLine, {
        x: marginX,
        y: cursorY,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.36, 0.35, 0.33),
      });
      cursorY -= 13;
    }
  }

  cursorY -= 8;
  page.drawLine({
    start: { x: marginX, y: cursorY },
    end: { x: pageWidth - marginX, y: cursorY },
    thickness: 0.75,
    color: rgb(0.86, 0.85, 0.82),
  });
  cursorY -= 20;

  const bodySize = 11;
  const lineHeight = 16.5;

  const paragraphs =
    rawParagraphs.length > 0 ? rawParagraphs : ['(No article body text was provided.)'];

  for (const para of paragraphs) {
    const lines = wrapTextLines(para, fontRegular, bodySize, contentWidth);
    for (const line of lines) {
      if (cursorY < bottomMargin) {
        page = pdfDoc.addPage([pageWidth, pageHeight]);
        cursorY = pageHeight - topMargin;
      }
      page.drawText(line, {
        x: marginX,
        y: cursorY,
        size: bodySize,
        font: fontRegular,
        color: rgb(0.11, 0.11, 0.1),
      });
      cursorY -= lineHeight;
    }
    cursorY -= 7;
  }

  // Footer page numbers
  const pages = pdfDoc.getPages();
  pages.forEach((p, idx) => {
    const label = `${cleanTitle.slice(0, 42)}  ·  Page ${idx + 1} of ${pages.length}`;
    p.drawText(label, {
      x: marginX,
      y: 26,
      size: 8.5,
      font: fontRegular,
      color: rgb(0.5, 0.49, 0.46),
    });
  });

  return pdfDoc.save();
}
