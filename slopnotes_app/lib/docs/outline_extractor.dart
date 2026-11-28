import 'dart:math' as math;

import '../models/workspace.dart';
import '../services/native_bridge.dart';

class PdfLineData {
  const PdfLineData({
    required this.text,
    required this.yFromTop,
    required this.maxFontSize,
  });

  final String text;
  final double yFromTop;
  final double maxFontSize;
}

class PageLinesData {
  const PageLinesData({
    required this.pageIdx,
    required this.pageHeight,
    required this.lines,
  });

  final int pageIdx;
  final double pageHeight;
  final List<PdfLineData> lines;
}

class _ParsedContentsItem {
  const _ParsedContentsItem({
    required this.title,
    required this.chapterNum,
    required this.level,
    required this.printedPage,
  });

  final String title;
  final int? chapterNum;
  final int level;
  final int printedPage;
}

class _TitlePageCandidate {
  const _TitlePageCandidate({
    required this.title,
    required this.chapterNum,
    required this.level,
    required this.pageIdx,
    required this.yRatio,
    required this.isTitlePageCue,
  });

  final String title;
  final int? chapterNum;
  final int level;
  final int pageIdx;
  final double yRatio;
  final bool isTitlePageCue;
}

class OutlineExtractor {
  static final RegExp _chapterRe = RegExp(
    r'^(chapter|part|unit|module)\s+([0-9ivxlcdm]+)\b[:.\-\s]*(.*)$',
    caseSensitive: false,
  );
  static final RegExp _colonChapterRe =
      RegExp(r'^(\d{1,2})\s*:\s+([A-Z][^\r\n]{2,110})$');
  static final RegExp _tocLineRe =
      RegExp(r'^(.{3,115}?)\s*(?:\.{2,}|\s{2,})\s*(\d{1,6})$');
  static final RegExp _tocSpaceLineRe = RegExp(r'^(.{3,115}?)\s+(\d{1,6})$');
  static final RegExp _titlePageCueRe =
      RegExp(r'\b(learning outcomes|syllabus references?)\b', caseSensitive: false);
  static final RegExp _genericTitleRe = RegExp(
    r'^(?:(?:lesson\s+)?page\s*\d+|p\.?\s*\d+|slide\s*\d+|\d+|none)$',
    caseSensitive: false,
  );
  static final RegExp _pageFooterRe = RegExp(r'^(?:page\s+)?(\d{1,4})$', caseSensitive: false);

  static bool isGenericChapterTitle(String title) {
    final t = title.trim();
    return t.length < 3 || _genericTitleRe.hasMatch(t);
  }

  /// Rejects noisy outlines that dump every bullet/sub-point or "Page N" entries.
  static bool isNoisyOutline(List<OutlineEntry> entries) {
    if (entries.isEmpty) return false;
    final genericCount =
        entries.where((e) => isGenericChapterTitle(e.title)).length;
    if (genericCount > entries.length * 0.4) return true;
    if (entries.length > 60) return true;
    return false;
  }

  /// Single source of truth for Contents drawer header count, list, and empty state.
  /// Always shows main chapters (`level == 1`) and manual bookmarks only.
  static List<OutlineEntry> getVisibleChapters(List<OutlineEntry> outline) {
    final manuals = <OutlineEntry>[];
    final autoCandidates = <OutlineEntry>[];

    for (final e in outline) {
      if (e.source == OutlineSource.manual) {
        manuals.add(e);
        continue;
      }
      if (e.level != 1) continue;
      if (isGenericChapterTitle(e.title)) continue;
      autoCandidates.add(e);
    }

    var keptAuto = autoCandidates;
    if (isNoisyOutline(autoCandidates)) {
      final tocOnly = autoCandidates
          .where((e) => e.source == OutlineSource.contents)
          .toList();
      if (tocOnly.isNotEmpty && !isNoisyOutline(tocOnly)) {
        keptAuto = tocOnly;
      } else {
        keptAuto = <OutlineEntry>[];
      }
    }

    final merged = <OutlineEntry>[...keptAuto, ...manuals];
    merged.sort((a, b) {
      final pCmp = a.pageNumber.compareTo(b.pageNumber);
      if (pCmp != 0) return pCmp;
      return (a.worldY ?? 0).compareTo(b.worldY ?? 0);
    });
    return merged;
  }

  static List<OutlineEntry> mergeOutlinePreservingManual({
    required List<OutlineEntry> existing,
    required List<OutlineEntry> extracted,
  }) {
    final manuals = existing
        .where((e) => e.source == OutlineSource.manual)
        .toList();
    final manualIds = manuals.map((m) => m.id).toSet();
    final result = <OutlineEntry>[
      for (final e in extracted)
        if (!manualIds.contains(e.id)) e,
      ...manuals,
    ];
    result.sort((a, b) => a.pageNumber.compareTo(b.pageNumber));
    return result;
  }

  static List<OutlineEntry> extractFromNativeResult(NativePdfExtractResult raw) {
    final pagesLines = <PageLinesData>[
      for (final pg in raw.pages)
        PageLinesData(
          pageIdx: pg.pageNumber - 1,
          pageHeight: pg.heightPt,
          lines: <PdfLineData>[
            for (final l in pg.lines)
              PdfLineData(
                text: l.text,
                yFromTop: l.yFromTop,
                maxFontSize: l.fontSize,
              ),
          ],
        ),
    ];

    final bookmarks = <OutlineEntry>[
      for (var i = 0; i < raw.bookmarks.length; i++)
        OutlineEntry(
          id: 'bm_${i}_${raw.bookmarks[i].pageNumber}',
          title: raw.bookmarks[i].title,
          pageNumber: math.max(1, raw.bookmarks[i].pageNumber),
          level: math.max(1, raw.bookmarks[i].level),
          source: OutlineSource.pdfBookmark,
        ),
    ];

    return extractFromPages(
      pagesLines: pagesLines,
      totalPages: math.max(raw.pageCount, pagesLines.length),
      pdfBookmarks: bookmarks,
    );
  }

  static List<OutlineEntry> extractFromPages({
    required List<PageLinesData> pagesLines,
    required int totalPages,
    List<OutlineEntry> pdfBookmarks = const <OutlineEntry>[],
  }) {
    final parsedToc = _parseContentsPages(pagesLines);
    final footerMap = _buildPrintedFooterPageMap(
      pagesLines,
      parsedToc.tocPageIndices,
    );
    final titleCandidates = _detectTitlePageCandidates(
      pagesLines,
      parsedToc.tocPageIndices,
    );

    final out = <OutlineEntry>[];
    final seenChapterKeys = <String>{};

    if (parsedToc.parsedItems.isNotEmpty) {
      for (var i = 0; i < parsedToc.parsedItems.length; i++) {
        final item = parsedToc.parsedItems[i];
        if (item.level != 1) continue;

        final resolvedPage = _resolveChapterPdfPage(
          item: item,
          totalPages: totalPages,
          footerMap: footerMap,
          titleCandidates: titleCandidates,
        );

        final key = '${item.chapterNum ?? ''}_${_normalizeTitleKey(item.title)}';
        if (seenChapterKeys.contains(key)) continue;
        seenChapterKeys.add(key);

        out.add(
          OutlineEntry(
            id: 'toc_${i}_$resolvedPage',
            title: item.title,
            pageNumber: resolvedPage,
            level: 1,
            source: OutlineSource.contents,
          ),
        );
      }
    }

    if (out.isEmpty && titleCandidates.isNotEmpty) {
      for (var i = 0; i < titleCandidates.length; i++) {
        final c = titleCandidates[i];
        if (c.level != 1 || isGenericChapterTitle(c.title)) continue;
        final key = '${c.chapterNum ?? ''}_${_normalizeTitleKey(c.title)}';
        if (seenChapterKeys.contains(key)) continue;
        seenChapterKeys.add(key);
        out.add(
          OutlineEntry(
            id: 'tp_${i}_${c.pageIdx + 1}',
            title: c.title,
            pageNumber: c.pageIdx + 1,
            level: 1,
            source: OutlineSource.titlePage,
          ),
        );
      }
    }

    if (out.isEmpty && pdfBookmarks.isNotEmpty && !isNoisyOutline(pdfBookmarks)) {
      return pdfBookmarks.where((b) => b.level == 1).toList();
    }

    out.sort((a, b) => a.pageNumber.compareTo(b.pageNumber));
    return out;
  }

  static ({Set<int> tocPageIndices, List<_ParsedContentsItem> parsedItems})
      _parseContentsPages(List<PageLinesData> pagesLines) {
    final tocPageIndices = <int>{};
    final parsedItems = <_ParsedContentsItem>[];
    final seen = <String>{};
    var inTocBlock = false;

    final scanLimit = math.min(12, pagesLines.length);
    for (var i = 0; i < scanLimit; i++) {
      final p = pagesLines[i];
      final pageH = math.max(1.0, p.pageHeight);
      final bodyLines = p.lines
          .where((l) => l.yFromTop >= pageH * 0.068 && l.yFromTop <= pageH * 0.92)
          .toList();
      final pageText = bodyLines.map((l) => l.text).join('\n');
      final hasContentsTitle =
          RegExp(r'\b(table of contents|contents)\b', caseSensitive: false)
              .hasMatch(pageText);
      final hasTitlePageCue = bodyLines.any(
        (l) =>
            _titlePageCueRe.hasMatch(l.text) ||
            (RegExp(r'^\d{1,2}$').hasMatch(l.text.trim()) &&
                l.maxFontSize >= 30 &&
                l.yFromTop < pageH * 0.35),
      );

      if (hasTitlePageCue && !hasContentsTitle) {
        inTocBlock = false;
        continue;
      }

      final allowSpaceToc = hasContentsTitle || inTocBlock;
      final pageMatches = <_ParsedContentsItem>[];

      for (final l in bodyLines) {
        final m = _tocLineRe.firstMatch(l.text) ??
            (allowSpaceToc ? _tocSpaceLineRe.firstMatch(l.text) : null);
        if (m == null) continue;
        final rawTitle =
            m.group(1)!.replaceAll(RegExp(r'[.\s]+$'), '').trim();
        final printedPage = int.tryParse(m.group(2)!) ?? 0;
        if (rawTitle.length < 3 ||
            RegExp(r'^\d+$').hasMatch(rawTitle) ||
            printedPage < 1) {
          continue;
        }

        final isColonChapter = _colonChapterRe.hasMatch(rawTitle);
        final isNamedChapter = _chapterRe.hasMatch(rawTitle);
        final numDotMatch = RegExp(r'^(\d+(?:\.\d+)*)\.\s+').firstMatch(rawTitle);

        if (isColonChapter || isNamedChapter) {
          pageMatches.add(
            _ParsedContentsItem(
              title: rawTitle,
              chapterNum: _extractChapterNum(rawTitle),
              level: 1,
              printedPage: printedPage,
            ),
          );
        } else if (numDotMatch != null ||
            RegExp(r'^\d+\.\d+').hasMatch(rawTitle)) {
          final depth =
              RegExp(r'^(\d+(?:\.\d+)*)').firstMatch(rawTitle)?.group(1)?.split('.').length ?? 2;
          if (depth <= 2) {
            pageMatches.add(
              _ParsedContentsItem(
                title: rawTitle,
                chapterNum: null,
                level: 2,
                printedPage: printedPage,
              ),
            );
          }
        }
      }

      if (hasContentsTitle || pageMatches.length >= 2) {
        tocPageIndices.add(p.pageIdx);
        inTocBlock = true;
        for (final pm in pageMatches) {
          final key = '${pm.level}_${_normalizeTitleKey(pm.title)}';
          if (seen.add(key)) {
            parsedItems.add(pm);
          }
        }
      } else if (inTocBlock) {
        inTocBlock = false;
      }
    }

    return (tocPageIndices: tocPageIndices, parsedItems: parsedItems);
  }

  static Map<int, int> _buildPrintedFooterPageMap(
    List<PageLinesData> pagesLines,
    Set<int> tocPageIndices,
  ) {
    final map = <int, int>{};
    var lastPrinted = 0;

    for (final p in pagesLines) {
      if (tocPageIndices.contains(p.pageIdx)) continue;
      final pageH = math.max(1.0, p.pageHeight);
      final edgeLines = p.lines.where(
        (l) => l.yFromTop >= pageH * 0.88 || l.yFromTop <= pageH * 0.08,
      );
      int? candidate;
      for (final l in edgeLines) {
        final m = _pageFooterRe.firstMatch(l.text.trim());
        if (m == null) continue;
        final n = int.tryParse(m.group(1)!);
        if (n != null && n >= 1 && n <= pagesLines.length + 20) {
          candidate = n;
          break;
        }
      }
      if (candidate != null && candidate >= lastPrinted) {
        map.putIfAbsent(candidate, () => p.pageIdx + 1);
        lastPrinted = candidate;
      }
    }
    return map;
  }

  static List<_TitlePageCandidate> _detectTitlePageCandidates(
    List<PageLinesData> pagesLines,
    Set<int> tocPageIndices,
  ) {
    final out = <_TitlePageCandidate>[];
    for (final p in pagesLines) {
      if (tocPageIndices.contains(p.pageIdx)) continue;
      final pageH = math.max(1.0, p.pageHeight);
      final topLines = p.lines.where((l) => l.yFromTop <= pageH * 0.45).toList();
      final hasCue = p.lines.any((l) => _titlePageCueRe.hasMatch(l.text));

      for (var i = 0; i < topLines.length; i++) {
        final l = topLines[i];
        final isColon = _colonChapterRe.hasMatch(l.text);
        final isNamed = _chapterRe.hasMatch(l.text);
        final isBigNumber = RegExp(r'^\d{1,2}$').hasMatch(l.text.trim()) &&
            l.maxFontSize >= 26 &&
            i + 1 < topLines.length;

        if (isColon || isNamed) {
          out.add(
            _TitlePageCandidate(
              title: l.text,
              chapterNum: _extractChapterNum(l.text),
              level: 1,
              pageIdx: p.pageIdx,
              yRatio: l.yFromTop / pageH,
              isTitlePageCue: hasCue,
            ),
          );
          break;
        } else if (isBigNumber) {
          final chNum = int.tryParse(l.text.trim());
          final nextText = topLines[i + 1].text.trim();
          if (chNum != null && nextText.length >= 3) {
            out.add(
              _TitlePageCandidate(
                title: '$chNum: $nextText',
                chapterNum: chNum,
                level: 1,
                pageIdx: p.pageIdx,
                yRatio: l.yFromTop / pageH,
                isTitlePageCue: hasCue,
              ),
            );
            break;
          }
        }
      }
    }
    return out;
  }

  static int _resolveChapterPdfPage({
    required _ParsedContentsItem item,
    required int totalPages,
    required Map<int, int> footerMap,
    required List<_TitlePageCandidate> titleCandidates,
  }) {
    final normItem = _normalizeTitleKey(item.title);

    // 1. Direct match on title page candidates (exact chapter number or title).
    for (final c in titleCandidates) {
      if (item.chapterNum != null && c.chapterNum == item.chapterNum) {
        return (c.pageIdx + 1).clamp(1, math.max(1, totalPages));
      }
      if (normItem.isNotEmpty && _normalizeTitleKey(c.title) == normItem) {
        return (c.pageIdx + 1).clamp(1, math.max(1, totalPages));
      }
    }

    // 2. Printed footer page lookup (handles AC116 `16969` -> `169` typo too).
    var printed = item.printedPage;
    if (printed > totalPages + 20) {
      final str = printed.toString();
      if (str.length >= 3) {
        final prefix3 = int.tryParse(str.substring(0, 3));
        if (prefix3 != null && prefix3 <= totalPages) {
          printed = prefix3;
        }
      }
    }

    final exactFooter = footerMap[printed];
    if (exactFooter != null) {
      return exactFooter.clamp(1, math.max(1, totalPages));
    }

    // 3. Nearest monotonic footer interpolation.
    int? bestKey;
    var bestDiff = 1 << 30;
    for (final k in footerMap.keys) {
      final diff = (k - printed).abs();
      if (diff < bestDiff) {
        bestDiff = diff;
        bestKey = k;
      }
    }
    if (bestKey != null) {
      final est = footerMap[bestKey]! + (printed - bestKey);
      return est.clamp(1, math.max(1, totalPages));
    }

    return printed.clamp(1, math.max(1, totalPages));
  }

  static int? _extractChapterNum(String s) {
    final colon = RegExp(r'^(\d{1,2})\s*:').firstMatch(s);
    if (colon != null) return int.tryParse(colon.group(1)!);
    final ch = RegExp(r'^(?:chapter|part|unit|module)\s+(\d{1,2})\b',
            caseSensitive: false)
        .firstMatch(s);
    if (ch != null) return int.tryParse(ch.group(1)!);
    return null;
  }

  static String _normalizeTitleKey(String s) {
    return s
        .toLowerCase()
        .replaceAll(RegExp(r'^\d+(?:\.\d+)*\s*[:.)]?\s*'), '')
        .replaceAll(RegExp(r'[^a-z0-9]+'), ' ')
        .trim();
  }
}
