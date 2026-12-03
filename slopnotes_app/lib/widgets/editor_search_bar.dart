import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import '../utils/os_shortcuts.dart';
import 'continuous_canvas.dart';
import 'glass/glass.dart';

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

/// Website `EditorSearchCommand`: an editor action offered in the search
/// dropdown when every word of the query appears in its label or keywords.
@immutable
class EditorSearchCommand {
  const EditorSearchCommand({
    required this.id,
    required this.label,
    required this.run,
    this.keywords = const <String>[],
    this.hint,
    this.icon,
  });

  final String id;
  final String label;
  final List<String> keywords;
  final String? hint;
  final IconData? icon;
  final VoidCallback run;

  bool matches(String foldedQuery) {
    final hay = <String>[label, hint ?? '', ...keywords].join(' ').toLowerCase();
    return foldedQuery
        .split(RegExp(r'\s+'))
        .where((w) => w.isNotEmpty)
        .every(hay.contains);
  }
}

/// Integrated editor search capsule (or overlay sheet on narrow viewports):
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
    this.height = 44,
    this.commands = const <EditorSearchCommand>[],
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

  /// Capsule height (matches the editor top bar: 52 on touch, 46 desktop).
  final double height;

  /// Editor actions listed under "Commands" when they match the query.
  final List<EditorSearchCommand> commands;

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

  /// Website `rankCommands`: matches first by label prefix, at most six.
  List<EditorSearchCommand> _matchingCommands() {
    final q = _ctrl.text.trim().toLowerCase();
    if (q.isEmpty) return const <EditorSearchCommand>[];
    final matched = widget.commands.where((c) => c.matches(q)).toList();
    int starts(EditorSearchCommand c) =>
        c.label.toLowerCase().startsWith(q) ? 0 : 1;
    matched.sort((a, b) => starts(a) - starts(b));
    return matched.take(6).toList();
  }

  List<NotePage> _otherPageMatches() {
    final q = _ctrl.text.trim().toLowerCase();
    if (q.isEmpty) return const <NotePage>[];
    return widget.workspace.activePages
        .where(
          (p) =>
              p.id != widget.page.id &&
              (p.title.toLowerCase().contains(q) ||
                  p.ocrText.toLowerCase().contains(q) ||
                  p.snippet.toLowerCase().contains(q)),
        )
        .take(6)
        .toList();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    final otherPages = _scope == EditorSearchScope.all
        ? _otherPageMatches()
        : const <NotePage>[];

    // Website inline field: 240/420px idle (lg/xl), 360/460px with a query,
    // 520/600px focused; overlay/compact variants fill the width.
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
    final focused = _focusNode.hasFocus;

    final capsule = GlassSurface(
      tokens: tokens,
      radius: 999,
      height: widget.height,
      borderColor: focused ? tokens.accent.withValues(alpha: 0.55) : null,
      padding: const EdgeInsets.only(left: 16, right: 4),
      // The inline capsule animates its width, so the trailing orbs drop
      // their enlarged touch target (and then the step orbs) while the
      // capsule is narrow instead of overflowing.
      child: LayoutBuilder(
        builder: (context, box) {
          final tight = box.maxWidth < 320;
          final cramped = box.maxWidth < 200;
          final double? orbTarget = tight ? 0 : null;
          return Row(
            children: <Widget>[
              Icon(
                Icons.search_rounded,
                size: 18,
                color: focused ? tokens.accent : tokens.textMuted,
              ),
              const SizedBox(width: 8),
              Expanded(
                child: TextField(
                  controller: _ctrl,
                  focusNode: _focusNode,
                  autofocus: widget.autofocus,
                  onChanged: _runSearch,
                  onSubmitted: (_) => _stepHit(1),
                  cursorColor: tokens.accent,
                  textInputAction: TextInputAction.search,
                  style: GlassSearchCapsule.textStyle(tokens),
                  decoration: GlassSearchCapsule.decoration(
                    tokens,
                    hintText: _scope == EditorSearchScope.all
                        ? 'Search all notes'
                        : 'Search this document',
                  ),
                ),
              ),
              if (inline && xl && !hasQuery && !tight)
                Container(
                  margin: const EdgeInsets.only(right: 8),
                  padding: const EdgeInsets.symmetric(
                    horizontal: 9,
                    vertical: 3,
                  ),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSoft,
                    borderRadius: BorderRadius.circular(999),
                    border: Border.all(color: tokens.glassBorder),
                  ),
                  child: Text(
                    OsShortcuts.detect().format('Mod+F'),
                    style: TextStyle(
                      color: tokens.textSubtle,
                      fontSize: 11,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              if (counter != null)
                Padding(
                  padding: const EdgeInsets.only(right: 2),
                  child: Text(
                    counter,
                    style: TextStyle(
                      color: tokens.textSubtle,
                      fontSize: 11.5,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              if (_hits.isNotEmpty && !cramped) ...<Widget>[
                GlassOrb(
                  tokens: tokens,
                  icon: Icons.keyboard_arrow_up_rounded,
                  tooltip: 'Previous match',
                  size: 32,
                  minTapTarget: orbTarget,
                  variant: GlassOrbVariant.plain,
                  iconColor: tokens.textMuted,
                  onPressed: () => _stepHit(-1),
                ),
                GlassOrb(
                  tokens: tokens,
                  icon: Icons.keyboard_arrow_down_rounded,
                  tooltip: 'Next match',
                  size: 32,
                  minTapTarget: orbTarget,
                  variant: GlassOrbVariant.plain,
                  iconColor: tokens.textMuted,
                  onPressed: () => _stepHit(1),
                ),
              ],
              if (_ctrl.text.isNotEmpty || widget.onClose != null)
                GlassOrb(
                  tokens: tokens,
                  icon: Icons.close_rounded,
                  tooltip: widget.onClose != null
                      ? 'Close search'
                      : 'Clear search',
                  size: 32,
                  minTapTarget: orbTarget,
                  variant: GlassOrbVariant.plain,
                  iconColor: tokens.textMuted,
                  onPressed: () {
                    _clear();
                    widget.onClose?.call();
                  },
                )
              else
                const SizedBox(width: 10),
            ],
          );
        },
      ),
    );

    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Center(
          child: AnimatedContainer(
            duration: GlassMetrics.motion(
              context,
              const Duration(milliseconds: 200),
            ),
            curve: Curves.easeOut,
            constraints: BoxConstraints(maxWidth: pillMax),
            child: capsule,
          ),
        ),
        if (_dropdownOpen && _ctrl.text.trim().isNotEmpty)
          Padding(
            padding: const EdgeInsets.only(top: 8),
            child: Center(
              child: ConstrainedBox(
                constraints: BoxConstraints(
                  maxWidth: pillMax.isFinite ? pillMax : double.infinity,
                ),
                child: GlassPopover(
                  tokens: tokens,
                  width: null,
                  maxHeight: 300,
                  padding: const EdgeInsets.all(10),
                  scrollable: true,
                  child: _buildResults(tokens, otherPages),
                ),
              ),
            ),
          ),
      ],
    );
  }

  Widget _buildResults(SlopTokens tokens, List<NotePage> otherPages) {
    Widget empty(String text) => Padding(
      padding: const EdgeInsets.symmetric(horizontal: 8, vertical: 10),
      child: Text(
        text,
        style: TextStyle(color: tokens.textSubtle, fontSize: 12.5),
      ),
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      mainAxisSize: MainAxisSize.min,
      children: <Widget>[
        Align(
          alignment: Alignment.centerLeft,
          child: BeadSelector<EditorSearchScope>(
            tokens: tokens,
            trackStyle: BeadTrackStyle.inset,
            thickness: 36,
            fontSize: 12,
            selected: _scope,
            onSelected: (v) => setState(() => _scope = v),
            options: <BeadOption<EditorSearchScope>>[
              BeadOption<EditorSearchScope>(
                value: EditorSearchScope.page,
                label: 'This page (${_hits.length})',
              ),
              const BeadOption<EditorSearchScope>(
                value: EditorSearchScope.all,
                label: 'All notes',
              ),
            ],
          ),
        ),
        const SizedBox(height: 8),
        if (_scope == EditorSearchScope.page && _hits.isEmpty)
          empty('No matches on this page'),
        if (_scope == EditorSearchScope.page)
          for (var i = 0; i < _hits.length; i++)
            _resultRow(
              tokens,
              active: i == _activeIndex,
              onTap: () {
                setState(() => _activeIndex = i);
                _emitHits();
                widget.onJumpToWorldY(_hits[i].worldY);
              },
              child: Text(
                _hits[i].label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: i == _activeIndex ? tokens.markerInk : tokens.text,
                  fontSize: 13,
                  fontWeight: i == _activeIndex
                      ? FontWeight.w600
                      : FontWeight.w500,
                ),
              ),
            ),
        if (_scope == EditorSearchScope.all)
          if (otherPages.isEmpty)
            empty('No matching pages in other notebooks')
          else
            for (final pg in otherPages)
              _resultRow(
                tokens,
                active: false,
                onTap: () {
                  setState(() => _dropdownOpen = false);
                  widget.onOpenPage(pg);
                },
                child: Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    Text(
                      pg.title,
                      maxLines: 1,
                      overflow: TextOverflow.ellipsis,
                      style: TextStyle(
                        color: tokens.text,
                        fontSize: 15,
                        fontWeight: FontWeight.w500,
                        fontFamily: tokens.serifFamily,
                      ),
                    ),
                    if (pg.snippet.isNotEmpty)
                      Text(
                        pg.snippet,
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: TextStyle(
                          color: tokens.textSubtle,
                          fontSize: 11.5,
                        ),
                      ),
                  ],
                ),
              ),
        ..._buildCommandRows(tokens),
      ],
    );
  }

  List<Widget> _buildCommandRows(SlopTokens tokens) {
    final cmds = _matchingCommands();
    if (cmds.isEmpty) return const <Widget>[];
    return <Widget>[
      Padding(
        padding: const EdgeInsets.fromLTRB(12, 10, 12, 4),
        child: Text(
          'Commands',
          style: TextStyle(
            color: tokens.textSubtle,
            fontSize: 12,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
      for (final c in cmds)
        _resultRow(
          tokens,
          key: ValueKey<String>('editor-search-command-${c.id}'),
          active: false,
          onTap: () {
            _clear();
            _focusNode.unfocus();
            widget.onClose?.call();
            c.run();
          },
          child: Row(
            children: <Widget>[
              Container(
                width: 26,
                height: 26,
                decoration: BoxDecoration(
                  color: tokens.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: Icon(
                  c.icon ?? Icons.bolt_rounded,
                  size: 14,
                  color: tokens.accent,
                ),
              ),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  c.label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: 13,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
              if (c.hint != null)
                Text(
                  c.hint!,
                  style: TextStyle(color: tokens.textSubtle, fontSize: 11.5),
                ),
            ],
          ),
        ),
    ];
  }

  /// Result row: a capsule that fills softly on hover; the active hit is
  /// marked with the marker yellow (the spec's search-hit cue).
  Widget _resultRow(
    SlopTokens tokens, {
    Key? key,
    required bool active,
    required VoidCallback onTap,
    required Widget child,
  }) {
    return GlassPressable(
      key: key,
      onPressed: onTap,
      selected: active,
      pressScale: 0.98,
      builder: (context, state) => AnimatedContainer(
        duration: GlassMetrics.motion(context, GlassMetrics.press),
        margin: const EdgeInsets.only(bottom: 2),
        constraints: const BoxConstraints(minHeight: 38),
        padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 6),
        alignment: Alignment.centerLeft,
        decoration: BoxDecoration(
          color: active
              ? tokens.marker.withValues(alpha: 0.55)
              : (state.hovered || state.pressed
                    ? tokens.surfaceSoftHover
                    : Colors.transparent),
          borderRadius: BorderRadius.circular(999),
          border: state.focused
              ? Border.all(color: tokens.accent, width: 2)
              : null,
        ),
        child: child,
      ),
    );
  }
}
