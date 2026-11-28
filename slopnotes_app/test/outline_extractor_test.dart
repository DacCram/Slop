import 'package:flutter_test/flutter_test.dart';
import 'package:slopnotes_spike/docs/outline_extractor.dart';
import 'package:slopnotes_spike/models/workspace.dart';

void main() {
  test('AC116 Contents parser extracts 13 chapters and fixes 16969 typo + +6 shift', () {
    final pages = <PageLinesData>[
      const PageLinesData(
        pageIdx: 2,
        pageHeight: 842,
        lines: <PdfLineData>[
          PdfLineData(text: 'Contents', yFromTop: 80, maxFontSize: 20),
          PdfLineData(text: '1: Introduction to Accounting .......... 1', yFromTop: 140, maxFontSize: 12),
          PdfLineData(text: '2: The Accounting Equation ............ 11', yFromTop: 160, maxFontSize: 12),
          PdfLineData(text: '3: Double Entry Bookkeeping ........... 23', yFromTop: 180, maxFontSize: 12),
          PdfLineData(text: '4: Accruals and Prepayments ........... 39', yFromTop: 200, maxFontSize: 12),
          PdfLineData(text: '5: Irrecoverable Debts ................ 51', yFromTop: 220, maxFontSize: 12),
          PdfLineData(text: '6: Depreciation ....................... 63', yFromTop: 240, maxFontSize: 12),
          PdfLineData(text: '7: Inventory Valuation ................ 77', yFromTop: 260, maxFontSize: 12),
          PdfLineData(text: '8: Bank Reconciliations ............... 91', yFromTop: 280, maxFontSize: 12),
          PdfLineData(text: '9: Control Accounts ................... 105', yFromTop: 300, maxFontSize: 12),
          PdfLineData(text: '10: Limited Companies ................. 119', yFromTop: 320, maxFontSize: 12),
          PdfLineData(text: '11: Statement of Cash Flows ........... 135', yFromTop: 340, maxFontSize: 12),
          PdfLineData(text: '12: Ratio Analysis .................... 151', yFromTop: 360, maxFontSize: 12),
          PdfLineData(text: '15: Appendix & Revision ............... 16969', yFromTop: 380, maxFontSize: 12),
        ],
      ),
      // Simulated Ch 1 title page on PDF page 7 (+6 shift)
      const PageLinesData(
        pageIdx: 6,
        pageHeight: 842,
        lines: <PdfLineData>[
          PdfLineData(text: '1: Introduction to Accounting', yFromTop: 120, maxFontSize: 24),
          PdfLineData(text: '1', yFromTop: 790, maxFontSize: 10),
        ],
      ),
      // Simulated Appendix footer 169 on PDF page 175 (+6 shift)
      const PageLinesData(
        pageIdx: 174,
        pageHeight: 842,
        lines: <PdfLineData>[
          PdfLineData(text: '169', yFromTop: 790, maxFontSize: 10),
        ],
      ),
    ];

    final extracted = OutlineExtractor.extractFromPages(
      pagesLines: pages,
      totalPages: 175,
    );
    final visible = OutlineExtractor.getVisibleChapters(extracted);
    expect(visible.length, 13);
    expect(visible.first.pageNumber, 7);
    expect(visible.last.pageNumber, 175);
    expect(visible.any((e) => e.title.startsWith('Page ')), isFalse);
  });

  test('getVisibleChapters filters out level 2 and Page N noise', () {
    final entries = <OutlineEntry>[
      const OutlineEntry(id: '1', title: 'Chapter 1: Assurance', pageNumber: 5, level: 1),
      const OutlineEntry(id: '2', title: '1.1 Scope', pageNumber: 6, level: 2),
      const OutlineEntry(id: '3', title: 'Page 7', pageNumber: 7, level: 1),
      const OutlineEntry(id: '4', title: 'Custom Bookmark', pageNumber: 12, level: 1, source: OutlineSource.manual),
    ];
    final visible = OutlineExtractor.getVisibleChapters(entries);
    expect(visible.length, 2);
    expect(visible.map((e) => e.id), <String>['1', '4']);
  });
}
