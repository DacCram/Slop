import 'package:material_ui/material_ui.dart';

import '../docs/outline_extractor.dart';
import '../models/workspace.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

/// Right-side auto-hiding & pinnable Contents & Overview drawer.
/// Always displays chapters-only (`OutlineExtractor.getVisibleChapters`) and
/// ensures header count matches visible entries 1:1.
///
/// "Ink on glass": a strong glass sheet with a Contents / Overview bead
/// selector. Chapters are capsule rows with a page chip ("p.N"; marker
/// yellow on the current page) and a ⋯ orb for Set Start Here / Rename /
/// Delete. Overview is a grid of round page chips. "Add Chapter" is a
/// capsule at the bottom.
///
/// Set [embedded] to draw only the content (no sheet, pin or close), e.g.
/// inside the Pages drawer's Contents tab.
class ContentsDrawer extends StatefulWidget {
  const ContentsDrawer({
    super.key,
    required this.tokens,
    required this.outline,
    required this.currentPage,
    required this.pinned,
    required this.onTogglePin,
    required this.onClose,
    required this.onSelectEntry,
    required this.onAddChapter,
    required this.onRenameEntry,
    required this.onDeleteEntry,
    required this.onSetStartHere,
    this.pageCount = 1,
    this.onJumpToPage,
    this.embedded = false,
  });

  final SlopTokens tokens;
  final List<OutlineEntry> outline;
  final int currentPage;
  final bool pinned;
  final VoidCallback onTogglePin;
  final VoidCallback onClose;
  final ValueChanged<OutlineEntry> onSelectEntry;
  final VoidCallback onAddChapter;
  final void Function(OutlineEntry entry, String nextTitle) onRenameEntry;
  final ValueChanged<String> onDeleteEntry;
  final ValueChanged<OutlineEntry> onSetStartHere;
  final int pageCount;
  final ValueChanged<int>? onJumpToPage;

  /// Content only: no glass sheet, pin or close orbs (the host provides them).
  final bool embedded;

  @override
  State<ContentsDrawer> createState() => _ContentsDrawerState();
}

/// Website `OUTLINE_FILTER_THRESHOLD`: above this many visible chapters the
/// drawer offers a filter field.
const int kOutlineFilterThreshold = 25;

class _ContentsDrawerState extends State<ContentsDrawer> {
  int _tab = 0;
  final TextEditingController _filterCtrl = TextEditingController();
  String _filter = '';

  @override
  void dispose() {
    _filterCtrl.dispose();
    super.dispose();
  }

  /// Keeps matching chapters plus the parents they sit under, in order.
  List<OutlineEntry> _filtered(List<OutlineEntry> visible) {
    final q = _filter.trim().toLowerCase();
    if (q.isEmpty) return visible;
    final keep = List<bool>.filled(visible.length, false);
    for (var i = 0; i < visible.length; i++) {
      if (!visible[i].title.toLowerCase().contains(q)) continue;
      keep[i] = true;
      var level = visible[i].level;
      for (var j = i - 1; j >= 0 && level > 1; j--) {
        if (visible[j].level < level) {
          keep[j] = true;
          level = visible[j].level;
        }
      }
    }
    return <OutlineEntry>[
      for (var i = 0; i < visible.length; i++)
        if (keep[i]) visible[i],
    ];
  }

  SlopTokens get _t => widget.tokens;

  @override
  Widget build(BuildContext context) {
    final tokens = _t;
    final visible = OutlineExtractor.getVisibleChapters(widget.outline);
    final tab = widget.pageCount > 1 ? _tab : 0;
    final showFilter = tab == 0 && visible.length > kOutlineFilterThreshold;
    final shown = showFilter ? _filtered(visible) : visible;

    final body = Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Container(
              width: 30,
              height: 30,
              decoration: BoxDecoration(
                color: tokens.accentSoft,
                shape: BoxShape.circle,
              ),
              child: Icon(
                Icons.menu_book_outlined,
                size: 15,
                color: tokens.accent,
              ),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                tab == 0
                    ? 'Contents (${visible.length})'
                    : 'Overview (${widget.pageCount})',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(
                  color: tokens.text,
                  fontFamily: tokens.serifFamily,
                  fontSize: 17,
                  fontWeight: FontWeight.w600,
                ),
              ),
            ),
            if (!widget.embedded) ...<Widget>[
              GlassOrb(
                tokens: tokens,
                size: GlassMetrics.orbSmall,
                variant: GlassOrbVariant.plain,
                tooltip: widget.pinned ? 'Unpin Contents' : 'Pin Contents',
                icon: widget.pinned
                    ? Icons.push_pin_rounded
                    : Icons.push_pin_outlined,
                active: widget.pinned,
                onPressed: widget.onTogglePin,
              ),
              GlassOrb(
                tokens: tokens,
                size: GlassMetrics.orbSmall,
                variant: GlassOrbVariant.plain,
                tooltip: 'Close Contents',
                icon: Icons.close_rounded,
                onPressed: widget.onClose,
              ),
            ],
          ],
        ),
        if (widget.pageCount > 1) ...<Widget>[
          const SizedBox(height: 10),
          BeadSelector<int>(
            tokens: tokens,
            trackStyle: BeadTrackStyle.inset,
            expand: true,
            thickness: 36,
            fontSize: 12.5,
            options: const <BeadOption<int>>[
              BeadOption<int>(
                value: 0,
                label: 'Contents',
                key: ValueKey<String>('contents-drawer-tab-contents'),
              ),
              BeadOption<int>(
                value: 1,
                label: 'Overview',
                key: ValueKey<String>('contents-drawer-tab-overview'),
              ),
            ],
            selected: tab,
            onSelected: (v) => setState(() => _tab = v),
          ),
        ],
        if (showFilter) ...<Widget>[
          const SizedBox(height: 10),
          GlassSearchCapsule(
            key: const ValueKey<String>('outline-filter'),
            tokens: tokens,
            controller: _filterCtrl,
            hintText: 'Filter contents',
            height: 38,
            blur: false,
            onChanged: (v) => setState(() => _filter = v),
            onClear: () {
              _filterCtrl.clear();
              setState(() => _filter = '');
            },
          ),
        ],
        const SizedBox(height: 10),
        Expanded(
          child: tab == 1
              ? _buildOverview()
              : (visible.isEmpty
                  ? _buildEmpty()
                  : (shown.isEmpty
                      ? Center(
                          key: const ValueKey<String>('outline-filter-empty'),
                          child: Text(
                            'No chapters match',
                            style: TextStyle(
                              color: tokens.textSubtle,
                              fontSize: 12.5,
                            ),
                          ),
                        )
                      : _buildChapterList(shown))),
        ),
        const SizedBox(height: 10),
        GlassCapsule(
          tokens: tokens,
          label: 'Add Chapter (p.${widget.currentPage})',
          icon: Icons.bookmark_add_outlined,
          iconColor: tokens.accent,
          expand: true,
          height: 42,
          fontSize: 13,
          onPressed: widget.onAddChapter,
        ),
      ],
    );

    if (widget.embedded) return body;
    return GlassSheet(
      tokens: tokens,
      width: 300,
      padding: const EdgeInsets.all(14),
      child: body,
    );
  }

  Widget _buildEmpty() {
    final tokens = _t;
    return Center(
      child: Padding(
        padding: const EdgeInsets.symmetric(horizontal: 12),
        child: Column(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Container(
              width: 44,
              height: 44,
              decoration: BoxDecoration(
                color: tokens.surfaceSoft,
                shape: BoxShape.circle,
                border: Border.all(color: tokens.glassBorder),
              ),
              child: Icon(
                Icons.bookmarks_outlined,
                size: 20,
                color: tokens.textSubtle,
              ),
            ),
            const SizedBox(height: 12),
            Text(
              'No chapters detected yet.\nAdd a chapter bookmark below.',
              textAlign: TextAlign.center,
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 12.5,
                height: 1.45,
              ),
            ),
          ],
        ),
      ),
    );
  }

  Widget _buildOverview() {
    final tokens = _t;
    return GridView.builder(
      padding: const EdgeInsets.all(2),
      gridDelegate: const SliverGridDelegateWithFixedCrossAxisCount(
        crossAxisCount: 4,
        mainAxisSpacing: 10,
        crossAxisSpacing: 10,
      ),
      itemCount: widget.pageCount,
      itemBuilder: (context, idx) {
        final pgNum = idx + 1;
        final active = pgNum == widget.currentPage;
        return GlassPressable(
          key: ValueKey<String>('contents-overview-page-$pgNum'),
          selected: active,
          semanticLabel: 'Go to page $pgNum',
          onPressed: () {
            widget.onJumpToPage?.call(pgNum);
            if (!widget.pinned) widget.onClose();
          },
          builder: (context, state) => Container(
            alignment: Alignment.center,
            decoration: BoxDecoration(
              shape: BoxShape.circle,
              color: active
                  ? tokens.marker
                  : (state.hovered ? tokens.surfaceSoftHover : tokens.paper),
              border: Border.all(
                color: active
                    ? tokens.accent
                    : (state.focused ? tokens.accent : tokens.glassBorderStrong),
                width: active || state.focused ? 2 : 1,
              ),
              boxShadow: <BoxShadow>[
                BoxShadow(
                  color: tokens.glassShadowColor,
                  blurRadius: 8,
                  spreadRadius: -3,
                  offset: const Offset(0, 3),
                ),
              ],
            ),
            child: Text(
              'p.$pgNum',
              maxLines: 1,
              style: TextStyle(
                color: active ? tokens.markerInk : tokens.text,
                fontSize: pgNum >= 100 ? 10.5 : 12,
                fontWeight: active ? FontWeight.w700 : FontWeight.w500,
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildChapterList(List<OutlineEntry> visible) {
    final tokens = _t;
    final rowHeight = GlassMetrics.isTouchPlatform(context) ? 48.0 : 42.0;
    return ListView.builder(
      itemCount: visible.length,
      itemBuilder: (context, idx) {
        final entry = visible[idx];
        final isCurrent = entry.pageNumber == widget.currentPage;
        final indent = (entry.level - 1).clamp(0, 3) * 12.0;
        return Padding(
          padding: const EdgeInsets.only(bottom: 3),
          child: Material(
            type: MaterialType.transparency,
            child: InkWell(
              customBorder: const StadiumBorder(),
              hoverColor: tokens.surfaceSoftHover,
              onTap: () => widget.onSelectEntry(entry),
              child: Ink(
                decoration: ShapeDecoration(
                  shape: const StadiumBorder(),
                  color: isCurrent ? tokens.accentSoft : Colors.transparent,
                ),
                child: ConstrainedBox(
                  constraints: BoxConstraints(minHeight: rowHeight),
                  child: Padding(
                    padding: EdgeInsets.only(left: 12 + indent, right: 2),
                    child: Row(
                      children: <Widget>[
                        Expanded(
                          child: Padding(
                            padding: const EdgeInsets.symmetric(vertical: 6),
                            child: Text(
                              entry.title,
                              maxLines: 2,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: isCurrent
                                    ? tokens.accent
                                    : tokens.text,
                                fontSize: 13,
                                height: 1.25,
                                fontWeight: isCurrent
                                    ? FontWeight.w700
                                    : FontWeight.w500,
                              ),
                            ),
                          ),
                        ),
                        const SizedBox(width: 6),
                        _PageChip(
                          tokens: tokens,
                          pageNumber: entry.pageNumber,
                          current: isCurrent,
                        ),
                        Builder(
                          builder: (orbContext) => GlassOrb(
                            tokens: tokens,
                            size: 30,
                            variant: GlassOrbVariant.plain,
                            icon: Icons.more_horiz,
                            iconSize: 16,
                            iconColor: tokens.textMuted,
                            tooltip: 'Chapter options',
                            onPressed: () => _openEntryMenu(
                              entry,
                              GlassPopover.rectOf(orbContext),
                            ),
                          ),
                        ),
                      ],
                    ),
                  ),
                ),
              ),
            ),
          ),
        );
      },
    );
  }

  Future<void> _openEntryMenu(OutlineEntry entry, Rect anchor) async {
    final tokens = _t;
    final action = await GlassPopover.show<String>(
      context: context,
      tokens: tokens,
      anchorRect: anchor,
      width: 236,
      padding: const EdgeInsets.all(6),
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _ContentsMenuRow(
            tokens: tokens,
            icon: Icons.flag_outlined,
            label: 'Set Start Here (p.${widget.currentPage})',
            onTap: () => Navigator.pop(ctx, 'start'),
          ),
          _ContentsMenuRow(
            tokens: tokens,
            icon: Icons.edit_outlined,
            label: 'Rename',
            onTap: () => Navigator.pop(ctx, 'rename'),
          ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 10),
            child: Divider(height: 1, thickness: 1, color: tokens.glassBorder),
          ),
          _ContentsMenuRow(
            tokens: tokens,
            icon: Icons.delete_outline_rounded,
            label: 'Delete',
            destructive: true,
            onTap: () => Navigator.pop(ctx, 'delete'),
          ),
        ],
      ),
    );
    if (!mounted || action == null) return;
    if (action == 'start') {
      widget.onSetStartHere(entry);
    } else if (action == 'delete') {
      widget.onDeleteEntry(entry.id);
    } else if (action == 'rename') {
      await _promptRename(context, entry);
    }
  }

  Future<void> _promptRename(BuildContext context, OutlineEntry entry) async {
    final tokens = widget.tokens;
    final ctrl = TextEditingController(text: entry.title);
    final next = await showDialog<String>(
      context: context,
      builder: (ctx) => SlopGlassModal(
        tokens: tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Rename chapter',
              style: TextStyle(
                color: tokens.text,
                fontFamily: tokens.serifFamily,
                fontSize: 20,
                fontWeight: FontWeight.w600,
              ),
            ),
            const SizedBox(height: 16),
            SlopGlassTextField(
              tokens: tokens,
              controller: ctrl,
              autofocus: true,
              onSubmitted: (v) => Navigator.pop(ctx, v),
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx),
                ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Save',
                  primary: true,
                  onPressed: () => Navigator.pop(ctx, ctrl.text),
                ),
              ],
            ),
          ],
        ),
      ),
    );
    ctrl.dispose();
    if (next != null && next.trim().isNotEmpty) {
      widget.onRenameEntry(entry, next.trim());
    }
  }
}

/// "p.N" capsule on a chapter row; marker yellow on the current page.
class _PageChip extends StatelessWidget {
  const _PageChip({
    required this.tokens,
    required this.pageNumber,
    required this.current,
  });

  final SlopTokens tokens;
  final int pageNumber;
  final bool current;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: 24,
      constraints: const BoxConstraints(minWidth: 36),
      padding: const EdgeInsets.symmetric(horizontal: 8),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: current ? tokens.marker : tokens.surfaceSoft,
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
          color: current
              ? tokens.markerInk.withValues(alpha: 0.16)
              : tokens.glassBorder,
        ),
      ),
      child: Text(
        'p.$pageNumber',
        style: TextStyle(
          color: current ? tokens.markerInk : tokens.textMuted,
          fontSize: 11,
          fontWeight: current ? FontWeight.w700 : FontWeight.w600,
        ),
      ),
    );
  }
}

/// Capsule row inside the chapter options popover.
class _ContentsMenuRow extends StatelessWidget {
  const _ContentsMenuRow({
    required this.tokens,
    required this.icon,
    required this.label,
    required this.onTap,
    this.destructive = false,
  });

  final SlopTokens tokens;
  final IconData icon;
  final String label;
  final VoidCallback onTap;
  final bool destructive;

  @override
  Widget build(BuildContext context) {
    final fg = destructive ? tokens.error : tokens.text;
    final height = GlassMetrics.isTouchPlatform(context) ? 44.0 : 38.0;
    return InkWell(
      onTap: onTap,
      customBorder: const StadiumBorder(),
      hoverColor: destructive
          ? tokens.error.withValues(alpha: 0.08)
          : tokens.surfaceSoftHover,
      child: SizedBox(
        height: height,
        child: Padding(
          padding: const EdgeInsets.symmetric(horizontal: 12),
          child: Row(
            children: <Widget>[
              Icon(icon, size: 18, color: destructive ? fg : tokens.textMuted),
              const SizedBox(width: 10),
              Expanded(
                child: Text(
                  label,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: fg,
                    fontSize: 13.5,
                    fontWeight: FontWeight.w500,
                  ),
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
