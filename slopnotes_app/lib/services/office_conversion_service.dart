import 'dart:convert';
import 'dart:typed_data';

import 'package:crypto/crypto.dart';
import 'package:http/http.dart' as http;
import 'package:pdfx/pdfx.dart' as pdfx;

import '../models/workspace.dart';
import 'platform_storage.dart';

/// Result of an Office -> canonical PDF conversion attempt.
enum ConversionMode { serverPdf, clientFallback, failed }

class ConversionResult {
  const ConversionResult({
    required this.mode,
    this.canonicalBlobId,
    this.canonicalPath,
    this.originalPath,
    this.pageCount = 0,
    this.pageSizes = const <PageSizeEntry>[],
    this.error,
  });

  final ConversionMode mode;
  final String? canonicalBlobId;
  final String? canonicalPath;
  final String? originalPath;
  final int pageCount;
  final List<PageSizeEntry> pageSizes;
  final String? error;

  bool get isServerPdf => mode == ConversionMode.serverPdf;
  bool get isFallback => mode == ConversionMode.clientFallback;
  bool get canRetry => mode != ConversionMode.serverPdf;

  /// Shown in the editor whenever the local OOXML renderer is used.
  String get label => isServerPdf
      ? 'Converted PDF'
      : isFallback
          ? 'Fallback preview only'
          : 'Conversion pending — retry available';

  Map<String, Object?> get printoutMeta => <String, Object?>{
        'conversionMode': mode.name,
        'conversionLabel': label,
        if (originalPath != null) 'originalOfficeBlobPath': originalPath,
        if (error != null) 'conversionError': error,
      };
}

/// A conversion that could not run (offline, transient worker error). Jobs are
/// persisted so they can be retried from Settings or on the next sync.
class ConversionJob {
  const ConversionJob({
    required this.pageId,
    required this.printoutId,
    required this.originalPath,
    required this.fileName,
    this.attempts = 0,
    this.lastError,
  });

  final String pageId;
  final String printoutId;
  final String originalPath;
  final String fileName;
  final int attempts;
  final String? lastError;

  ConversionJob copyWith({int? attempts, String? lastError}) => ConversionJob(
        pageId: pageId,
        printoutId: printoutId,
        originalPath: originalPath,
        fileName: fileName,
        attempts: attempts ?? this.attempts,
        lastError: lastError,
      );

  Map<String, Object?> toJson() => <String, Object?>{
        'pageId': pageId,
        'printoutId': printoutId,
        'originalPath': originalPath,
        'fileName': fileName,
        'attempts': attempts,
        if (lastError != null) 'lastError': lastError,
      };

  static ConversionJob? fromJson(Object? raw) {
    if (raw is! Map) return null;
    final pageId = raw['pageId']?.toString();
    final printoutId = raw['printoutId']?.toString();
    final originalPath = raw['originalPath']?.toString();
    if (pageId == null || printoutId == null || originalPath == null) {
      return null;
    }
    return ConversionJob(
      pageId: pageId,
      printoutId: printoutId,
      originalPath: originalPath,
      fileName: raw['fileName']?.toString() ?? 'Document',
      attempts: (raw['attempts'] as num?)?.toInt() ?? 0,
      lastError: raw['lastError']?.toString(),
    );
  }
}

/// Calls the authenticated `/api/convert` worker route, validates the returned
/// PDF, and stores the original Office blob plus the canonical PDF blob.
class OfficeConversionService {
  OfficeConversionService({
    required this.storage,
    required this.workerOrigin,
    required this.authToken,
    this.client,
    this.pdfValidator,
  });

  final PlatformStorage storage;
  final String workerOrigin;
  final String authToken;
  final http.Client? client;

  /// Injectable in tests; production reads page count/sizes with pdfx.
  final Future<(int, List<PageSizeEntry>)?> Function(Uint8List bytes)?
      pdfValidator;

  static const String queueKey = 'conversion_queue.json';
  static const List<String> convertibleExtensions = <String>[
    '.pptx',
    '.docx',
    '.xlsx',
  ];

  static bool isConvertible(String fileName) {
    final lower = fileName.toLowerCase();
    return convertibleExtensions.any(lower.endsWith);
  }

  Future<ConversionResult> convert({
    required Uint8List bytes,
    required String fileName,
  }) async {
    final originalDigest = sha256.convert(bytes).toString();
    final originalExt = _extension(fileName);
    final originalPath = 'documents/$originalDigest$originalExt';
    if (!await storage.exists(originalPath)) {
      await storage.writeBytes(originalPath, bytes);
    }

    final base = workerOrigin.trim().replaceAll(RegExp(r'/+$'), '');
    if (base.isEmpty || authToken.trim().isEmpty) {
      return ConversionResult(
        mode: ConversionMode.clientFallback,
        originalPath: originalPath,
        error: 'Conversion service not connected',
      );
    }

    final client = this.client ?? http.Client();
    try {
      final boundary = '----SlopNotes${DateTime.now().microsecondsSinceEpoch}';
      final safeName = fileName.replaceAll(RegExp(r'[\r\n"]'), '_');
      final mime = _mimeFor(originalExt);
      final body = Uint8List.fromList(<int>[
        ...utf8.encode(
          '--$boundary\r\n'
          'Content-Disposition: form-data; name="file"; filename="$safeName"\r\n'
          'Content-Type: $mime\r\n\r\n',
        ),
        ...bytes,
        ...utf8.encode('\r\n--$boundary--\r\n'),
      ]);
      final req = http.Request(
        'POST',
        Uri.parse('$base/api/convert'),
      )
        ..headers.addAll(<String, String>{
          'Authorization': 'Bearer $authToken',
          'Content-Type': 'multipart/form-data; boundary=$boundary',
          'Accept': 'application/pdf, application/json',
        })
        ..bodyBytes = body;

      final res = await client.send(req).timeout(const Duration(seconds: 90));
      final responseBytes = await res.stream.fold<List<int>>(
        <int>[],
        (acc, chunk) => acc..addAll(chunk),
      );
      final contentType = _header(res.headers, 'content-type');

      if (res.statusCode == 200 && contentType.contains('application/json')) {
        final decoded = jsonDecode(utf8.decode(responseBytes)) as Map?;
        final mode = decoded?['mode']?.toString();
        if (mode == 'client-fallback') {
          return ConversionResult(
            mode: ConversionMode.clientFallback,
            originalPath: originalPath,
            error: decoded?['reason']?.toString(),
          );
        }
      }

      if (res.statusCode != 200 ||
          !_hasPdfMagic(responseBytes) ||
          (contentType.isNotEmpty &&
              !contentType.toLowerCase().contains('pdf') &&
              !contentType.toLowerCase().contains('octet-stream'))) {
        return ConversionResult(
          mode: ConversionMode.failed,
          originalPath: originalPath,
          error: 'Conversion failed (HTTP ${res.statusCode})',
        );
      }

      final pdfBytes = Uint8List.fromList(responseBytes);
      final validation = pdfValidator != null
          ? await pdfValidator!(pdfBytes)
          : await _validatePdf(pdfBytes);
      if (validation == null) {
        return ConversionResult(
          mode: ConversionMode.failed,
          originalPath: originalPath,
          error: 'Converted file is not a readable PDF',
        );
      }

      final canonicalId = sha256.convert(pdfBytes).toString();
      final canonicalPath = 'documents/$canonicalId.pdf';
      if (!await storage.exists(canonicalPath)) {
        await storage.writeBytes(canonicalPath, pdfBytes);
      }
      return ConversionResult(
        mode: ConversionMode.serverPdf,
        canonicalBlobId: canonicalId,
        canonicalPath: canonicalPath,
        originalPath: originalPath,
        pageCount: validation.$1,
        pageSizes: validation.$2,
      );
    } catch (e) {
      return ConversionResult(
        mode: ConversionMode.failed,
        originalPath: originalPath,
        error: e.toString(),
      );
    } finally {
      if (this.client == null) client.close();
    }
  }

  Future<List<ConversionJob>> loadQueue() async {
    final raw = await storage.readString(queueKey);
    if (raw == null || raw.isEmpty) return <ConversionJob>[];
    try {
      final decoded = jsonDecode(raw) as List;
      final jobs = <ConversionJob>[];
      for (final item in decoded) {
        final job = ConversionJob.fromJson(item);
        if (job != null) jobs.add(job);
      }
      return jobs;
    } catch (_) {
      return <ConversionJob>[];
    }
  }

  Future<void> saveQueue(List<ConversionJob> jobs) =>
      storage.writeString(
        queueKey,
        jsonEncode(<Object?>[for (final job in jobs) job.toJson()]),
      );

  Future<void> enqueue(ConversionJob job) async {
    final jobs = await loadQueue();
    final idx = jobs.indexWhere(
      (j) => j.pageId == job.pageId && j.printoutId == job.printoutId,
    );
    if (idx >= 0) {
      jobs[idx] = job.copyWith(attempts: jobs[idx].attempts + 1);
    } else {
      jobs.add(job);
    }
    await saveQueue(jobs);
  }

  Future<void> remove(String pageId, String printoutId) async {
    final jobs = await loadQueue();
    jobs.removeWhere(
      (j) => j.pageId == pageId && j.printoutId == printoutId,
    );
    await saveQueue(jobs);
  }

  /// Retries a queued job by reading its original blob from local storage.
  Future<ConversionResult> retry(ConversionJob job) async {
    final bytes = await storage.readBytes(job.originalPath);
    if (bytes == null || bytes.isEmpty) {
      return ConversionResult(
        mode: ConversionMode.failed,
        originalPath: job.originalPath,
        error: 'Original Office file is missing',
      );
    }
    return convert(bytes: bytes, fileName: job.fileName);
  }

  /// Header names are lowercased by real HTTP clients but MockClient and some
  /// embedded runtimes preserve the original casing.
  static String _header(Map<String, String> headers, String name) {
    final direct = headers[name];
    if (direct != null) return direct;
    final lower = name.toLowerCase();
    for (final entry in headers.entries) {
      if (entry.key.toLowerCase() == lower) return entry.value;
    }
    return '';
  }

  static bool _hasPdfMagic(List<int> bytes) =>
      bytes.length >= 5 &&
      bytes[0] == 0x25 &&
      bytes[1] == 0x50 &&
      bytes[2] == 0x44 &&
      bytes[3] == 0x46 &&
      bytes[4] == 0x2d;

  static Future<(int, List<PageSizeEntry>)?> _validatePdf(
    Uint8List bytes,
  ) async {
    pdfx.PdfDocument? doc;
    try {
      doc = await pdfx.PdfDocument.openData(bytes);
      final count = doc.pagesCount < 1 ? 1 : doc.pagesCount;
      final sizes = <PageSizeEntry>[];
      for (var i = 1; i <= count && i <= 200; i++) {
        final page = await doc.getPage(i);
        sizes.add(
          PageSizeEntry(
            widthPt: page.width,
            heightPt: page.height,
          ),
        );
        await page.close();
      }
      while (sizes.length < count) {
        sizes.add(sizes.last);
      }
      return (count, sizes);
    } catch (_) {
      return null;
    } finally {
      await doc?.close();
    }
  }

  static String _extension(String fileName) {
    final lower = fileName.toLowerCase();
    for (final ext in convertibleExtensions) {
      if (lower.endsWith(ext)) return ext;
    }
    final dot = lower.lastIndexOf('.');
    return dot >= 0 ? lower.substring(dot) : '';
  }

  static String _mimeFor(String ext) => switch (ext) {
        '.pptx' =>
          'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        '.docx' =>
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        '.xlsx' =>
          'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        _ => 'application/octet-stream',
      };
}
