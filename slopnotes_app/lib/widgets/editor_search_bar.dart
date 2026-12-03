import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import '../utils/os_shortcuts.dart';
import 'continuous_canvas.dart';

enum EditorSearchScope { page, all }

@immutable
class EditorFindHit {
  const EditorFindHit({
    required this.id,
    required this.label,
    required this.worldY,
    required this.rects,
  });

  final String id;
  final String label;
  final double worldY;
  final List<SearchHighlightRect> rects;
}

/// Integrated editor search pill (or overlay sheet on narrow viewports):
/// finds text boxes, outline entries, and OCR/printout matches on the open
/// page with prev/next navigation, plus cross-note page matches.
class EditorSearchBar extends StatefulWidget {
  const EditorSearchBar({
    super.key,
    required this.tokens,
    required this.page,
    required this.textBoxes,
    required this.outline,
    required this.workspace,
    required this.onHitsChanged,
    required this.onJumpToWorldY,
    required this.onOpenPage,
    this.autofocus = false,
    this.onClose,
    this.compact = false,
  });

  final SlopTokens tokens;
  final NotePage page;
  final List<TextBoxItem> textBoxes;
  final List<OutlineEntry> outline;
  final WorkspaceStore workspace;
  final void Function(List<SearchHighlightRect> rects, int activeIndex)
      onHitsChanged;
  final ValueChanged<double> onJumpToWorldY;
  final ValueChanged<NotePage> onOpenPage;
  final bool autofocus;
  final VoidCallback? onClose;
  final bool compact;

  @override
  State<EditorSearchBar> createState() => _EditorSearchBarState();
}

class _EditorSearchBarState extends State<EditorSearchBar> {
  final TextEditingController _ctrl = TextEditingController();
  final FocusNode _focusNode = FocusNode();
  EditorSearchScope _scope = EditorSearchScope.page;
  List<EditorFindHit> _hits = <EditorFindHit>[];
  int _activeIndex = -1;
  bool _dropdownOpen = false;

  @override
  void initState() {
    super.initState();
    _focusNode.addListener(() {
      if (mounted) {
        setState(() => _dropdownOpen = _focusNode.hasFocus);
      }
    });
  }

  @override
  void didUpdateWidget(covariant EditorSearchBar oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (oldWidget.page.id != widget.page.id) {
      // Mid-build: reset locally only (the editor clears its own highlight
      // state on page switch), never call back into the parent here.
      _ctrl.clear();
      _hits = <EditorFindHit>[];
      _activeIndex = -1;
      _dropdownOpen = false;
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    _focusNode.dispose();
    super.dispose();
  }

  void _clear() {
    _ctrl.clear();
    setState(() {
      _hits = <EditorFindHit>[];
      _activeIndex = -1;
      _dropdownOpen = false;
    });
    widget.onHitsChanged(const <SearchHighlightRect>[], -1);
  }

  void _runSearch(String raw) {
    final q = raw.trim().toLowerCase();
    if (q.isEmpty) {
      setState(() {
        _hits = <EditorFindHit>[];
        _activeIndex = -1;
      });
      widget.onHitsChanged(const <SearchHighlightRect>[], -1);
      return;
    }

    final found = <EditorFindHit>[];
    for (final tb in widget.textBoxes) {
      if (tb.text.toLowerCase().contains(q)) {
        found.add(
          EditorFindHit(
            id: 'tb_${tb.id}',
            label: tb.text.trim(),
            worldY: tb.y,
            rects: <SearchHighlightRect>[
              SearchHighlightRect(
                x: tb.x,
                y: tb.y,
                width: tb.width,
                height: tb.height,
              ),
            ],
          ),
        );
      }
    }
    for (final entry in widget.outline) {
      if (entry.title.toLowerCase().contains(q)) {
        final wy = entry.worldY ?? ((entry.pageNumber - 1) * 900.0 + 32.0);
        found.add(
          EditorFindHit(
            id: 'ol_${entry.id}',
            label: 'p.${entry.pageNumber} · ${entry.title}',
            worldY: wy,
            rects: const <SearchHighlightRect>[],
          ),
        );
      }
    }

    final nextIndex = found.isEmpty ? -1 : 0;
    setState(() {
      _hits = found;
      _activeIndex = nextIndex;
      _dropdownOpen = true;
    });
    _emitHits();
    if (nextIndex >= 0) {
      widget.onJumpToWorldY(found[nextIndex].worldY);
    }
  }

  void _emitHits() {
    final allRects = <SearchHighlightRect>[];
    var activeRectIndex = -1;
    for (var i = 0; i < _hits.length; i++) {
      for (final r in _hits[i].rects) {
        if (i == _activeIndex && activeRectIndex < 0) {
          activeRectIndex = allRects.length;
        }
        allRects.add(r);
      }
    }
    widget.onHitsChanged(allRects, activeRectIndex);
  }

  void _stepHit(int delta) {
    if (_hits.isEmpty) return;
    final next = (_activeIndex + delta) % _hits.length;
    final wrapped = next < 0 ? _hits.length - 1 : next;
    setState(() => _activeIndex = wrapped);
    _emitHits();
    widget.onJumpToWorldY(_hits[wrapped].worldY);
  }

  List<NotePage> _otherPageMatches() {
    final q = _ctrl.text.trim().toLowerCase();
    if (q.isEmpty) return const <NotePage>[];
    return widget.workspace.activePages
        .where((p) =>
            p.id != widget.page.id &&
            (p.title.toLowerCase().contains(q) ||
                p.ocrText.toLowerCase().contains(q) ||
                p.snippet.toLowerCase().contains(q)))
        .take(6)
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final otherPages =
        _scope == EditorSearchScope.all ? _otherPageMatches() : const <NotePage>[];

    // Website inline field: 44px pill, 240/420px idle (lg/xl), 360/460px
    // with a query, 520/600px focused; overlay/compact variants fill width.
    final width = MediaQuery.sizeOf(context).width;
    final xl = width >= 1280;
    final inline = widget.onClose == null && !widget.compact;
    final hasQuery = _ctrl.text.trim().isNotEmpty;
    final pillMax = !inline
        ? double.infinity
        : _focusNode.hasFocus
            ? (xl ? 600.0 : 520.0)
            : hasQuery
                ? (xl ? 460.0 : 360.0)
                : (xl ? 420.0 : 240.0);
    final counter = !hasQuery
        ? null
        : (_hits.isEmpty
            ? '0 of 0'
            : '${_activeIndex >= 0 ? _activeIndex + 1 : '–'} of ${_hits.length}');

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Center(
          child: AnimatedContainer(
          duration: const Duration(milliseconds: 200),
          curve: Curves.easeOut,
          constraints: BoxConstraints(maxWidth: pillMax, minHeight: 44),
          child: SlopGlassPill(
          tokens: tokens,
          padding: const EdgeInsets.fromLTRB(14, 6, 6, 6),
          child: Row(
            children: <Widget>[
              Icon(Icons.search, size: 16, color: tokens.textSubtle),
              const SizedBox(width: 6),
              Expanded(
                child: TextField(
                  controller: _ctrl,
                  focusNode: _focusNode,
                  autofocus: widget.autofocus,
                  onChanged: _runSearch,
                  onSubmitted: (_) => _stepHit(1),
                  style: TextStyle(color: tokens.text, fontSize: 14),
                  decoration: InputDecoration(
                    isDense: true,
                    border: InputBorder.none,
                    hintText: _scope == EditorSearchScope.all
                        ? 'Search all notes'
                        : 'Search this document',
                    hintStyle: TextStyle(color: tokens.textSubtle, fontSize: 14),
                  ),
                ),
              ),
              if (inline && xl && !hasQuery)
                Container(
                  margin: const EdgeInsets.only(right: 6),
                  padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 2),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSoft,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: tokens.glassBorder),
                  ),
                  child: Text(
                    OsShortcuts.detect().format('Mod+F'),
                    style: TextStyle(
                      color: tokens.textMuted,
                      fontSize: 10,
                      fontFamily: tokens.monoFontFamily,
                    ),
                  ),
                ),
              if (counter != null)
                Text(
                  counter,
                  style: TextStyle(
                    color: tokens.textSubtle,
                    fontSize: 10.5,
                    fontFamily: tokens.monoFontFamily,
                  ),
                ),
              if (_hits.isNotEmpty) ...<Widget>[
                const SizedBox(width: 4),
                InkWell(
                  onTap: () => _stepHit(-1),
                  borderRadius: BorderRadius.circular(999),
                  child: Padding(
                    padding: const EdgeInsets.all(3),
                    child: Icon(
                      Icons.keyboard_arrow_up,
                      size: 16,
                      color: tokens.textMuted,
                    ),
                  ),
                ),
                InkWell(
                  onTap: () => _stepHit(1),
                  borderRadius: BorderRadius.circular(999),
                  child: Padding(
                    padding: const EdgeInsets.all(3),
                    child: Icon(
                      Icons.keyboard_arrow_down,
                      size: 16,
                      color: tokens.textMuted,
                    ),
                  ),
                ),
              ],
              if (_ctrl.text.isNotEmpty || widget.onClose != null)
                InkWell(
                  onTap: () {
                    _clear();
                    widget.onClose?.call();
                  },
                  borderRadius: BorderRadius.circular(999),
                  child: Padding(
                    padding: const EdgeInsets.all(3),
                    child: Icon(Icons.close, size: 15, color: tokens.textMuted),
                  ),
                ),
            ],
          ),
        ),
          ),
        ),
        if (_dropdownOpen && _ctrl.text.trim().isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 6),
            child: SlopGlassCard(
              tokens: tokens,
              strong: true,
              borderRadius: 18,
              padding: const EdgeInsets.all(10),
              child: ConstrainedBox(
                constraints: const BoxConstraints(maxHeight: 240),
                child: SingleChildScrollView(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Wrap(
                        spacing: 6,
                        runSpacing: 6,
                        children: <Widget>[
                          _scopeChip(
                            tokens,
                            label: 'This page (${_hits.length})',
                            selected: _scope == EditorSearchScope.page,
                            onTap: () =>
                                setState(() => _scope = EditorSearchScope.page),
                          ),
                          _scopeChip(
                            tokens,
                            label: 'All notes',
                            selected: _scope == EditorSearchScope.all,
                            onTap: () =>
                                setState(() => _scope = EditorSearchScope.all),
                          ),
                        ],
                      ),
                      const SizedBox(height: 8),
                      if (_scope == EditorSearchScope.page && _hits.isEmpty)
                        Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            'No matches on this page',
                            style: TextStyle(
                              color: tokens.textSubtle,
                              fontSize: 12,
                            ),
                          ),
                        ),
                      if (_scope == EditorSearchScope.page)
                        for (var i = 0; i < _hits.length; i++)
                          InkWell(
                            borderRadius: BorderRadius.circular(10),
                            onTap: () {
                              setState(() => _activeIndex = i);
                              _emitHits();
                              widget.onJumpToWorldY(_hits[i].worldY);
                            },
                            child: Container(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 8,
                                vertical: 6,
                              ),
                              decoration: BoxDecoration(
                                color: i == _activeIndex
                                    ? tokens.accentSoft
                                    : Colors.transparent,
                                borderRadius: BorderRadius.circular(10),
                              ),
                              child: Text(
                                _hits[i].label,
                                maxLines: 1,
                                overflow: TextOverflow.ellipsis,
                                style: TextStyle(
                                  color: tokens.text,
                                  fontSize: 12,
                                ),
                              ),
                            ),
                          ),
                      if (_scope == EditorSearchScope.all)
                        if (otherPages.isEmpty)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 8),
                            child: Text(
                              'No matching pages in other notebooks',
                              style: TextStyle(
                                color: tokens.textSubtle,
                                fontSize: 12,
                              ),
                            ),
                          )
                        else
                          for (final pg in otherPages)
                            InkWell(
                              borderRadius: BorderRadius.circular(10),
                              onTap: () {
                                setState(() => _dropdownOpen = false);
                                widget.onOpenPage(pg);
                              },
                              child: Padding(
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                  vertical: 6,
                                ),
                                child: Column(
                                  crossAxisAlignment: CrossAxisAlignment.start,
                                  children: <Widget>[
                                    Text(
                                      pg.title,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: tokens.text,
                                        fontSize: 12,
                                        fontWeight: FontWeight.w600,
                                      ),
                                    ),
                                    Text(
                                      pg.snippet,
                                      maxLines: 1,
                                      overflow: TextOverflow.ellipsis,
                                      style: TextStyle(
                                        color: tokens.textSubtle,
                                        fontSize: 11,
                                      ),
                                    ),
                                  ],
                                ),
                              ),
                            ),
                    ],
                  ),
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _scopeChip(
    SlopTokens tokens, {
    required String label,
    required bool selected,
    required VoidCallback onTap,
  }) {
    return InkWell(
      borderRadius: BorderRadius.circular(999),
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 10, vertical: 4),
        decoration: BoxDecoration(
          color: selected ? tokens.accentSoft : tokens.surfaceSoft,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(
            color: selected ? tokens.accent : tokens.glassBorder,
          ),
        ),
        child: Text(
          label,
          style: TextStyle(
            color: selected ? tokens.accent : tokens.textMuted,
            fontSize: 11,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }
}
