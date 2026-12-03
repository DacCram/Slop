import 'dart:async';
import 'dart:math' as math;

import 'package:flutter/gestures.dart' show kDoubleTapTimeout;
import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/preview_store.dart';
import '../services/workspace_store.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';
import 'page_thumbnail.dart';

/// Tabs of the [PagesDrawer] header selector.
enum PagesDrawerTab { pages, contents }

/// The editor's Pages drawer ("ink on glass" spec): a strong glass sheet that
/// slides in from the left over the tool rail.
///
/// Layout, top to bottom:
/// * Pages / Contents bead selector, pin orb, close orb.
/// * Section capsules (tap to open, hold or right-click to rename) and a
///   "New section" orb.
/// * Page count, then a 2-column grid of real page thumbnails (rounded 18).
///   The current page is ringed in ink blue and its number dot is marker
///   yellow. Subpages carry an indent marker before their title.
///   Tap opens a page; double-tap the title renames it inline; hold the
///   thumbnail, right-click it, or use its ⋯ orb for Rename, Add Subpage,
///   Duplicate (when [onDuplicatePage] is set) and Move to Recycle Bin.
/// * "New Page" capsule.
///
/// Mutations default to [WorkspaceStore] calls followed by [onSelectPage],
/// matching the website's drawer (`c0ba99e:EditorView.tsx`). Each default can
/// be replaced through its optional callback.
class PagesDrawer extends StatefulWidget {
  const PagesDrawer({
    super.key,
    required this.tokens,
    required this.workspace,
    required this.currentPage,
    required this.onSelectPage,
    required this.pinned,
    required this.onTogglePin,
    required this.onClose,
    this.notebook,
    this.section,
    this.previewStore,
    this.onRenamePage,
    this.onCreatePage,
    this.onCreateSection,
    this.onAddSubpage,
    this.onDuplicatePage,
    this.onDeletePage,
    this.contentsBuilder,
    this.onOpenContents,
    this.initialTab = PagesDrawerTab.pages,
    this.onTabChanged,
    this.width = 312,
  });

  final SlopTokens tokens;
  final WorkspaceStore workspace;

  /// The page open in the editor (ringed in the grid).
  final NotePage currentPage;

  /// Opens a page in the editor.
  final ValueChanged<NotePage> onSelectPage;

  /// Pinned drawers stay open while writing (tooltips "Pin Sidebar" /
  /// "Unpin Sidebar").
  final bool pinned;
  final VoidCallback onTogglePin;
  final VoidCallback onClose;

  /// Notebook / section of [currentPage]; resolved from [workspace] when null.
  final NoteNotebook? notebook;
  final NoteSection? section;

  /// Cached raster previews for the thumbnails (optional).
  final PreviewStore? previewStore;

  /// Menu "Rename" (e.g. the editor's rename dialog). When null, the title
  /// is renamed inline in the grid. Double-tapping a title always renames
  /// inline.
  final Future<void> Function(NotePage page)? onRenamePage;

  /// "New Page". Default: `createPage(nb, sec, 'Page N+1')`, then open it.
  final Future<void> Function()? onCreatePage;

  /// "New section" orb. Default: `createSection(nb, 'Section N+1')`, create
  /// its first page and open it (website behaviour).
  final Future<void> Function()? onCreateSection;

  /// Menu "Add Subpage". Default: `createPage(..., 'Subpage',
  /// parentPageId: page.id)`, then open it.
  final Future<void> Function(NotePage parent)? onAddSubpage;

  /// Menu "Duplicate"; the item is only shown when this is set
  /// (WorkspaceStore has no duplicate API yet).
  final Future<void> Function(NotePage page)? onDuplicatePage;

  /// Menu "Move to Recycle Bin". Default: when the page is the open one,
  /// first open a sibling (or another page of the notebook), then
  /// `deletePage`.
  final Future<void> Function(NotePage page)? onDeletePage;

  /// Content of the Contents tab (e.g. `ContentsDrawer(embedded: true, ...)`).
  final WidgetBuilder? contentsBuilder;

  /// Used when [contentsBuilder] is null: tapping "Contents" calls this
  /// (e.g. close Pages and open the Contents drawer, as on the website).
  final VoidCallback? onOpenContents;
  final PagesDrawerTab initialTab;
  final ValueChanged<PagesDrawerTab>? onTabChanged;
  final double width;

  @override
  State<PagesDrawer> createState() => _PagesDrawerState();
}

class _PagesDrawerState extends State<PagesDrawer> {
  static const double _gridSpacing = 10;
  static const double _tilePad = 5;
  static const double _captionHeight = 44;

  late PagesDrawerTab _tab = widget.contentsBuilder == null
      ? PagesDrawerTab.pages
      : widget.initialTab;
  final ScrollController _gridCtrl = ScrollController();
  final ScrollController _sectionCtrl = ScrollController();
  double _tileExtent = 0;
  bool _didRevealCurrent = false;

  String? _renamingPageId;
  String? _renamingSectionId;
  final TextEditingController _renameCtrl = TextEditingController();

  /// One focus node per rename session, so a field unmounting never commits
  /// the session that replaced it.
  FocusNode? _renameFocus;

  SlopTokens get _t => widget.tokens;

  @override
  void dispose() {
    _renameFocus?.dispose();
    _renameCtrl.dispose();
    _gridCtrl.dispose();
    _sectionCtrl.dispose();
    super.dispose();
  }

  NoteNotebook? get _notebook =>
      widget.notebook ??
      widget.workspace.notebookById(widget.currentPage.notebookId);

  NoteSection? get _section =>
      widget.section ??
      widget.workspace.sectionById(widget.currentPage.sectionId);

  // ---------------------------------------------------------------------------
  // Actions (website defaults)
  // ---------------------------------------------------------------------------

  Future<void> _createPage(int existingCount) async {
    final custom = widget.onCreatePage;
    if (custom != null) return custom();
    final nb = _notebook;
    final sec = _section;
    if (nb == null || sec == null) return;
    final pg = await widget.workspace.createPage(
      nb.id,
      sec.id,
      'Page ${existingCount + 1}',
    );
    widget.onSelectPage(pg);
  }

  Future<void> _createSection(int existingCount) async {
    final custom = widget.onCreateSection;
    if (custom != null) return custom();
    final nb = _notebook;
    if (nb == null) return;
    final sec = await widget.workspace.createSection(
      nb.id,
      'Section ${existingCount + 1}',
    );
    final pg = await widget.workspace.createPage(nb.id, sec.id, 'Page 1');
    widget.onSelectPage(pg);
  }

  Future<void> _openSection(NoteSection s) async {
    if (s.id == widget.currentPage.sectionId) return;
    final pages = widget.workspace.pagesForSection(s.id);
    if (pages.isNotEmpty) {
      widget.onSelectPage(pages.first);
      return;
    }
    final pg = await widget.workspace.createPage(s.notebookId, s.id, 'Page 1');
    widget.onSelectPage(pg);
  }

  Future<void> _addSubpage(NotePage parent) async {
    final custom = widget.onAddSubpage;
    if (custom != null) return custom(parent);
    final sub = await widget.workspace.createPage(
      parent.notebookId,
      parent.sectionId,
      'Subpage',
      parentPageId: parent.id,
    );
    widget.onSelectPage(sub);
  }

  Future<void> _deletePage(NotePage pg) async {
    final custom = widget.onDeletePage;
    if (custom != null) return custom(pg);
    if (pg.id == widget.currentPage.id) {
      NotePage? fallback;
      for (final p in widget.workspace.pagesForSection(pg.sectionId)) {
        if (p.id != pg.id) {
          fallback = p;
          break;
        }
      }
      if (fallback == null) {
        for (final p in widget.workspace.activePages) {
          if (p.notebookId == pg.notebookId && p.id != pg.id) {
            fallback = p;
            break;
          }
        }
      }
      if (fallback != null) widget.onSelectPage(fallback);
    }
    await widget.workspace.deletePage(pg.id);
  }

  Future<void> _renameFromMenu(NotePage pg) async {
    final custom = widget.onRenamePage;
    if (custom != null) return custom(pg);
    _startRenamePage(pg);
  }

  // ---------------------------------------------------------------------------
  // Inline rename (pages and sections)
  // ---------------------------------------------------------------------------

  /// Ends any running rename (committing it) and opens a fresh session.
  void _beginRenameSession() {
    _commitRename();
    final old = _renameFocus;
    final node = FocusNode(debugLabel: 'pages-drawer-rename');
    node.addListener(() {
      if (!node.hasFocus && identical(node, _renameFocus)) _commitRename();
    });
    _renameFocus = node;
    if (old != null) {
      WidgetsBinding.instance.addPostFrameCallback((_) => old.dispose());
    }
  }

  void _startRenamePage(NotePage pg) {
    _beginRenameSession();
    setState(() {
      _renamingSectionId = null;
      _renamingPageId = pg.id;
      _renameCtrl.text = pg.title;
      _renameCtrl.selection = TextSelection(
        baseOffset: 0,
        extentOffset: pg.title.length,
      );
    });
  }

  void _startRenameSection(NoteSection s) {
    _beginRenameSession();
    setState(() {
      _renamingPageId = null;
      _renamingSectionId = s.id;
      _renameCtrl.text = s.title;
      _renameCtrl.selection = TextSelection(
        baseOffset: 0,
        extentOffset: s.title.length,
      );
    });
  }

  void _commitRename() {
    final next = _renameCtrl.text.trim();
    final pageId = _renamingPageId;
    final sectionId = _renamingSectionId;
    if (pageId == null && sectionId == null) return;
    _renamingPageId = null;
    _renamingSectionId = null;
    if (mounted) setState(() {});
    if (next.isEmpty) return;
    if (pageId != null) {
      unawaited(widget.workspace.renamePage(pageId, next));
    } else if (sectionId != null) {
      unawaited(widget.workspace.renameSection(sectionId, next));
    }
  }

  void _cancelRename() {
    if (_renamingPageId == null && _renamingSectionId == null) return;
    setState(() {
      _renamingPageId = null;
      _renamingSectionId = null;
    });
  }

  Widget _renameField({double? width}) {
    final field = Focus(
      onKeyEvent: (node, event) {
        if (event is KeyDownEvent &&
            event.logicalKey == LogicalKeyboardKey.escape) {
          _cancelRename();
          return KeyEventResult.handled;
        }
        return KeyEventResult.ignored;
      },
      child: TextField(
        key: const ValueKey<String>('pages-drawer-rename-field'),
        controller: _renameCtrl,
        focusNode: _renameFocus,
        autofocus: true,
        textInputAction: TextInputAction.done,
        onSubmitted: (_) => _commitRename(),
        style: TextStyle(color: _t.text, fontSize: 13),
        cursorColor: _t.accent,
        decoration: InputDecoration(
          isDense: true,
          filled: true,
          fillColor: _t.paper,
          contentPadding:
              const EdgeInsets.symmetric(horizontal: 12, vertical: 9),
          enabledBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(999),
            borderSide: BorderSide(color: _t.glassBorderStrong),
          ),
          focusedBorder: OutlineInputBorder(
            borderRadius: BorderRadius.circular(999),
            borderSide: BorderSide(color: _t.accent, width: 1.6),
          ),
        ),
      ),
    );
    return width == null ? field : SizedBox(width: width, child: field);
  }

  // ---------------------------------------------------------------------------
  // Page menu
  // ---------------------------------------------------------------------------

  Future<void> _openPageMenu(
    NotePage pg,
    Rect anchor, {
    GlassPopoverPlacement placement = GlassPopoverPlacement.below,
  }) async {
    final action = await GlassPopover.show<String>(
      context: context,
      tokens: _t,
      anchorRect: anchor,
      placement: placement,
      width: 224,
      padding: const EdgeInsets.all(6),
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          _MenuRow(
            tokens: _t,
            icon: Icons.edit_outlined,
            label: 'Rename',
            onTap: () => Navigator.pop(ctx, 'rename'),
          ),
          _MenuRow(
            tokens: _t,
            icon: Icons.subdirectory_arrow_right_rounded,
            label: 'Add Subpage',
            onTap: () => Navigator.pop(ctx, 'subpage'),
          ),
          if (widget.onDuplicatePage != null)
            _MenuRow(
              tokens: _t,
              icon: Icons.copy_all_outlined,
              label: 'Duplicate',
              onTap: () => Navigator.pop(ctx, 'duplicate'),
            ),
          Padding(
            padding: const EdgeInsets.symmetric(vertical: 4, horizontal: 10),
            child: Divider(height: 1, thickness: 1, color: _t.glassBorder),
          ),
          _MenuRow(
            tokens: _t,
            icon: Icons.delete_outline_rounded,
            label: 'Move to Recycle Bin',
            destructive: true,
            onTap: () => Navigator.pop(ctx, 'delete'),
          ),
        ],
      ),
    );
    if (!mounted || action == null) return;
    switch (action) {
      case 'rename':
        await _renameFromMenu(pg);
      case 'subpage':
        await _addSubpage(pg);
      case 'duplicate':
        await widget.onDuplicatePage?.call(pg);
      case 'delete':
        await _deletePage(pg);
    }
  }

  // ---------------------------------------------------------------------------
  // Build
  // ---------------------------------------------------------------------------

  void _selectTab(PagesDrawerTab tab) {
    if (tab == PagesDrawerTab.contents && widget.contentsBuilder == null) {
      widget.onOpenContents?.call();
      return;
    }
    if (tab == _tab) return;
    setState(() => _tab = tab);
    widget.onTabChanged?.call(tab);
  }

  @override
  Widget build(BuildContext context) {
    final reduce = GlassMetrics.reduceMotion(context);
    return TweenAnimationBuilder<double>(
      tween: Tween<double>(begin: reduce ? 1 : 0, end: 1),
      duration: GlassMetrics.motion(context, GlassMetrics.bead),
      curve: GlassMetrics.beadCurve,
      builder: (context, t, child) => Opacity(
        opacity: t.clamp(0.0, 1.0),
        child: Transform.translate(
          offset: Offset(-18 * (1 - t), 0),
          child: child,
        ),
      ),
      child: GlassSheet(
        tokens: _t,
        width: widget.width,
        padding: const EdgeInsets.fromLTRB(12, 12, 12, 12),
        child: ListenableBuilder(
          listenable: widget.workspace,
          builder: (context, _) => Column(
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: <Widget>[
              _buildHeader(),
              const SizedBox(height: 10),
              if (_tab == PagesDrawerTab.contents &&
                  widget.contentsBuilder != null)
                Expanded(child: widget.contentsBuilder!(context))
              else
                ..._buildPagesTab(),
            ],
          ),
        ),
      ),
    );
  }

  Widget _buildHeader() {
    final contentsEnabled =
        widget.contentsBuilder != null || widget.onOpenContents != null;
    return Row(
      children: <Widget>[
        Expanded(
          child: BeadSelector<PagesDrawerTab>(
            tokens: _t,
            trackStyle: BeadTrackStyle.inset,
            expand: true,
            thickness: 38,
            fontSize: 12.5,
            selected: _tab,
            onSelected: _selectTab,
            options: <BeadOption<PagesDrawerTab>>[
              const BeadOption<PagesDrawerTab>(
                value: PagesDrawerTab.pages,
                label: 'Pages',
                key: ValueKey<String>('pages-drawer-tab-pages'),
              ),
              BeadOption<PagesDrawerTab>(
                value: PagesDrawerTab.contents,
                label: 'Contents',
                enabled: contentsEnabled,
                key: const ValueKey<String>('pages-drawer-tab-contents'),
              ),
            ],
          ),
        ),
        const SizedBox(width: 6),
        GlassOrb(
          tokens: _t,
          size: GlassMetrics.orbSmall,
          variant: GlassOrbVariant.plain,
          icon: widget.pinned
              ? Icons.push_pin_rounded
              : Icons.push_pin_outlined,
          tooltip: widget.pinned ? 'Unpin Sidebar' : 'Pin Sidebar',
          active: widget.pinned,
          onPressed: widget.onTogglePin,
        ),
        GlassOrb(
          tokens: _t,
          size: GlassMetrics.orbSmall,
          variant: GlassOrbVariant.plain,
          icon: Icons.close_rounded,
          tooltip: 'Close Pages',
          onPressed: widget.onClose,
        ),
      ],
    );
  }

  List<Widget> _buildPagesTab() {
    final nb = _notebook;
    final sec = _section;
    final sections = nb == null
        ? const <NoteSection>[]
        : widget.workspace.sectionsForNotebook(nb.id);
    final pages = sec == null
        ? const <NotePage>[]
        : widget.workspace.pagesForSection(sec.id);
    final touch = GlassMetrics.isTouchPlatform(context);

    return <Widget>[
      _buildSectionRow(sections, nb),
      const SizedBox(height: 10),
      Padding(
        padding: const EdgeInsets.symmetric(horizontal: 6),
        child: Row(
          crossAxisAlignment: CrossAxisAlignment.baseline,
          textBaseline: TextBaseline.alphabetic,
          children: <Widget>[
            Text(
              '${pages.length} ${pages.length == 1 ? 'page' : 'pages'}',
              style: TextStyle(
                color: _t.textMuted,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
            const Spacer(),
            Flexible(
              flex: 4,
              child: Text(
                touch
                    ? 'Hold a page for options'
                    : 'Double-click a title to rename',
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                textAlign: TextAlign.right,
                style: TextStyle(color: _t.textSubtle, fontSize: 11),
              ),
            ),
          ],
        ),
      ),
      const SizedBox(height: 6),
      Expanded(child: _buildGrid(pages)),
      const SizedBox(height: 10),
      GlassCapsule(
        tokens: _t,
        label: 'New Page',
        icon: Icons.add_rounded,
        variant: GlassCapsuleVariant.primary,
        expand: true,
        height: 44,
        onPressed: nb != null && sec != null
            ? () => unawaited(_createPage(pages.length))
            : null,
      ),
    ];
  }

  Widget _buildSectionRow(List<NoteSection> sections, NoteNotebook? nb) {
    final height = math.max(36.0, GlassMetrics.minTapTargetFor(context));
    return SizedBox(
      height: height,
      child: Row(
        children: <Widget>[
          Expanded(
            child: ShaderMask(
              // Soft fade at the scroll edge instead of a hard cut.
              shaderCallback: (rect) => const LinearGradient(
                colors: <Color>[Colors.white, Colors.white, Colors.transparent],
                stops: <double>[0, 0.9, 1],
              ).createShader(rect),
              blendMode: BlendMode.dstIn,
              child: ListView.separated(
                controller: _sectionCtrl,
                scrollDirection: Axis.horizontal,
                padding: const EdgeInsets.only(left: 2, right: 14),
                itemCount: sections.length,
                separatorBuilder: (_, _) => const SizedBox(width: 6),
                itemBuilder: (_, i) =>
                    Center(child: _buildSectionChip(sections[i])),
              ),
            ),
          ),
          const SizedBox(width: 4),
          GlassOrb(
            key: const ValueKey<String>('pages-drawer-add-section'),
            tokens: _t,
            size: GlassMetrics.orbSmall,
            icon: Icons.add_rounded,
            iconColor: _t.accent,
            tooltip: 'New section',
            onPressed: nb == null
                ? null
                : () => unawaited(_createSection(sections.length)),
          ),
        ],
      ),
    );
  }

  Widget _buildSectionChip(NoteSection s) {
    if (_renamingSectionId == s.id) return _renameField(width: 140);
    final active = s.id == widget.currentPage.sectionId;
    final locked =
        (s.webExtra?['passwordHash'] as String?)?.isNotEmpty ?? false;
    final fg = active ? _t.onGraphite : _t.text;
    return GestureDetector(
      onSecondaryTap: () => _startRenameSection(s),
      child: ConstrainedBox(
        constraints: const BoxConstraints(maxWidth: 168),
        child: GlassCapsule(
          key: ValueKey<String>('pages-drawer-section-${s.id}'),
          tokens: _t,
          label: s.title,
          selected: active,
          height: 32,
          fontSize: 12.5,
          semanticLabel: active ? null : 'Open section ${s.title}',
          leading: Container(
            width: 9,
            height: 9,
            decoration: BoxDecoration(
              color: hexToColor(s.colorHex),
              shape: BoxShape.circle,
              border: Border.all(
                color: active
                    ? _t.onGraphite.withValues(alpha: 0.5)
                    : _t.glassBorderStrong,
              ),
            ),
          ),
          trailing: locked
              ? Icon(
                  Icons.lock_rounded,
                  size: 12,
                  color: fg.withValues(alpha: 0.7),
                )
              : null,
          onPressed: () => unawaited(_openSection(s)),
          onLongPress: () => _startRenameSection(s),
        ),
      ),
    );
  }

  Widget _buildGrid(List<NotePage> pages) {
    if (pages.isEmpty) {
      return Center(
        child: Text(
          _section == null
              ? 'Open a section to see its pages'
              : 'No pages in this section yet',
          textAlign: TextAlign.center,
          style: TextStyle(color: _t.textSubtle, fontSize: 12.5, height: 1.4),
        ),
      );
    }
    return LayoutBuilder(
      builder: (context, constraints) {
        final cellW = (constraints.maxWidth - _gridSpacing) / 2;
        // Tile = padding + ring (2px border + 3px gap each side) + 3:4
        // thumbnail + 2px gap + caption, plus 1px rounding slack.
        final thumbW = math.max(0.0, cellW - _tilePad * 2 - 10);
        _tileExtent =
            _tilePad * 2 + 10 + thumbW * 4 / 3 + 2 + _captionHeight + 1;
        _scheduleRevealCurrent(pages);
        return GridView.builder(
          controller: _gridCtrl,
          padding: const EdgeInsets.only(bottom: 4),
          gridDelegate: SliverGridDelegateWithFixedCrossAxisCount(
            crossAxisCount: 2,
            mainAxisSpacing: _gridSpacing,
            crossAxisSpacing: _gridSpacing,
            mainAxisExtent: _tileExtent,
          ),
          itemCount: pages.length,
          itemBuilder: (context, i) {
            final pg = pages[i];
            return _PageTile(
              key: ValueKey<String>('pages-drawer-page-${pg.id}'),
              tokens: _t,
              page: pg,
              number: i + 1,
              current: pg.id == widget.currentPage.id,
              workspace: widget.workspace,
              previewStore: widget.previewStore,
              padding: _tilePad,
              captionHeight: _captionHeight,
              renameField: _renamingPageId == pg.id ? _renameField() : null,
              onOpen: () => widget.onSelectPage(pg),
              onRenameInline: () => _startRenamePage(pg),
              onMenu: (rect, placement) =>
                  unawaited(_openPageMenu(pg, rect, placement: placement)),
            );
          },
        );
      },
    );
  }

  /// Scrolls the grid once so the current page is visible when the drawer
  /// opens on a long section.
  void _scheduleRevealCurrent(List<NotePage> pages) {
    if (_didRevealCurrent) return;
    _didRevealCurrent = true;
    final idx = pages.indexWhere((p) => p.id == widget.currentPage.id);
    if (idx < 2) return;
    WidgetsBinding.instance.addPostFrameCallback((_) {
      if (!mounted || !_gridCtrl.hasClients) return;
      final row = idx ~/ 2;
      final target = (row * (_tileExtent + _gridSpacing) - _gridSpacing)
          .clamp(0.0, _gridCtrl.position.maxScrollExtent);
      _gridCtrl.jumpTo(target);
    });
  }
}

/// One cell of the page grid: thumbnail (current page ringed in ink blue,
/// numbered dot, marker yellow when current) and a caption row with the
/// title and a ⋯ orb.
class _PageTile extends StatefulWidget {
  const _PageTile({
    super.key,
    required this.tokens,
    required this.page,
    required this.number,
    required this.current,
    required this.workspace,
    required this.previewStore,
    required this.padding,
    required this.captionHeight,
    required this.renameField,
    required this.onOpen,
    required this.onRenameInline,
    required this.onMenu,
  });

  final SlopTokens tokens;
  final NotePage page;
  final int number;
  final bool current;
  final WorkspaceStore workspace;
  final PreviewStore? previewStore;
  final double padding;
  final double captionHeight;
  final Widget? renameField;
  final VoidCallback onOpen;
  final VoidCallback onRenameInline;
  final void Function(Rect anchor, GlassPopoverPlacement placement) onMenu;

  @override
  State<_PageTile> createState() => _PageTileState();
}

class _PageTileState extends State<_PageTile> {
  bool _hovered = false;
  DateTime? _lastCaptionTap;

  /// Website parity: a click on the title opens the page at once and a
  /// second click within the double-tap window renames it. (A
  /// DoubleTapGestureRecognizer would delay every single tap by 300 ms.)
  void _onCaptionTap() {
    final now = DateTime.now();
    final last = _lastCaptionTap;
    _lastCaptionTap = now;
    if (last != null && now.difference(last) < kDoubleTapTimeout) {
      _lastCaptionTap = null;
      widget.onRenameInline();
    } else {
      widget.onOpen();
    }
  }

  void _menuFromTile() {
    widget.onMenu(GlassPopover.rectOf(context), GlassPopoverPlacement.right);
  }

  @override
  Widget build(BuildContext context) {
    final t = widget.tokens;
    final pg = widget.page;
    final current = widget.current;
    final isSubpage = pg.parentPageId != null;

    final thumb = GlassPressable(
      onPressed: widget.onOpen,
      onLongPress: _menuFromTile,
      semanticLabel: 'Open ${pg.title}',
      selected: current,
      builder: (context, state) {
        final ringColor = current
            ? t.accent
            : (state.focused
                ? t.accent.withValues(alpha: 0.6)
                : (state.hovered ? t.glassBorderStrong : Colors.transparent));
        return Container(
          padding: const EdgeInsets.all(3),
          decoration: BoxDecoration(
            borderRadius: BorderRadius.circular(GlassMetrics.thumbRadius + 3),
            border: Border.all(color: ringColor, width: 2),
          ),
          child: AspectRatio(
            aspectRatio: 3 / 4,
            child: Stack(
              fit: StackFit.expand,
              children: <Widget>[
                DecoratedBox(
                  decoration: BoxDecoration(
                    borderRadius:
                        BorderRadius.circular(GlassMetrics.thumbRadius),
                    boxShadow: <BoxShadow>[
                      BoxShadow(
                        color: t.glassShadowColor,
                        blurRadius: current ? 14 : 10,
                        spreadRadius: -4,
                        offset: const Offset(0, 4),
                      ),
                    ],
                  ),
                  child: SlopPageThumbnail(
                    tokens: t,
                    page: pg,
                    workspace: widget.workspace,
                    previewStore: widget.previewStore,
                    borderRadius: GlassMetrics.thumbRadius,
                    showTitle: false,
                    showPrintoutBadge: true,
                  ),
                ),
                Positioned(
                  left: 7,
                  bottom: 7,
                  child: _NumberDot(
                    tokens: t,
                    number: widget.number,
                    current: current,
                  ),
                ),
              ],
            ),
          ),
        );
      },
    );

    Widget caption;
    final rename = widget.renameField;
    if (rename != null) {
      caption = SizedBox(
        height: widget.captionHeight,
        child: Center(child: rename),
      );
    } else {
      caption = SizedBox(
        height: widget.captionHeight,
        child: ListTile(
          contentPadding: const EdgeInsets.only(left: 6),
          horizontalTitleGap: 4,
          minLeadingWidth: 0,
          minVerticalPadding: 0,
          minTileHeight: widget.captionHeight,
          visualDensity: const VisualDensity(horizontal: -4, vertical: -4),
          shape: const StadiumBorder(),
          hoverColor: Colors.transparent,
          onTap: _onCaptionTap,
          leading: isSubpage
              ? Icon(
                  Icons.subdirectory_arrow_right_rounded,
                  size: 14,
                  color: t.textSubtle,
                  semanticLabel: 'Subpage',
                )
              : null,
          title: Text(
            pg.title,
            maxLines: 1,
            overflow: TextOverflow.ellipsis,
            style: TextStyle(
              color: current ? t.text : t.text.withValues(alpha: 0.88),
              fontFamily: t.serifFamily,
              fontSize: 14,
              height: 1.2,
              fontWeight: current ? FontWeight.w700 : FontWeight.w500,
            ),
          ),
          trailing: Builder(
            builder: (orbContext) => GlassOrb(
              tokens: t,
              size: 30,
              variant: GlassOrbVariant.plain,
              icon: Icons.more_horiz,
              iconSize: 16,
              iconColor: t.textMuted,
              tooltip: 'Page options',
              onPressed: () => widget.onMenu(
                GlassPopover.rectOf(orbContext),
                GlassPopoverPlacement.below,
              ),
            ),
          ),
        ),
      );
    }

    return MouseRegion(
      onEnter: (_) => setState(() => _hovered = true),
      onExit: (_) => setState(() => _hovered = false),
      child: GestureDetector(
        onSecondaryTap: _menuFromTile,
        child: AnimatedContainer(
          duration: GlassMetrics.motion(context, GlassMetrics.press),
          padding: EdgeInsets.all(widget.padding),
          decoration: BoxDecoration(
            color: _hovered && !current
                ? t.surfaceSoftHover.withValues(alpha: 0.7)
                : Colors.transparent,
            borderRadius: BorderRadius.circular(24),
          ),
          child: Material(
            type: MaterialType.transparency,
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                thumb,
                const SizedBox(height: 2),
                caption,
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// Circular page number on a thumbnail; marker yellow for the current page.
class _NumberDot extends StatelessWidget {
  const _NumberDot({
    required this.tokens,
    required this.number,
    required this.current,
  });

  final SlopTokens tokens;
  final int number;
  final bool current;

  @override
  Widget build(BuildContext context) {
    final t = tokens;
    final label = number > 99 ? '99+' : '$number';
    return Container(
      constraints: const BoxConstraints(minWidth: 22),
      height: 22,
      padding: EdgeInsets.symmetric(horizontal: label.length > 2 ? 5 : 0),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: current ? t.marker : t.paper.withValues(alpha: 0.92),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(
          color: current
              ? t.markerInk.withValues(alpha: 0.18)
              : t.glassBorderStrong,
        ),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: t.glassShadowColor,
            blurRadius: 6,
            offset: const Offset(0, 1),
          ),
        ],
      ),
      child: Text(
        label,
        style: TextStyle(
          color: current ? t.markerInk : t.textMuted,
          fontSize: 10.5,
          fontWeight: FontWeight.w700,
          height: 1,
        ),
      ),
    );
  }
}

/// Capsule menu row for glass popover menus.
class _MenuRow extends StatelessWidget {
  const _MenuRow({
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
