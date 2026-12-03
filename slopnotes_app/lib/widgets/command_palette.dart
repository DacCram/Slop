import 'dart:math' as math;

import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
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
              '${folder.isEmpty ? 'Notebook' : folder} · $pgCount ${pgCount == 1 ? 'page' : 'pages'}',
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
            subtitle: '${nb?.title ?? ''} · ${sec?.title ?? ''}',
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
            subtitle: '${nb?.title ?? ''} · ${sec?.title ?? ''}',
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
          constraints: const BoxConstraints(maxWidth: 660, maxHeight: 560),
          child: SlopGlassSurface(
            tokens: tokens,
            strong: true,
            borderRadius: 30,
            padding: const EdgeInsets.fromLTRB(16, 12, 16, 10),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                // Search row
                Row(
                  children: <Widget>[
                    const SizedBox(width: 4),
                    Icon(Icons.search, size: 19, color: tokens.textMuted),
                    const SizedBox(width: 10),
                    Expanded(
                      child: TextField(
                        controller: _queryCtrl,
                        focusNode: _inputFocus,
                        autofocus: true,
                        onChanged: (v) => setState(() {
                          _query = v;
                          _selectedIndex = 0;
                          if (_showShortcuts && v.trim().isNotEmpty) {
                            _showShortcuts = false;
                          }
                        }),
                        style: TextStyle(color: tokens.text, fontSize: 15),
                        decoration: InputDecoration(
                          hintText:
                              'Search notebooks, pages, printouts, OCR...',
                          hintStyle: TextStyle(color: tokens.textSubtle),
                          border: InputBorder.none,
                          isDense: true,
                          contentPadding:
                              const EdgeInsets.symmetric(vertical: 8),
                        ),
                      ),
                    ),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 8,
                        vertical: 3,
                      ),
                      decoration: BoxDecoration(
                        color: tokens.surfaceSoft,
                        borderRadius: BorderRadius.circular(8),
                        border: Border.all(color: tokens.glassBorder),
                      ),
                      child: Text(
                        shortcuts.format('Mod+K'),
                        style: TextStyle(
                          color: tokens.textMuted,
                          fontSize: 10.5,
                          fontFamily: tokens.monoFontFamily,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                    ),
                    const SizedBox(width: 8),
                    SlopOrbButton(
                      tokens: tokens,
                      icon: Icons.close,
                      tooltip: 'Close',
                      size: 32,
                      onTap: () => Navigator.of(context).pop(),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Divider(color: tokens.glassBorder, height: 1),
                const SizedBox(height: 10),

                // 5 Quick Action Chips
                Wrap(
                  spacing: 6,
                  runSpacing: 6,
                  children: <Widget>[
                    _ActionChip(
                      tokens: tokens,
                      label: 'Quick Note',
                      icon: Icons.note_add_outlined,
                      primary: true,
                      onTap: () {
                        Navigator.of(context).pop();
                        widget.onQuickNote?.call();
                      },
                    ),
                    _ActionChip(
                      tokens: tokens,
                      label: 'Import OneNote / PDF',
                      icon: Icons.upload_file_outlined,
                      onTap: () {
                        Navigator.of(context).pop();
                        widget.onOpenImport?.call();
                      },
                    ),
                    _ActionChip(
                      tokens: tokens,
                      label: 'Library',
                      icon: Icons.folder_outlined,
                      onTap: () {
                        Navigator.of(context).pop();
                        widget.onOpenLibrary?.call();
                      },
                    ),
                    Semantics(
                      identifier: 'command-palette-shortcuts-toggle',
                      button: true,
                      child: _ActionChip(
                        tokens: tokens,
                        label: 'Shortcuts',
                        icon: Icons.keyboard_outlined,
                        selected: _showShortcuts,
                        onTap: () =>
                            setState(() => _showShortcuts = !_showShortcuts),
                      ),
                    ),
                    _ActionChip(
                      tokens: tokens,
                      label: 'Settings',
                      icon: Icons.settings_outlined,
                      muted: true,
                      onTap: () {
                        Navigator.of(context).pop();
                        widget.onOpenSettings?.call();
                      },
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Divider(color: tokens.glassBorder, height: 1),

                // Body: Shortcuts Grid or Search Results
                Expanded(
                  child: _showShortcuts
                      ? _buildShortcutsView(tokens, shortcuts)
                      : _buildResultsList(tokens, entries),
                ),

                Divider(color: tokens.glassBorder, height: 1),
                const SizedBox(height: 8),
                Row(
                  children: <Widget>[
                    Text(
                      '↑ ↓ navigate   ↵ select   esc close',
                      style: TextStyle(
                        color: tokens.textSubtle,
                        fontSize: 10.5,
                        fontFamily: tokens.monoFontFamily,
                      ),
                    ),
                    const Spacer(),
                    Text(
                      _showShortcuts
                          ? 'Keyboard shortcuts'
                          : '${entries.length} ${entries.length == 1 ? 'item' : 'items'}',
                      style: TextStyle(
                        color: tokens.textSubtle,
                        fontSize: 10.5,
                        fontFamily: tokens.monoFontFamily,
                      ),
                    ),
                  ],
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  Widget _buildResultsList(SlopTokens tokens, List<_PaletteEntry> entries) {
    if (entries.isEmpty) {
      return Center(
        child: Text(
          'No matching notebooks or pages found.',
          style: TextStyle(color: tokens.textMuted, fontSize: 13),
        ),
      );
    }

    return Material(
      type: MaterialType.transparency,
      child: ListView.builder(
        padding: const EdgeInsets.symmetric(vertical: 6),
        itemCount: entries.length,
        itemBuilder: (context, idx) {
          final item = entries[idx];
          final selected = idx == _selectedIndex;
          final color = hexToColor(item.colorHex);
          final sourceTag = item.source.name;

          return ListTile(
            dense: true,
            selected: selected,
            selectedTileColor: tokens.accentSoft,
            shape: RoundedRectangleBorder(
              borderRadius: BorderRadius.circular(14),
            ),
            leading: Container(
              width: 10,
              height: 10,
              decoration: BoxDecoration(
                color: color,
                shape: item.source == _PaletteMatchSource.notebook
                    ? BoxShape.rectangle
                    : BoxShape.circle,
                borderRadius: item.source == _PaletteMatchSource.notebook
                    ? BorderRadius.circular(3)
                    : null,
              ),
            ),
            title: Text(
              item.title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: TextStyle(
                color: tokens.text,
                fontSize: 14,
                fontWeight: FontWeight.w600,
              ),
            ),
            subtitle: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                Text(
                  item.subtitle,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                ),
                if (item.snippet != null && item.snippet!.isNotEmpty)
                  Text(
                    item.snippet!,
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(color: tokens.textMuted, fontSize: 11),
                  ),
              ],
            ),
            trailing: Row(
              mainAxisSize: MainAxisSize.min,
              children: <Widget>[
                if (item.printoutLabel != null)
                  Container(
                    margin: const EdgeInsets.only(right: 6),
                    padding: const EdgeInsets.symmetric(
                      horizontal: 7,
                      vertical: 2,
                    ),
                    decoration: BoxDecoration(
                      color: tokens.accentSoft,
                      borderRadius: BorderRadius.circular(999),
                    ),
                    child: Text(
                      item.printoutLabel!,
                      style: TextStyle(
                        color: tokens.accent,
                        fontSize: 9.5,
                        fontWeight: FontWeight.w700,
                      ),
                    ),
                  ),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 7,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSoft,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: tokens.glassBorder),
                  ),
                  child: Text(
                    sourceTag,
                    style: TextStyle(
                      color: tokens.textSubtle,
                      fontSize: 9.5,
                      fontFamily: tokens.monoFontFamily,
                    ),
                  ),
                ),
              ],
            ),
            onTap: () => _activateEntry(item),
          );
        },
      ),
    );
  }

  Widget _buildShortcutsView(SlopTokens tokens, OsShortcuts shortcuts) {
    final groups = <({String title, List<({String label, String keys})> rows})>[
      (
        title: 'NAVIGATE',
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
        title: 'EDIT',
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
        title: 'PEN AND TOOLS',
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
        title: 'IPAD AND PEN',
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
        if (!twoCol) {
          return ListView(
            padding: const EdgeInsets.symmetric(vertical: 10),
            children: <Widget>[
              for (final g in groups) ...<Widget>[
                _shortcutGroupCard(tokens, g.title, g.rows),
                const SizedBox(height: 14),
              ],
            ],
          );
        }
        return SingleChildScrollView(
          padding: const EdgeInsets.symmetric(vertical: 10),
          child: Column(
            children: <Widget>[
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: _shortcutGroupCard(
                      tokens,
                      groups[0].title,
                      groups[0].rows,
                    ),
                  ),
                  const SizedBox(width: 20),
                  Expanded(
                    child: _shortcutGroupCard(
                      tokens,
                      groups[1].title,
                      groups[1].rows,
                    ),
                  ),
                ],
              ),
              const SizedBox(height: 16),
              Row(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Expanded(
                    child: _shortcutGroupCard(
                      tokens,
                      groups[2].title,
                      groups[2].rows,
                    ),
                  ),
                  const SizedBox(width: 20),
                  Expanded(
                    child: _shortcutGroupCard(
                      tokens,
                      groups[3].title,
                      groups[3].rows,
                    ),
                  ),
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
    List<({String label, String keys})> rows,
  ) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Text(
          title,
          style: TextStyle(
            color: tokens.textSubtle,
            fontSize: 10,
            fontFamily: tokens.monoFontFamily,
            fontWeight: FontWeight.w700,
            letterSpacing: 1.2,
          ),
        ),
        const SizedBox(height: 8),
        for (final row in rows)
          Padding(
            padding: const EdgeInsets.only(bottom: 6),
            child: Row(
              children: <Widget>[
                Expanded(
                  child: Text(
                    row.label,
                    style: TextStyle(color: tokens.text, fontSize: 12),
                  ),
                ),
                const SizedBox(width: 8),
                Container(
                  padding: const EdgeInsets.symmetric(
                    horizontal: 8,
                    vertical: 2,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSoft,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: tokens.glassBorder),
                  ),
                  child: Text(
                    row.keys,
                    style: TextStyle(
                      color: tokens.text,
                      fontSize: 10.5,
                      fontFamily: tokens.monoFontFamily,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ],
            ),
          ),
      ],
    );
  }
}

class _ActionChip extends StatelessWidget {
  const _ActionChip({
    required this.tokens,
    required this.label,
    required this.icon,
    required this.onTap,
    this.primary = false,
    this.selected = false,
    this.muted = false,
  });

  final SlopTokens tokens;
  final String label;
  final IconData icon;
  final VoidCallback onTap;
  final bool primary;
  final bool selected;
  final bool muted;

  @override
  Widget build(BuildContext context) {
    final bg = primary
        ? tokens.activeBg
        : (selected ? tokens.accentSoft : tokens.surfaceSoft);
    final fg = primary
        ? tokens.activeInk
        : (selected ? tokens.accent : (muted ? tokens.textMuted : tokens.text));

    return Material(
      color: Colors.transparent,
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(999),
        child: Container(
          padding: const EdgeInsets.symmetric(horizontal: 11, vertical: 6),
          decoration: BoxDecoration(
            color: bg,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(
              color: selected ? tokens.accent : tokens.glassBorder,
            ),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(icon, size: 13.5, color: fg),
              const SizedBox(width: 5),
              Text(
                label,
                style: TextStyle(
                  color: fg,
                  fontSize: 11.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
