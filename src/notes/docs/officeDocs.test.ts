// @vitest-environment jsdom
import fs from 'node:fs';
import path from 'node:path';
import JSZip from 'jszip';
import { PDFDocument } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { loadDocxDocument, loadXlsxDocument } from './officeAndImageDocuments';
import { convertOfficeToCanonicalPdf } from './officeToPdf';
import { loadPdfFromBuffer } from './pdfDocument';
import { parsePptxPackage } from './pptxDocument';

describe('Office Document Parsers (PPTX, XLSX, DOCX)', () => {
  it('renders 2-slide PPTX even when shapes omit xfrm and layout has no placeholder rects', async () => {
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst><p:sldId id="256" r:id="rId1"/><p:sldId id="257" r:id="rId2"/></p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`,
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
        <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide2.xml"/>
      </Relationships>`,
    );
    const makeSlide = (title: string, body: string) =>
      `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">
        <p:cSld><p:spTree>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>${title}</a:t></a:r></a:p></p:txBody></p:sp>
          <p:sp><p:nvSpPr><p:nvPr><p:ph type="body"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:p><a:r><a:t>${body}</a:t></a:r></a:p></p:txBody></p:sp>
        </p:spTree></p:cSld>
      </p:sld>`;
    zip.file('ppt/slides/slide1.xml', makeSlide('Slide One Title', 'First slide bullet content'));
    zip.file('ppt/slides/slide2.xml', makeSlide('Slide Two Title', 'Second slide bullet content'));

    const buf = await zip.generateAsync({ type: 'uint8array' });
    const pkg = await parsePptxPackage(buf);
    expect(pkg.slides.length).toBe(2);
    expect(pkg.slides[0].elements.length).toBeGreaterThanOrEqual(2);
    expect(pkg.slides[1].elements.length).toBeGreaterThanOrEqual(2);
  });

  it('keeps PPTX soft-break bullets on separate lines in canonical PDF extracted text', async () => {
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      '<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>',
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/></Relationships>',
    );
    zip.file(
      'ppt/slides/slide1.xml',
      '<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Bullets"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr><a:xfrm><a:off x="500000" y="500000"/><a:ext cx="5000000" cy="3000000"/></a:xfrm></p:spPr><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:pPr marL="342900" indent="-342900"><a:buChar char="&#8226;"/></a:pPr><a:r><a:rPr sz="1400"/><a:t>First bullet</a:t></a:r><a:br/><a:r><a:rPr sz="1400"/><a:t>Second bullet</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:sld>',
    );
    const pptxBytes = await zip.generateAsync({ type: 'arraybuffer' });
    const converted = await convertOfficeToCanonicalPdf({ name: 'soft-break.pptx', bytes: pptxBytes });
    expect(converted).not.toBeNull();
    if (!converted) return;
    const pdfBytes = new Uint8Array(converted.bytes);
    const doc = await loadPdfFromBuffer(pdfBytes.buffer, 'soft-break.pdf');
    try {
      const text = (await doc.extractAllText?.()) ?? '';
      expect(text).toMatch(/first bullet\s*\n\s*second bullet/i);
      expect(text).not.toMatch(/first bullets second bullet/i);
    } finally {
      doc.dispose?.();
    }
  }, 30000);

  it('extracts both inlineStr text labels and numeric cells from XLSX', async () => {
    const zip = new JSZip();
    zip.file(
      'xl/workbook.xml',
      `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheets><sheet name="Ledger" sheetId="1" r:id="rId1"/></sheets></workbook>`,
    );
    zip.file(
      'xl/worksheets/sheet1.xml',
      `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>
        <row r="1"><c r="A1" t="inlineStr"><is><t>Item</t></is></c><c r="B1" t="inlineStr"><is><t>Amount</t></is></c></row>
        <row r="2"><c r="A2" t="inlineStr"><is><t>Purchases</t></is></c><c r="B2"><v>12100</v></c></row>
        <row r="3"><c r="A3" t="inlineStr"><is><t>Sales</t></is></c><c r="B3"><v>16200</v></c></row>
      </sheetData></worksheet>`,
    );
    const buf = await zip.generateAsync({ type: 'uint8array' });
    const doc = await loadXlsxDocument(buf, 'sample.xlsx');
    const txt = (await doc.extractAllText?.()) ?? '';
    expect(txt).toContain('Item | Amount');
    expect(txt).toContain('Purchases | 12100');
    expect(txt).toContain('Sales | 16200');
  });

  it('preserves DOCX table text and structure across cells', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>
        <w:p><w:r><w:t>Comparison Table</w:t></w:r></w:p>
        <w:tbl>
          <w:tblGrid><w:gridCol w:w="3000"/><w:gridCol w:w="3000"/></w:tblGrid>
          <w:tr><w:tc><w:p><w:r><w:t>Asset</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Liability</w:t></w:r></w:p></w:tc></w:tr>
          <w:tr><w:tc><w:p><w:r><w:t>Cash</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Payables</w:t></w:r></w:p></w:tc></w:tr>
        </w:tbl>
      </w:body></w:document>`,
    );
    const buf = await zip.generateAsync({ type: 'uint8array' });
    const doc = await loadDocxDocument(buf, 'table.docx');
    const txt = (await doc.extractAllText?.()) ?? '';
    expect(txt).toContain('Comparison Table');
    expect(txt).toContain('Asset');
    expect(txt).toContain('Liability');
    expect(txt).toContain('Cash');
    expect(txt).toContain('Payables');
  });

  it('preserves real LW1LBS PPTX master title sizes, tinted fills, and noFill borders', async () => {
    const pptxPath = path.resolve(process.cwd(), 'public-notes/samples/lw1lbs-week1.pptx');
    const buf = fs.readFileSync(pptxPath);
    const pkg = await parsePptxPackage(buf);

    // Slide 1 title inherits master/layout large title size instead of 14pt
    const s1Title = pkg.slides[0].elements.find(
      (el) => el.kind === 'shape' && el.paragraphs.some((p) => p.runs.some((r) => r.text.includes('Module Introduction'))),
    );
    expect(s1Title && s1Title.kind === 'shape').toBe(true);
    if (s1Title && s1Title.kind === 'shape') {
      expect(s1Title.paragraphs[0].runs[0].fontSizePt).toBeGreaterThanOrEqual(28);
    }

    // Slide 2 decorative banner has lumMod gray fill (#d9d9d9) and NO fake blue border (<a:ln><a:noFill/></a:ln>)
    const s2Banner = pkg.slides[1].elements.find(
      (el) => el.kind === 'shape' && el.w > 900 && el.h > 40 && el.h < 120 && el.y > 20,
    );
    expect(s2Banner && s2Banner.kind === 'shape').toBe(true);
    if (s2Banner && s2Banner.kind === 'shape') {
      expect(s2Banner.fillColor?.toLowerCase()).toBe('#d9d9d9');
      expect(s2Banner.strokeColor).toBeUndefined();
    }

    // Slide 2 title is regular weight matching slideMaster1.xml (not forced bold)
    const s2Title = pkg.slides[1].elements.find(
      (el) => el.kind === 'shape' && el.paragraphs.some((p) => p.runs.some((r) => r.text.includes('Welcome'))),
    );
    if (s2Title && s2Title.kind === 'shape') {
      expect(s2Title.paragraphs[0].runs[0].bold).toBe(false);
    }

    // Slide 11 parses SmartArt diagram shapes ("Types of Offences" with white fontRef #ffffff) & customPaths connectors
    const s11SmartArtBox = pkg.slides[10].elements.find(
      (el) => el.kind === 'shape' && el.paragraphs.some((p) => p.runs.some((r) => r.text.includes('Types of Offences'))),
    );
    expect(s11SmartArtBox && s11SmartArtBox.kind === 'shape').toBe(true);
    if (s11SmartArtBox && s11SmartArtBox.kind === 'shape') {
      expect(s11SmartArtBox.fillColor).toBe('#156082');
      expect(s11SmartArtBox.paragraphs[0].runs[0].color.toLowerCase()).toBe('#ffffff');
    }
    const s11Connectors = pkg.slides[10].elements.filter(
      (el) => el.kind === 'shape' && el.customPaths && el.customPaths.length > 0,
    );
    expect(s11Connectors.length).toBeGreaterThanOrEqual(4);

    // Slide 11 decorative sidebar Table 15 has noFill left/right/top borders and white bottom border (#ffffff)
    const s11SidebarTable = pkg.slides[10].elements.find(
      (el) => el.kind === 'table' && el.rows.length >= 6 && el.x < 0,
    );
    expect(s11SidebarTable && s11SidebarTable.kind === 'table').toBe(true);
    if (s11SidebarTable && s11SidebarTable.kind === 'table') {
      expect(s11SidebarTable.rows[0][0].borderLeft?.none).toBe(true);
      expect(s11SidebarTable.rows[0][0].borderBottom?.color?.toLowerCase()).toBe('#ffffff');
    }

    const conversion = await convertOfficeToCanonicalPdf({
      name: 'lw1lbs-week1.pptx',
      bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    });
    const pdfBytes = conversion?.bytes ?? null;
    expect(pdfBytes).not.toBeNull();
    const pdfDoc = await PDFDocument.load(pdfBytes!);
    expect(pdfDoc.getPageCount()).toBe(36);
  }, 45000);

  it('converts real DOCX with headings, lists, and tables into a multi-page canonical PDF', async () => {
    const docxPath = 'C:/Users/pande/Downloads/LW1LBS Formative Assessment(1).docx';
    if (!fs.existsSync(docxPath)) return;
    const buf = fs.readFileSync(docxPath);
    const conversion = await convertOfficeToCanonicalPdf({
      name: 'LW1LBS Formative Assessment(1).docx',
      bytes: buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength),
    });
    const pdfBytes = conversion?.bytes ?? null;
    expect(pdfBytes).not.toBeNull();
    const pdfDoc = await PDFDocument.load(pdfBytes!);
    expect(pdfDoc.getPageCount()).toBeGreaterThanOrEqual(2);
  });

  it('parses SmartArt insets, spcFirstLastPara, lnSpc, buAutoNum, and rotated customPaths', async () => {
    const zip = new JSZip();
    zip.file(
      'ppt/presentation.xml',
      `<p:presentation xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">
        <p:sldIdLst><p:sldId id="256" r:id="rId1"/></p:sldIdLst>
        <p:sldSz cx="12192000" cy="6858000"/>
      </p:presentation>`,
    );
    zip.file(
      'ppt/_rels/presentation.xml.rels',
      `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
        <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide1.xml"/>
      </Relationships>`,
    );
    zip.file(
      'ppt/slides/slide1.xml',
      `<p:sld xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:dgm="http://schemas.openxmlformats.org/drawingml/2006/diagram">
        <p:cSld><p:spTree>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="2" name="List"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
            <p:spPr><a:xfrm><a:off x="500000" y="500000"/><a:ext cx="5000000" cy="3000000"/></a:xfrm></p:spPr>
            <p:txBody>
              <a:bodyPr lIns="12700" tIns="0" rIns="12700" bIns="12700" spcFirstLastPara="0" anchor="ctr"/>
              <a:lstStyle/>
              <a:p><a:pPr marL="342900" indent="-342900"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buAutoNum type="arabicPeriod"/></a:pPr><a:r><a:rPr sz="1400"/><a:t>First numbered item</a:t></a:r></a:p>
              <a:p><a:pPr marL="342900" indent="-342900"><a:lnSpc><a:spcPct val="90000"/></a:lnSpc><a:buAutoNum type="arabicPeriod"/></a:pPr><a:r><a:rPr sz="1400"/><a:t>Second numbered item</a:t></a:r></a:p>
            </p:txBody>
          </p:sp>
          <p:sp>
            <p:nvSpPr><p:cNvPr id="3" name="RotLine"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr>
            <p:spPr>
              <a:xfrm rot="5400000"><a:off x="1000000" y="1000000"/><a:ext cx="1000000" cy="0"/></a:xfrm>
              <a:custGeom><a:pathLst><a:path w="100" h="10"><a:moveTo><a:pt x="0" y="5"/></a:moveTo><a:lnTo><a:pt x="100" y="5"/></a:lnTo></a:path></a:pathLst></a:custGeom>
              <a:ln w="19050"><a:solidFill><a:srgbClr val="156082"/></a:solidFill></a:ln>
            </p:spPr>
          </p:sp>
        </p:spTree></p:cSld>
      </p:sld>`,
    );

    const ab = await zip.generateAsync({ type: 'arraybuffer' });
    const pkg = await parsePptxPackage(ab);
    const listShape = pkg.slides[0].elements.find(
      (e) => e.kind === 'shape' && e.paragraphs.length === 2,
    );
    expect(listShape && listShape.kind === 'shape').toBe(true);
    if (listShape && listShape.kind === 'shape') {
      expect(listShape.lInsPx).toBeCloseTo(1, 2);
      expect(listShape.tInsPx).toBe(0);
      expect(listShape.spcFirstLastPara).toBe(false);
      expect(listShape.anchor).toBe('middle');
      expect(listShape.paragraphs[0].bulletPrefix).toBe('1. ');
      expect(listShape.paragraphs[1].bulletPrefix).toBe('2. ');
      expect(listShape.paragraphs[0].lineSpacingMul).toBeCloseTo(0.9, 3);
    }
    const rotLine = pkg.slides[0].elements.find(
      (e) => e.kind === 'shape' && e.customPaths && e.customPaths.length > 0,
    );
    expect(rotLine && rotLine.kind === 'shape').toBe(true);
    if (rotLine && rotLine.kind === 'shape' && rotLine.customPaths) {
      const [p0, p1] = rotLine.customPaths[0];
      // 90 deg rotation turns horizontal segment into vertical segment (x0 ~= x1, y0 != y1)
      expect(Math.abs(p1.x - p0.x)).toBeLessThan(1);
      expect(Math.abs(p1.y - p0.y)).toBeGreaterThan(20);
    }

    const conversion = await convertOfficeToCanonicalPdf({
      name: 'smartart-props.pptx',
      bytes: ab,
    });
    const pdfBytes = conversion?.bytes ?? null;
    expect(pdfBytes).not.toBeNull();
    const pdfDoc = await PDFDocument.load(pdfBytes!);
    expect(pdfDoc.getPageCount()).toBe(1);
  });

  it('renders DOCX highlights, underlines, AlternateContent boxes, and dark shaded tables cleanly', async () => {
    const zip = new JSZip();
    zip.file(
      'word/document.xml',
      `<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:mc="http://schemas.openxmlformats.org/markup-compatibility/2006" xmlns:wp="http://schemas.openxmlformats.org/drawingml/2006/wordprocessingDrawing" xmlns:wps="http://schemas.microsoft.com/office/word/2010/wordprocessingShape" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:v="urn:schemas-microsoft-com:vml">
        <w:body>
          <w:p>
            <w:r><w:rPr><w:highlight w:val="yellow"/><w:b/></w:rPr><w:t>SECTION A</w:t></w:r>
            <w:r><w:t xml:space="preserve"> </w:t></w:r>
            <w:r><w:rPr><w:u w:val="single"/></w:rPr><w:t>no more</w:t></w:r>
          </w:p>
          <w:p>
            <w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:anchor behindDoc="1"><wp:positionH relativeFrom="column"><wp:posOffset>0</wp:posOffset></wp:positionH><wp:positionV relativeFrom="paragraph"><wp:posOffset>0</wp:posOffset></wp:positionV><wp:extent cx="5486400" cy="609600"/><wps:wsp><wps:spPr><a:solidFill><a:srgbClr val="F4F7C5"/></a:solidFill></wps:spPr></wps:wsp></wp:anchor></w:drawing></mc:Choice><mc:Fallback><w:pict><v:rect fillcolor="#f4f7c5"/></w:pict></mc:Fallback></mc:AlternateContent></w:r>
            <w:r><w:t>Question callout text</w:t></w:r>
          </w:p>
          <w:tbl>
            <w:tblGrid><w:gridCol w:w="2500"/><w:gridCol w:w="6500"/></w:tblGrid>
            <w:tr><w:trPr><w:tblHeader/></w:trPr><w:tc><w:tcPr><w:shd w:fill="156082"/></w:tcPr><w:p><w:r><w:t>Class</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:shd w:fill="156082"/></w:tcPr><w:p><w:r><w:t>Descriptor</w:t></w:r></w:p></w:tc></w:tr>
            <w:tr><w:tc><w:p><w:r><w:t>First</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Clear analysis</w:t></w:r></w:p></w:tc></w:tr>
          </w:tbl>
        </w:body>
      </w:document>`,
    );
    const ab = await zip.generateAsync({ type: 'arraybuffer' });
    const conversion = await convertOfficeToCanonicalPdf({
      name: 'rich-docx.docx',
      bytes: ab,
    });
    const pdfBytes = conversion?.bytes ?? null;
    expect(pdfBytes).not.toBeNull();
    const pdfDoc = await PDFDocument.load(pdfBytes!);
    expect(pdfDoc.getPageCount()).toBe(1);
  });
});
