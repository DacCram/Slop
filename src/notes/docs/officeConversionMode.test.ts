// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import { convertOfficeToCanonicalPdf } from './officeToPdf';

async function makeXlsxBytes(): Promise<ArrayBuffer> {
  const zip = new JSZip();
  zip.file(
    'xl/workbook.xml',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Trial" sheetId="1" r:id="rId1"/></sheets></workbook>',
  );
  zip.file(
    'xl/worksheets/sheet1.xml',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Account</t></is></c><c r="B1"><v>500</v></c></row></sheetData></worksheet>',
  );
  return zip.generateAsync({ type: 'arraybuffer' });
}

function serverResponse(bytes: Uint8Array, ok: boolean) {
  return {
    ok,
    headers: { get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/pdf' : '') },
    arrayBuffer: async () => bytes.buffer as ArrayBuffer,
  };
}

describe('Office conversion mode', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('attempts authenticated server conversion and reports an explicit client fallback when unavailable', async () => {
    const bytes = await makeXlsxBytes();
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        serverResponse(new Uint8Array(), false),
    );
    vi.stubGlobal('fetch', fetchMock);

    const conversion = await convertOfficeToCanonicalPdf(
      { name: 'sheet.xlsx', bytes },
      { authToken: 'test-token' },
    );

    expect(conversion?.mode).toBe('client-fallback');
    expect(conversion?.bytes.length).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/convert');
    expect((init as RequestInit | undefined)?.method).toBe('POST');
    expect((init as RequestInit | undefined)?.headers).toEqual({
      Authorization: 'Bearer test-token',
    });
    const body = (init as RequestInit | undefined)?.body as FormData;
    expect(body.get('files')).toBeInstanceOf(Blob);
  });

  it('uses the server PDF unchanged when the converter succeeds', async () => {
    const bytes = await makeXlsxBytes();
    const serverPdf = new TextEncoder().encode('%PDF-1.4\nserver converted');
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        serverResponse(serverPdf, true),
    );
    vi.stubGlobal('fetch', fetchMock);

    const conversion = await convertOfficeToCanonicalPdf(
      { name: 'sheet.xlsx', bytes },
      { authToken: 'test-token' },
    );

    expect(conversion?.mode).toBe('server');
    expect(Array.from(conversion?.bytes ?? [])).toEqual(Array.from(serverPdf));
  });

  it('does not call the converter when no auth token is available', async () => {
    const bytes = await makeXlsxBytes();
    const fetchMock = vi.fn(
      async (_input: string | URL | Request, _init?: RequestInit) =>
        serverResponse(new Uint8Array(), false),
    );
    vi.stubGlobal('fetch', fetchMock);

    const conversion = await convertOfficeToCanonicalPdf({ name: 'sheet.xlsx', bytes });

    expect(conversion?.mode).toBe('client-fallback');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('keeps long XLSX row labels intact in the canonical PDF fallback', async () => {
    const zip = new JSZip();
    zip.file(
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Payroll" sheetId="1" r:id="rId1"/></sheets></workbook>',
    );
    zip.file(
      'xl/worksheets/sheet1.xml',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Ref</t></is></c><c r="B1" t="inlineStr"><is><t>Time Sheet</t></is></c></row>' +
        '<row r="2"><c r="F2" t="inlineStr"><is><t>Total Amount to Pay</t></is></c><c r="H2" t="inlineStr"><is><t>113.952776</t></is></c></row>' +
        '<row r="3"><c r="F3" t="inlineStr"><is><t>Gross Pay Amount in GBP</t></is></c><c r="G3" t="inlineStr"><is><t>CN&lt;L&gt;&lt;FL&gt;&lt;MMYYYY&gt;&lt;TIMESHEETNO&gt;</t></is></c></row>' +
        '<row r="4"><c r="C4" t="inlineStr"><is><t>Submit your timesheet via email to: tansark.admin@codeninjas.com</t></is></c></row>' +
        '<row r="5"><c r="E5" t="inlineStr"><is><t>End time</t></is></c><c r="H5" t="inlineStr"><is><t>Net Price</t></is></c></row>' +
        '</sheetData></worksheet>',
    );
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });

    const conversion = await convertOfficeToCanonicalPdf({ name: 'sheet.xlsx', bytes });
    expect(conversion?.mode).toBe('client-fallback');

    const pdf = await pdfjsLib.getDocument({ data: conversion!.bytes.slice() }).promise;
    let text = '';
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ') + '\n';
    }

    const normalized = text.replace(/\s+/g, ' ');
    for (const label of [
      'Time Sheet',
      'Total Amount to Pay',
      '113.952776',
      'Gross Pay Amount in GBP',
      'CN<L><FL><MMYYYY><TIMESHEETNO>',
      'Submit your timesheet via email to: tansark.admin@codeninjas.com',
      'End time',
      'Net Price',
    ]) {
      expect(normalized).toContain(label);
    }
    expect(text).not.toContain('...');
  });

  it('renders numeric XLSX cell values exactly instead of mutating digits', async () => {
    const zip = new JSZip();
    zip.file(
      'xl/workbook.xml',
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Expenses" sheetId="1" r:id="rId1"/></sheets></workbook>',
    );
    zip.file(
      'xl/worksheets/sheet1.xml',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>' +
        '<row r="1"><c r="A1" t="inlineStr"><is><t>Expenses</t></is></c><c r="B1"><v>930</v></c></row>' +
        '</sheetData></worksheet>',
    );
    const bytes = await zip.generateAsync({ type: 'arraybuffer' });
    const conversion = await convertOfficeToCanonicalPdf({ name: 'expenses.xlsx', bytes });
    expect(conversion?.mode).toBe('client-fallback');

    const pdf = await pdfjsLib.getDocument({ data: conversion!.bytes.slice() }).promise;
    let text = '';
    for (let pageNum = 1; pageNum <= pdf.numPages; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const content = await page.getTextContent();
      text += content.items.map((item) => ('str' in item ? item.str : '')).join(' ') + '\n';
    }
    const normalized = text.replace(/\s+/g, ' ');
    expect(normalized).toContain('Expenses 930');
    expect(normalized).not.toContain('900');
  });
});
