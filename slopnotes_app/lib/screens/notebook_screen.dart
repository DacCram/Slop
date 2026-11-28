import 'dart:async';
import 'dart:math' as math;

import 'package:file_selector/file_selector.dart';
import 'package:material_ui/material_ui.dart';
import 'package:pdfx/pdfx.dart';

import '../models/ink.dart';
import '../models/save_state.dart';
import '../models/stylus_sample.dart';
import '../services/document_store.dart';
import '../services/ink_store.dart';
import '../theme.dart';
import '../widgets/app_chrome.dart';
import '../widgets/document_viewport.dart';
import '../widgets/state_views.dart';

enum _ScreenState { booting, empty, loading, ready, error }

class NotebookScreen extends StatefulWidget {
  const NotebookScreen({super.key});

  @override
  State<NotebookScreen> createState() => _NotebookScreenState();
}

class _NotebookScreenState extends State<NotebookScreen>
    with WidgetsBindingObserver {
  final GlobalKey<DocumentViewportState> _viewportKey =
      GlobalKey<DocumentViewportState>();
  final ValueNotifier<int> _page = ValueNotifier<int>(0);
  final ValueNotifier<double> _zoom = ValueNotifier<double>(1);
  final ValueNotifier<SaveState> _saveState = ValueNotifier<SaveState>(
    const SaveState.idle(),
  );
  final ValueNotifier<StylusSample?> _liveInput =
      ValueNotifier<StylusSample?>(null);

  DocumentStore? _store;
  InkStore? _inkStore;
  StoredDocument? _stored;
  PdfDocument? _pdf;
  List<Size>? _pageSizes;
  InkDocument? _ink;

  _ScreenState _screen = _ScreenState.booting;
  InkTool _tool = InkTool.pen;
  String? _error;
  String? _inkWarning;
  bool _importing = false;
  int _pagesRead = 0;
  int _pagesTotal = 0;
  double _loadProgress = 0;
  int _pendingSaves = 0;
  int _generation = 0;

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    _bootstrap();
  }

  @override
  void didChangeAppLifecycleState(AppLifecycleState state) {
    if (state == AppLifecycleState.inactive ||
        state == AppLifecycleState.paused) {
      final ink = _ink;
      if (ink != null && ink.activeStroke != null) {
        ink.commitActive();
        unawaited(_saveInk());
      }
    }
  }

  Future<void> _bootstrap() async {
    try {
      final store = await DocumentStore.create();
      final inkStore = InkStore(store.root);
      if (!mounted) {
        return;
      }
      _store = store;
      _inkStore = inkStore;
      final last = await store.loadLast();
      if (!mounted) {
        return;
      }
      if (last == null) {
        setState(() {
          _screen = _ScreenState.empty;
        });
        return;
      }
      await _openStored(last);
    } on Object catch (error) {
      if (mounted) {
        setState(() {
          _screen = _ScreenState.error;
          _error = error.toString();
        });
      }
    }
  }

  Future<void> _pickPdf() async {
    if (_importing || _store == null) {
      return;
    }
    setState(() {
      _importing = true;
    });

    try {
      const pdfType = XTypeGroup(
        label: 'PDF',
        uniformTypeIdentifiers: <String>['com.adobe.pdf'],
      );
      final file = await openFile(
        acceptedTypeGroups: const <XTypeGroup>[pdfType],
      );
      if (file == null) {
        return;
      }
      final bytes = await file.readAsBytes();
      if (bytes.isEmpty) {
        throw const FormatException('The selected file is empty.');
      }
      final stored = await _store!.importPdf(name: file.name, bytes: bytes);
      if (!mounted) {
        return;
      }
      await _openStored(stored);
    } on Object catch (error) {
      if (!mounted) {
        return;
      }
      await _showMessage(
        title: 'Could not import that PDF',
        message: error.toString(),
      );
    } finally {
      if (mounted) {
        setState(() {
          _importing = false;
        });
      }
    }
  }

  Future<void> _openStored(StoredDocument stored) async {
    final oldInk = _ink;
    final oldPdf = _pdf;

    // Start the old document's final save before bumping the generation so its
    // completion cannot update the new document's saved indicator.
    if (oldInk != null && oldInk.activeStroke != null) {
      oldInk.commitActive();
      unawaited(_saveInk());
    }
    final generation = ++_generation;

    setState(() {
      _screen = _ScreenState.loading;
      _stored = stored;
      _pdf = null;
      _pageSizes = null;
      _ink = null;
      _error = null;
      _inkWarning = null;
      _pagesRead = 0;
      _pagesTotal = 0;
      _loadProgress = 0;
      _pendingSaves = 0;
      _saveState.value = const SaveState.idle();
      _page.value = 0;
      _zoom.value = 1;
      _liveInput.value = null;
    });

    oldInk?.dispose();
    if (oldPdf != null) {
      unawaited(oldPdf.close());
    }

    PdfDocument? pdf;
    InkDocument? ink;
    try {
      pdf = await PdfDocument.openFile(stored.pdfPath);
      if (generation != _generation) {
        await pdf.close();
        return;
      }

      if (mounted) {
        setState(() {
          _pagesTotal = pdf!.pagesCount;
        });
      }

      final sizes = <Size>[];
      for (var pageNumber = 1; pageNumber <= pdf.pagesCount; pageNumber++) {
        final page = await pdf.getPage(pageNumber);
        try {
          sizes.add(Size(page.width, page.height));
        } finally {
          await page.close();
        }

        if (generation != _generation) {
          await pdf.close();
          return;
        }

        if (pageNumber % 4 == 0 || pageNumber == pdf.pagesCount) {
          if (mounted) {
            setState(() {
              _pagesRead = pageNumber;
              _loadProgress = pageNumber / pdf!.pagesCount;
            });
          }
        }
      }

      if (sizes.isEmpty) {
        throw StateError('The PDF contains no pages.');
      }

      String? warning;
      try {
        ink = await _inkStore!.load(stored.id);
      } on Object catch (error) {
        ink = InkDocument();
        warning = error.toString();
      }

      if (generation != _generation || !mounted) {
        await pdf.close();
        ink.dispose();
        return;
      }

      final loadedInk = ink;
      setState(() {
        _pdf = pdf;
        _pageSizes = List<Size>.unmodifiable(sizes);
        _ink = loadedInk;
        _screen = _ScreenState.ready;
        _inkWarning = warning;
        _saveState.value = loadedInk.totalStrokeCount > 0
            ? SaveState.saved(DateTime.now())
            : const SaveState.idle();
      });
    } on Object catch (error) {
      if (generation == _generation && mounted) {
        setState(() {
          _screen = _ScreenState.error;
          _error = error.toString();
        });
      }
      await pdf?.close();
      ink?.dispose();
    }
  }

  Future<void> _saveInk() async {
    final stored = _stored;
    final ink = _ink;
    final store = _inkStore;
    if (stored == null || ink == null || store == null) {
      return;
    }

    final generation = _generation;
    final snapshot = ink.toJson();
    _pendingSaves++;
    _saveState.value = const SaveState.saving();

    try {
      await store.save(stored.id, snapshot);
      if (!mounted || generation != _generation) {
        return;
      }
      _pendingSaves = math.max(0, _pendingSaves - 1);
      if (_pendingSaves == 0) {
        _saveState.value = SaveState.saved(DateTime.now());
      }
    } on Object catch (error) {
      if (!mounted || generation != _generation) {
        return;
      }
      _pendingSaves = math.max(0, _pendingSaves - 1);
      _saveState.value = SaveState.failed(error.toString());
    }
  }

  Future<void> _clearPage() async {
    final ink = _ink;
    if (ink == null) {
      return;
    }
    final pageIndex = _page.value;
    final count = ink.strokeCountForPage(pageIndex);
    if (count == 0) {
      return;
    }

    final confirmed = await showDialog<bool>(
      context: context,
      barrierColor: const Color(0x33141413),
      builder: (BuildContext dialogContext) {
        return AlertDialog(
          backgroundColor: SlopColors.canvas,
          surfaceTintColor: Colors.transparent,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: const BorderSide(color: SlopColors.border),
          ),
          title: Text(
            'Clear page ${pageIndex + 1}?',
            style: SlopType.serif.copyWith(fontSize: 25),
          ),
          content: Text(
            'This removes $count ink ${count == 1 ? 'stroke' : 'strokes'} from '
            'page ${pageIndex + 1}. The PDF itself is not changed.',
            style: SlopType.body,
          ),
          actionsPadding: const EdgeInsets.fromLTRB(20, 0, 20, 16),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(false),
              child: const Text('Cancel'),
            ),
            FilledButton(
              onPressed: () => Navigator.of(dialogContext).pop(true),
              style: FilledButton.styleFrom(
                backgroundColor: SlopColors.danger,
                foregroundColor: SlopColors.canvas,
              ),
              child: const Text('Clear page'),
            ),
          ],
        );
      },
    );

    if (confirmed != true || !mounted) {
      return;
    }
    ink.clearPage(pageIndex);
    await _saveInk();
  }

  Future<void> _showMessage({
    required String title,
    required String message,
  }) async {
    if (!mounted) {
      return;
    }
    await showDialog<void>(
      context: context,
      barrierColor: const Color(0x33141413),
      builder: (BuildContext dialogContext) {
        return AlertDialog(
          backgroundColor: SlopColors.canvas,
          surfaceTintColor: Colors.transparent,
          shape: RoundedRectangleBorder(
            borderRadius: BorderRadius.circular(10),
            side: const BorderSide(color: SlopColors.border),
          ),
          title: Text(
            title,
            style: SlopType.serif.copyWith(fontSize: 25),
          ),
          content: Text(message, style: SlopType.body),
          actions: <Widget>[
            TextButton(
              onPressed: () => Navigator.of(dialogContext).pop(),
              child: const Text('Close'),
            ),
          ],
        );
      },
    );
  }

  void _setTool(InkTool tool) {
    if (_tool == tool) {
      return;
    }
    setState(() {
      _tool = tool;
    });
  }

  @override
  void dispose() {
    WidgetsBinding.instance.removeObserver(this);
    _generation++;
    final pdf = _pdf;
    if (pdf != null) {
      unawaited(pdf.close());
    }
    _ink?.dispose();
    _page.dispose();
    _zoom.dispose();
    _saveState.dispose();
    _liveInput.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final ready = _screen == _ScreenState.ready;
    final topBusy =
        _importing ||
        _screen == _ScreenState.loading ||
        _screen == _ScreenState.booting;

    return Scaffold(
      backgroundColor: SlopColors.canvas,
      body: SafeArea(
        child: Column(
          children: <Widget>[
            SlopTopBar(
              documentName: _stored?.name,
              pageCount: _pageSizes?.length,
              saveState: ready ? _saveState : null,
              onOpenPdf: _pickPdf,
              onRetrySave: () {
                unawaited(_saveInk());
              },
              busy: topBusy,
            ),
            const Divider(height: 1),
            Expanded(child: _buildBody()),
            if (ready) ...<Widget>[
              const Divider(height: 1),
              SlopBottomBar(
                tool: _tool,
                onToolChanged: _setTool,
                page: _page,
                zoom: _zoom,
                pageCount: _pageSizes?.length ?? 0,
                ink: _ink!,
                onClearPage: () {
                  unawaited(_clearPage());
                },
                onResetZoom: () {
                  _viewportKey.currentState?.resetZoom();
                },
                liveInput: _liveInput,
              ),
            ],
          ],
        ),
      ),
    );
  }

  Widget _buildBody() {
    switch (_screen) {
      case _ScreenState.booting:
        return const Center(
          child: SizedBox(
            width: 20,
            height: 20,
            child: CircularProgressIndicator(strokeWidth: 1.5),
          ),
        );
      case _ScreenState.empty:
        return EmptyState(onOpenPdf: _pickPdf);
      case _ScreenState.loading:
        return LoadingState(
          documentName: _stored?.name ?? 'Printout.pdf',
          progress: _loadProgress,
          pagesRead: _pagesRead,
          pagesTotal: _pagesTotal,
        );
      case _ScreenState.error:
        return ErrorState(
          message: _error ?? 'Unknown error',
          onOpenPdf: _pickPdf,
        );
      case _ScreenState.ready:
        final pdf = _pdf;
        final sizes = _pageSizes;
        final ink = _ink;
        if (pdf == null || sizes == null || ink == null) {
          return const SizedBox.shrink();
        }
        return Column(
          children: <Widget>[
            if (_inkWarning != null)
              _WarningBanner(
                message: _inkWarning!,
                onDismiss: () {
                  setState(() {
                    _inkWarning = null;
                  });
                },
              ),
            Expanded(
              child: DocumentViewport(
                key: _viewportKey,
                document: pdf,
                pageSizes: sizes,
                ink: ink,
                tool: _tool,
                onPageChanged: (int page) {
                  _page.value = page;
                },
                onScaleChanged: (double scale) {
                  _zoom.value = scale;
                },
                onInkCommitted: _saveInk,
                onLiveInput: (StylusSample? sample) {
                  _liveInput.value = sample;
                },
              ),
            ),
          ],
        );
    }
  }
}

class _WarningBanner extends StatelessWidget {
  const _WarningBanner({required this.message, required this.onDismiss});

  final String message;
  final VoidCallback onDismiss;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: double.infinity,
      padding: const EdgeInsets.fromLTRB(18, 9, 8, 9),
      decoration: const BoxDecoration(
        color: Color(0xFFFBF0EB),
        border: Border(bottom: BorderSide(color: SlopColors.border)),
      ),
      child: Row(
        children: <Widget>[
          const Icon(
            Icons.warning_amber_rounded,
            size: 17,
            color: SlopColors.danger,
          ),
          const SizedBox(width: 9),
          Expanded(
            child: Text(
              'Existing ink could not be read; starting empty. $message',
              maxLines: 2,
              overflow: TextOverflow.ellipsis,
              style: SlopType.bodySmall.copyWith(color: SlopColors.danger),
            ),
          ),
          IconButton(
            onPressed: onDismiss,
            icon: const Icon(Icons.close, size: 17),
            color: SlopColors.danger,
            tooltip: 'Dismiss',
          ),
        ],
      ),
    );
  }
}
