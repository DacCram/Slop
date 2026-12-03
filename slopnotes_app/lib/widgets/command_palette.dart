import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';
import '../utils/os_shortcuts.dart';

Future<void> showCommandPalette({
  required BuildContext context,
  required SlopTokens tokens,
  required WorkspaceStore workspace,
  required ValueChanged<NotePage> onOpenPage,
  ValueChanged<NoteNotebook>? onOpenNotebook,
  VoidCallback? onQuickNote,
  VoidCallback? onOpenImport,
  VoidCallback? onOpenLibrary,
  VoidCallback? onOpenSettings,
  bool initialShowShortcuts = false,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => _CommandPaletteDialog(
      tokens: tokens,
      workspace: workspace,
      onOpenPage: onOpenPage,
      onOpenNotebook: onOpenNotebook,
      onQuickNote: onQuickNote,
      onOpenImport: onOpenImport,
      onOpenLibrary: onOpenLibrary,
      onOpenSettings: onOpenSettings,
      initialShowShortcuts: initialShowShortcuts,
    ),
  );
}

enum _PaletteMatchSource { notebook, title, text, tag, ocr, printout, recent }

class _PaletteEntry {
  const _PaletteEntry({
    required this.source,
    this.notebook,
    this.page,
    required this.title,
    required this.subtitle,
    this.snippet,
    this.colorHex = '#D97757',
    this.printoutLabel,
  });

  final _PaletteMatchSource source;
  final NoteNotebook? notebook;
  final NotePage? page;
  final String title;
  final String subtitle;
  final String? snippet;
  final String colorHex;
  final String? printoutLabel;
}

class _CommandPaletteDialog extends StatefulWidget {
  const _CommandPaletteDialog({
    required this.tokens,
    required this.workspace,
    required this.onOpenPage,
    this.onOpenNotebook,
    this.onQuickNote,
    this.onOpenImport,
    this.onOpenLibrary,
    this.onOpenSettings,
    this.initialShowShortcuts = false,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;
  final ValueChanged<NotePage> onOpenPage;
  final ValueChanged<NoteNotebook>? onOpenNotebook;
  final VoidCallback? onQuickNote;
  final VoidCallback? onOpenImport;
  final VoidCallback? onOpenLibrary;
  final VoidCallback? onOpenSettings;
  final bool initialShowShortcuts;

  @override
  State<_CommandPaletteDialog> createState() => _CommandPaletteDialogState();
}

class _CommandPaletteDialogState extends State<_CommandPaletteDialog> {
  final TextEditingController _queryCtrl = TextEditingController();
  final FocusNode _inputFocus = FocusNode(debugLabel: 'CommandPaletteInput');
  String _query = '';
  bool _showShortcuts = false;
  int _selectedIndex = 0;

  @override
  void initState() {
    super.initState();
    _showShortcuts = widget.initialShowShortcuts;
  }

  @override
  void dispose() {
    _queryCtrl.dispose();
    _inputFocus.dispose();
    super.dispose();
  }

  String _excerpt(String raw, String q, [int maxLen = 90]) {
    final clean = raw.replaceAll(RegExp(r'\s+'), ' ').trim();
    if (clean.isEmpty) return '';
    if (q.isEmpty) {
      return clean.length <= maxLen
          ? clean
          : '${clean.substring(0, maxLen - 1)}…';
    }
    final idx = clean.toLowerCase().indexOf(q);
    if (idx < 0) {
      return clean.length <= maxLen
          ? clean
          : '${clean.substring(0, maxLen - 1)}…';
    }
    final start = math.max(0, idx - 24);
    final end = math.min(clean.length, start + maxLen);
    final prefix = start > 0 ? '…' : '';
    final suffix = end < clean.length ? '…' : '';
    return '$prefix${clean.substring(start, end)}$suffix';
  }

  /// "Notebook › Section" context line for page results.
  String _contextLine(String? notebook, String? section) {
    final parts = <String>[
      if ((notebook ?? '').trim().isNotEmpty) notebook!.trim(),
      if ((section ?? '').trim().isNotEmpty) section!.trim(),
    ];
    return parts.join(' › ');
  }

  List<String> _extractTags(NotePage pg) {
    final raw = pg.webExtra?['tags'];
    if (raw is! List) return const <String>[];
    final out = <String>[];
    for (final item in raw) {
      if (item is String && item.trim().isNotEmpty) {
        out.add(item.trim());
      } else if (item is Map) {
        final label = item['label']?.toString().trim() ?? '';
        if (label.isNotEmpty) out.add(label);
      }
    }
    return out;
  }

  List<_PaletteEntry> _buildEntries() {
    final q = _query.trim().toLowerCase();
    final entries = <_PaletteEntry>[];

    final allNbs = widget.workspace.activeNotebooks;
    final matchingNbs = q.isEmpty
        ? allNbs.take(6).toList()
        : allNbs.where((nb) {
            return nb.title.toLowerCase().contains(q) ||
                (nb.courseCode?.toLowerCase().contains(q) ?? false) ||
                (nb.folder?.toLowerCase().contains(q) ?? false);
          }).toList();

    for (final nb in matchingNbs) {
      final pgCount = widget.workspace.pagesForNotebook(nb.id).length;
      final folder = (nb.folder ?? '').trim();
      entries.add(
        _PaletteEntry(
          source: _PaletteMatchSource.notebook,
          notebook: nb,
          title: nb.title,
          subtitle:
              '${folder.isEmpty ? 'Notebook' : folder}, $pgCount ${pgCount == 1 ? 'page' : 'pages'}',
          colorHex: nb.colorHex,
        ),
      );
    }

    final activePages = widget.workspace.activePages;
    if (q.isEmpty) {
      for (final pg in activePages.take(18)) {
        final nb = widget.workspace.notebookById(pg.notebookId);
        final sec = widget.workspace.sectionById(pg.sectionId);
        final snip = pg.ocrText.trim().isNotEmpty
            ? _excerpt(pg.ocrText, '', 72)
            : (pg.strokeCount > 0 ? '${pg.strokeCount} strokes' : null);
        entries.add(
          _PaletteEntry(
            source: _PaletteMatchSource.recent,
            page: pg,
            title: pg.title,
            subtitle: _contextLine(nb?.title, sec?.title),
            snippet: snip,
            colorHex: nb?.colorHex ?? '#D97757',
            printoutLabel:
                pg.hasPrintouts ? pg.printouts.first.kind.name.toUpperCase() : null,
          ),
        );
      }
      return entries;
    }

    var pageMatches = 0;
    for (final pg in activePages) {
      if (pageMatches >= 18) break;
      final nb = widget.workspace.notebookById(pg.notebookId);
      final sec = widget.workspace.sectionById(pg.sectionId);
      final nbMeta = '${nb?.title ?? ''} ${sec?.title ?? ''}'.toLowerCase();

      _PaletteMatchSource? matchedSource;
      String? snippet;

      if (pg.title.toLowerCase().contains(q) || nbMeta.contains(q)) {
        matchedSource = _PaletteMatchSource.title;
      }

      if (matchedSource == null) {
        final textSource = <String>[
          for (final tb in pg.textBoxes)
            if (tb.text.trim().isNotEmpty) tb.text.trim(),
        ].join(' · ');
        if (textSource.toLowerCase().contains(q)) {
          matchedSource = _PaletteMatchSource.text;
          snippet = _excerpt(textSource, q);
        }
      }

      if (matchedSource == null) {
        final tags = _extractTags(pg);
        final hitTag = tags.cast<String?>().firstWhere(
              (t) => t != null && t.toLowerCase().contains(q),
              orElse: () => null,
            );
        if (hitTag != null) {
          matchedSource = _PaletteMatchSource.tag;
          snippet = '#$hitTag';
        }
      }

      if (matchedSource == null && pg.ocrText.toLowerCase().contains(q)) {
        matchedSource = _PaletteMatchSource.ocr;
        snippet = _excerpt(pg.ocrText, q);
      }

      if (matchedSource == null) {
        for (final pr in pg.printouts) {
          if (pr.fileName.toLowerCase().contains(q) ||
              pr.extractedText.toLowerCase().contains(q)) {
            matchedSource = _PaletteMatchSource.printout;
            snippet = pr.extractedText.toLowerCase().contains(q)
                ? _excerpt(pr.extractedText, q)
                : pr.fileName;
            break;
          }
        }
      }

      if (matchedSource != null) {
        pageMatches++;
        entries.add(
          _PaletteEntry(
            source: matchedSource,
            page: pg,
            title: pg.title,
            subtitle: _contextLine(nb?.title, sec?.title),
            snippet: snippet,
            colorHex: nb?.colorHex ?? '#D97757',
            printoutLabel:
                pg.hasPrintouts ? pg.printouts.first.kind.name.toUpperCase() : null,
          ),
        );
      }
    }
    return entries;
  }

  void _activateEntry(_PaletteEntry entry) {
    Navigator.of(context).pop();
    if (entry.page != null) {
      widget.onOpenPage(entry.page!);
      return;
    }
    final nb = entry.notebook;
    if (nb != null) {
      if (widget.onOpenNotebook != null) {
        widget.onOpenNotebook!(nb);
      } else {
        final pages = widget.workspace.pagesForNotebook(nb.id);
        final candidate = widget.workspace.pageById(nb.lastPageId);
        final pg = (candidate != null && !candidate.isDeleted)
            ? candidate
            : pages.firstOrNull;
        if (pg != null) widget.onOpenPage(pg);
      }
    }
  }

  KeyEventResult _handleKeyEvent(
    FocusNode node,
    KeyEvent event,
    List<_PaletteEntry> entries,
  ) {
    if (event is! KeyDownEvent) return KeyEventResult.ignored;
    if (event.logicalKey == LogicalKeyboardKey.escape) {
      Navigator.of(context).pop();
      return KeyEventResult.handled;
    }
    if (_showShortcuts || entries.isEmpty) return KeyEventResult.ignored;

    if (event.logicalKey == LogicalKeyboardKey.arrowDown) {
      setState(() => _selectedIndex = (_selectedIndex + 1) % entries.length);
      return KeyEventResult.handled;
    }
    if (event.logicalKey == LogicalKeyboardKey.arrowUp) {
      setState(
        () => _selectedIndex =
            (_selectedIndex - 1 + entries.length) % entries.length,
      );
      return KeyEventResult.handled;
    }
    if (event.logicalKey == LogicalKeyboardKey.pageDown) {
      setState(
        () => _selectedIndex = math.min(entries.length - 1, _selectedIndex + 5),
      );
      return KeyEventResult.handled;
    }
    if (event.logicalKey == LogicalKeyboardKey.pageUp) {
      setState(() => _selectedIndex = math.max(0, _selectedIndex - 5));
      return KeyEventResult.handled;
    }
    if (event.logicalKey == LogicalKeyboardKey.enter) {
      final idx = _selectedIndex.clamp(0, entries.length - 1);
      _activateEntry(entries[idx]);
      return KeyEventResult.handled;
    }
    return KeyEventResult.ignored;
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final shortcuts = OsShortcuts.detect();
    final entries = _showShortcuts ? const <_PaletteEntry>[] : _buildEntries();
    if (_selectedIndex >= entries.length && entries.isNotEmpty) {
      _selectedIndex = entries.length - 1;
    } else if (entries.isEmpty) {
      _selectedIndex = 0;
    }

    return Dialog(
      backgroundColor: Colors.transparent,
      elevation: 0,
      insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 36),
      child: Focus(
        onKeyEvent: (node, event) => _handleKeyEvent(node, event, entries),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 680, maxHeight: 580),
          child: GlassSheet(
            tokens: tokens,
            radius: 32,
            padding: const EdgeInsets.fromLTRB(16, 16, 16, 12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                // Search capsule + close orb.
                Row(
                  children: <Widget>[
                    Expanded(
                      child: GlassSearchCapsule(
                        tokens: tokens,
                        controller: _queryCtrl,
                        focusNode: _inputFocus,
                        autofocus: true,
                        blur: false,
                        height: 48,
                        hintText: 'Search notebooks, pages, printouts, OCR...',
                        shortcutHint: shortcuts.format('Mod+K'),
                        onChanged: (v) => setState(() {
                          _query = v;
                          _selectedIndex = 0;
                          if (_showShortcuts && v.trim().isNotEmpty) {
                            _showShortcuts = false;
                          }
                        }),
                      ),
                    ),
                    const SizedBox(width: 8),
                    GlassOrb(
                      tokens: tokens,
                      icon: Icons.close_rounded,
                      tooltip: 'Close',
                      size: GlassMetrics.orbMedium,
                      onPressed: () => Navigator.of(context).pop(),
                    ),
                  ],
                ),
                const SizedBox(height: 12),

                // Quick actions.
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: <Widget>[
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Quick note',
                      icon: Icons.edit_note_rounded,
                      leadingAccentOrb: true,
                      height: 36,
                      fontSize: 12.5,
                      onPressed: () {
                        Navigator.of(context).pop();
                        widget.onQuickNote?.call();
                      },
                    ),
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Import OneNote / PDF',
                      icon: Icons.upload_file_outlined,
                      height: 36,
                      fontSize: 12.5,
                      onPressed: () {
                        Navigator.of(context).pop();
                        widget.onOpenImport?.call();
                      },
                    ),
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Library',
                      icon: Icons.auto_stories_outlined,
                      height: 36,
                      fontSize: 12.5,
                      onPressed: () {
                        Navigator.of(context).pop();
                        widget.onOpenLibrary?.call();
                      },
                    ),
                    Semantics(
                      identifier: 'command-palette-shortcuts-toggle',
                      button: true,
                      child: GlassCapsule(
                        tokens: tokens,
                        label: 'Shortcuts',
                        icon: Icons.keyboard_outlined,
                        height: 36,
                        fontSize: 12.5,
                        selected: _showShortcuts,
                        onPressed: () =>
                            setState(() => _showShortcuts = !_showShortcuts),
                      ),
                    ),
                    GlassCapsule(
                      tokens: tokens,
                      label: 'Settings',
                      icon: Icons.settings_outlined,
                      height: 36,
                      fontSize: 12.5,
                      onPressed: () {
                        Navigator.of(context).pop();
                        widget.onOpenSettings?.call();
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 10),

                // Body: shortcuts or search results.
                Expanded(
                  child: _showShortcuts
                      ? _buildShortcutsView(tokens, shortcuts)
                      : _buildResultsList(tokens, entries),
                ),

                const SizedBox(height: 8),
                // Key hints only where there is room for them (wide
                // layouts with a keyboard); the count always shows.
                LayoutBuilder(
                  builder: (context, constraints) => Row(
                    children: <Widget>[
                      if (constraints.maxWidth >= 480) ...<Widget>[
                        _footerHint(tokens, '↑ ↓', 'navigate'),
                        const SizedBox(width: 12),
                        _footerHint(tokens, '↵', 'select'),
                        const SizedBox(width: 12),
                        _footerHint(tokens, 'esc', 'close'),
                        const SizedBox(width: 12),
                      ],
                      Expanded(
                        child: Text(
                          _showShortcuts
                              ? 'Keyboard shortcuts'
                              : '${entries.length} ${entries.length == 1 ? 'item' : 'items'}',
                          textAlign: TextAlign.right,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 11.5,
                          ),
                        ),
                      ),
                    ],
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _footerHint(SlopTokens tokens, String keys, String label) {
    return Row(
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        _KeyCap(tokens: tokens, keys: keys, small: true),
        const SizedBox(width: 5),
        Text(
          label,
          style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
        ),
      ],
    );
  }

  Widget _buildResultsList(SlopTokens tokens, List<_PaletteEntry> entries) {
    if (entries.isEmpty) {
      return Center(
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Container(
              width: GlassMetrics.orbLarge,
              height: GlassMetrics.orbLarge,
              decoration: BoxDecoration(
                color: tokens.surfaceSoft,
                shape: BoxShape.circle,
              ),
              child: Icon(
                Icons.search_off_rounded,
                size: 22,
                color: tokens.textSubtle,
              ),
            ),
            const SizedBox(height: 10),
            Text(
              'No matching notebooks or pages found.',
              style: TextStyle(color: tokens.textMuted, fontSize: 13.5),
            ),
          ],
        ),
      );
    }

    return ListView.builder(
      padding: const EdgeInsets.symmetric(vertical: 4),
      itemCount: entries.length,
      itemBuilder: (context, idx) {
        final item = entries[idx];
        return Padding(
          padding: const EdgeInsets.only(bottom: 2),
          child: _PaletteResultRow(
            tokens: tokens,
            entry: item,
            selected: idx == _selectedIndex,
            onPressed: () => _activateEntry(item),
          ),
        );
      },
    );
  }

  Widget _buildShortcutsView(SlopTokens tokens, OsShortcuts shortcuts) {
    final groups = <({
      String title,
      IconData icon,
      List<({String label, String keys})> rows,
    })>[
      (
        title: 'Navigate',
        icon: Icons.explore_outlined,
        rows: <({String label, String keys})>[
          (label: 'Previous / next page', keys: 'PgUp / PgDn'),
          (label: 'Start / end of document', keys: 'Home / End'),
          (label: 'Go to page', keys: shortcuts.format('Mod+G')),
          (label: 'Find in this document', keys: shortcuts.format('Mod+F')),
          (label: 'Search all notes', keys: shortcuts.format('Mod+K')),
          (label: 'Pan the page', keys: 'Space + drag'),
          (label: 'Zoom in / out / reset', keys: shortcuts.format('Mod++ / - / 0')),
        ],
      ),
      (
        title: 'Edit',
        icon: Icons.edit_outlined,
        rows: <({String label, String keys})>[
          (label: 'Undo', keys: shortcuts.format('Mod+Z')),
          (
            label: 'Redo',
            keys: '${shortcuts.format('Mod+Y')} / ${shortcuts.format('Mod+Shift+Z')}',
          ),
          (label: 'Select all', keys: shortcuts.format('Mod+A')),
          (label: 'Duplicate', keys: shortcuts.format('Mod+D')),
          (label: 'Copy / paste', keys: shortcuts.format('Mod+C / V')),
          (label: 'Delete selection', keys: 'Del / Backspace'),
          (label: 'Nudge selection', keys: 'Arrows / Shift+Arrows'),
          (label: 'Deselect, close menus', keys: 'Esc'),
        ],
      ),
      (
        title: 'Pen and tools',
        icon: Icons.draw_outlined,
        rows: const <({String label, String keys})>[
          (
            label: 'Pen, highlight, eraser, lasso, text, select',
            keys: 'B / H / E / L / T / V',
          ),
          (label: 'Thinner / thicker', keys: '[ / ]'),
          (label: 'Pick a colour', keys: '1 2 3 4'),
        ],
      ),
      (
        title: 'iPad and pen',
        icon: Icons.tablet_mac_outlined,
        rows: const <({String label, String keys})>[
          (label: 'Undo', keys: 'Two-finger tap'),
          (label: 'Redo', keys: 'Three-finger tap'),
          (
            label: 'Switch between pen and eraser',
            keys: 'Pencil / pen button',
          ),
          (label: 'Zoom', keys: 'Pinch'),
        ],
      ),
    ];

    return LayoutBuilder(
      builder: (context, constraints) {
        final twoCol = constraints.maxWidth >= 520;
        Widget card(int i) =>
            _shortcutGroupCard(tokens, groups[i].title, groups[i].icon, groups[i].rows);
        if (!twoCol) {
          return ListView(
            padding: const EdgeInsets.symmetric(vertical: 6),
            children: <Widget>[
              for (var i = 0; i < groups.length; i++) ...<Widget>[
                card(i),
                const SizedBox(height: 10),
              ],
            ],
          );
        }
        return SingleChildScrollView(
          padding: const EdgeInsets.symmetric(vertical: 6),
          child: Column(
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(child: card(0)),
                  const SizedBox(width: 10),
                  Expanded(child: card(1)),
                ],
              ),
              const SizedBox(height: 10),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(child: card(2)),
                  const SizedBox(width: 10),
                  Expanded(child: card(3)),
                ],
              ),
            ],
          ),
        );
      },
    );
  }

  Widget _shortcutGroupCard(
    SlopTokens tokens,
    String title,
    IconData icon,
    List<({String label, String keys})> rows,
  ) {
    return GlassSurface(
      tokens: tokens,
      blur: false,
      shadow: false,
      radius: 24,
      padding: const EdgeInsets.fromLTRB(14, 12, 12, 10),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Row(
            children: <Widget>[
              Container(
                width: 28,
                height: 28,
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(icon, size: 15, color: tokens.accent),
              ),
              const SizedBox(width: 8),
              Text(
                title,
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 14,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
          const SizedBox(height: 10),
          for (final row in rows)
            Padding(
              padding: const EdgeInsets.only(bottom: 6),
              child: Row(
                children: <Widget>[
                  Expanded(
                    child: Text(
                      row.label,
                      style: TextStyle(color: tokens.textMuted, fontSize: 12.5),
                    ),
                  ),
                  const SizedBox(width: 8),
                  _KeyCap(tokens: tokens, keys: row.keys),
                ],
              ),
            ),
        ],
      ),
    );
  }
}

/// Capsule key cap for a shortcut.
class _KeyCap extends StatelessWidget {
  const _KeyCap({required this.tokens, required this.keys, this.small = false});

  final SlopTokens tokens;
  final String keys;
  final bool small;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: EdgeInsets.symmetric(horizontal: small ? 7 : 9, vertical: 2),
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: tokens.glassBorderStrong),
      ),
      child: Text(
        keys,
        style: TextStyle(
          color: small ? tokens.textMuted : tokens.text,
          fontSize: small ? 10.5 : 11,
          fontFamily: tokens.monoFontFamily,
          fontWeight: FontWeight.w600,
        ),
      ),
    );
  }
}

/// One search result: circular source icon, title, context line, snippet.
/// The keyboard-selected row sits on a raised glass bead.
class _PaletteResultRow extends StatelessWidget {
  const _PaletteResultRow({
    required this.tokens,
    required this.entry,
    required this.selected,
    required this.onPressed,
  });

  final SlopTokens tokens;
  final _PaletteEntry entry;
  final bool selected;
  final VoidCallback onPressed;

  static IconData _iconFor(_PaletteMatchSource source) {
    switch (source) {
      case _PaletteMatchSource.notebook:
        return Icons.auto_stories_rounded;
      case _PaletteMatchSource.title:
        return Icons.description_outlined;
      case _PaletteMatchSource.text:
        return Icons.notes_rounded;
      case _PaletteMatchSource.tag:
        return Icons.sell_outlined;
      case _PaletteMatchSource.ocr:
        return Icons.gesture_rounded;
      case _PaletteMatchSource.printout:
        return Icons.picture_as_pdf_outlined;
      case _PaletteMatchSource.recent:
        return Icons.history_rounded;
    }
  }

  static String _sourceLabel(_PaletteMatchSource source) {
    switch (source) {
      case _PaletteMatchSource.notebook:
        return 'Notebook';
      case _PaletteMatchSource.title:
        return 'Title';
      case _PaletteMatchSource.text:
        return 'Text';
      case _PaletteMatchSource.tag:
        return 'Tag';
      case _PaletteMatchSource.ocr:
        return 'Handwriting';
      case _PaletteMatchSource.printout:
        return 'Printout';
      case _PaletteMatchSource.recent:
        return 'Recent';
    }
  }

  @override
  Widget build(BuildContext context) {
    final color = hexToColor(entry.colorHex);
    final isNotebook = entry.source == _PaletteMatchSource.notebook;
    final orbFill = isNotebook ? color : color.withValues(alpha: 0.14);
    final orbInk = isNotebook
        ? (contrastRatio(Colors.white, color) >= 3.0
            ? Colors.white
            : tokens.markerInk)
        : color;

    return GlassPressable(
      selected: selected,
      onPressed: onPressed,
      builder: (context, state) {
        final highlighted = selected || state.hovered || state.focused;
        return AnimatedContainer(
          duration: GlassMetrics.motion(context, GlassMetrics.press),
          padding: const EdgeInsets.fromLTRB(8, 8, 12, 8),
          decoration: BoxDecoration(
            color: selected
                ? tokens.beadFill
                : (highlighted ? tokens.surfaceSoftHover : Colors.transparent),
            borderRadius: BorderRadius.circular(24),
            border: Border.all(
              color: selected ? tokens.beadBorder : Colors.transparent,
            ),
            boxShadow: selected
                ? <BoxShadow>[
                    BoxShadow(
                      color: tokens.beadShadow,
                      blurRadius: 10,
                      offset: const Offset(0, 2),
                    ),
                  ]
                : null,
          ),
          child: Row(
            children: <Widget>[
              Container(
                width: GlassMetrics.orbMedium,
                height: GlassMetrics.orbMedium,
                decoration: BoxDecoration(
                  color: orbFill,
                  shape: BoxShape.circle,
                ),
                child: Icon(_iconFor(entry.source), size: 18, color: orbInk),
              ),
              const SizedBox(width: 12),
              Expanded(
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      entry.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 15,
                        fontWeight: FontWeight.w500,
                        fontFamily: tokens.serifFamily,
                      ),
                    ),
                    const SizedBox(height: 1),
                    Text(
                      entry.subtitle,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(color: tokens.textSubtle, fontSize: 12),
                    ),
                    if (entry.snippet != null && entry.snippet!.isNotEmpty)
                      Padding(
                        padding: const EdgeInsets.only(top: 2),
                        child: Text(
                          entry.snippet!,
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.textMuted,
                            fontSize: 12,
                          ),
                        ),
                      ),
                  ],
                ),
              ),
              const SizedBox(width: 8),
              if (entry.printoutLabel != null)
                Container(
                  margin: const EdgeInsets.only(right: 6),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.accentSoft,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    entry.printoutLabel!,
                    style: TextStyle(
                      color: tokens.accent,
                      fontSize: 10.5,
                      fontWeight: FontWeight.w700,
                    ),
                  ),
                ),
              Text(
                _sourceLabel(entry.source),
                style: TextStyle(color: tokens.textSubtle, fontSize: 11),
              ),
              if (selected) ...<Widget>[
                const SizedBox(width: 6),
                Icon(
                  Icons.keyboard_return_rounded,
                  size: 14,
                  color: tokens.textSubtle,
                ),
              ],
            ],
          ),
        );
      },
    );
  }
}
