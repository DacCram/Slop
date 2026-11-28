import { describe, expect, it } from 'vitest';
import { buildWebClipPdfBytes } from './webClipToPdf';

describe('buildWebClipPdfBytes', () => {
  it('generates a valid multi-line A4 PDF document for clipped articles', async () => {
    const longBody = Array.from(
      { length: 40 },
      (_, i) =>
        `Paragraph ${i + 1}: Agency law governs the fiduciary relationship between principal and agent in commercial transactions.`,
    ).join('\n\n');

    const bytes = await buildWebClipPdfBytes({
      title: 'Agency Law Overview',
      url: 'https://example.com/agency-law',
      text: longBody,
    });

    expect(bytes.byteLength).toBeGreaterThan(1500);
    const header = new TextDecoder().decode(bytes.slice(0, 8));
    expect(header).toContain('%PDF-');
  });
});
