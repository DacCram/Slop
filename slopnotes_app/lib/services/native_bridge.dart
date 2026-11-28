import 'package:flutter/services.dart';

class NativePdfBookmark {
  const NativePdfBookmark({
    required this.title,
    required this.pageNumber,
    required this.level,
  });

  final String title;
  final int pageNumber;
  final int level;
}

class NativePdfTextLine {
  const NativePdfTextLine({
    required this.text,
    required this.yFromTop,
    required this.fontSize,
  });

  final String text;
  final double yFromTop;
  final double fontSize;
}

class NativePdfPageText {
  const NativePdfPageText({
    required this.pageNumber,
    required this.widthPt,
    required this.heightPt,
    required this.lines,
  });

  final int pageNumber;
  final double widthPt;
  final double heightPt;
  final List<NativePdfTextLine> lines;
}

class NativePdfExtractResult {
  const NativePdfExtractResult({
    required this.pageCount,
    required this.bookmarks,
    required this.pages,
  });

  final int pageCount;
  final List<NativePdfBookmark> bookmarks;
  final List<NativePdfPageText> pages;
}

/// Bridge to iOS native PDFKit and UIActivityViewController.
/// Gracefully returns `null` / `false` when running under `flutter test` or non-iOS hosts.
class NativeBridge {
  static const MethodChannel _channel = MethodChannel('com.slopnotes/native');

  static Future<NativePdfExtractResult?> extractPdfOutlineAndText(
    String path, {
    int? maxPages,
  }) async {
    try {
      final raw = await _channel.invokeMapMethod<Object?, Object?>(
        'extractPdfOutlineAndText',
        <String, Object?>{
          'path': path,
          if (maxPages != null) 'maxPages': maxPages,
        },
      );
      if (raw == null) return null;

      final pageCount = (raw['pageCount'] as num?)?.toInt() ?? 0;
      final bookmarks = <NativePdfBookmark>[];
      final rawBookmarks = raw['bookmarks'];
      if (rawBookmarks is List) {
        for (final item in rawBookmarks) {
          if (item is Map) {
            final title = item['title']?.toString().trim() ?? '';
            if (title.isEmpty) continue;
            bookmarks.add(
              NativePdfBookmark(
                title: title,
                pageNumber: (item['pageNumber'] as num?)?.toInt() ?? 1,
                level: (item['level'] as num?)?.toInt() ?? 1,
              ),
            );
          }
        }
      }

      final pages = <NativePdfPageText>[];
      final rawPages = raw['pages'];
      if (rawPages is List) {
        for (final item in rawPages) {
          if (item is! Map) continue;
          final lines = <NativePdfTextLine>[];
          final rawLines = item['lines'];
          if (rawLines is List) {
            for (final line in rawLines) {
              if (line is! Map) continue;
              final text = line['text']?.toString() ?? '';
              if (text.isEmpty) continue;
              lines.add(
                NativePdfTextLine(
                  text: text,
                  yFromTop: (line['yFromTop'] as num?)?.toDouble() ?? 0.0,
                  fontSize: (line['fontSize'] as num?)?.toDouble() ?? 11.0,
                ),
              );
            }
          }
          pages.add(
            NativePdfPageText(
              pageNumber: (item['pageNumber'] as num?)?.toInt() ?? 1,
              widthPt: (item['widthPt'] as num?)?.toDouble() ?? 595.0,
              heightPt: (item['heightPt'] as num?)?.toDouble() ?? 842.0,
              lines: lines,
            ),
          );
        }
      }

      return NativePdfExtractResult(
        pageCount: pageCount,
        bookmarks: bookmarks,
        pages: pages,
      );
    } on MissingPluginException {
      return null;
    } on PlatformException {
      return null;
    }
  }

  static Future<bool> shareFile(
    String path, {
    String? subject,
  }) async {
    try {
      final ok = await _channel.invokeMethod<bool>(
        'shareFile',
        <String, Object?>{
          'path': path,
          if (subject != null) 'subject': subject,
        },
      );
      return ok ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }
}
