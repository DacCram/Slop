import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../theme/slop_theme.dart';
import 'glass/glass.dart';

Future<void> showSlopcardsTodoOverlay({
  required BuildContext context,
  required SlopTokens tokens,
  required TodoStore todoStore,
  SettingsStore? settingsStore,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => _SlopcardsTodoOverlay(
      tokens: tokens,
      todoStore: todoStore,
      settingsStore: settingsStore,
    ),
  );
}

enum _TodoStatusFilter { open, overdue, done, all }

enum _TodoViewTab { all, today }

enum _TodoSortMode { manual, due, priority }

class _SlopcardsTodoOverlay extends StatefulWidget {
  const _SlopcardsTodoOverlay({
    required this.tokens,
    required this.todoStore,
    this.settingsStore,
  });

  final SlopTokens tokens;
  final TodoStore todoStore;
  final SettingsStore? settingsStore;

  @override
  State<_SlopcardsTodoOverlay> createState() => _SlopcardsTodoOverlayState();
}

class _SlopcardsTodoOverlayState extends State<_SlopcardsTodoOverlay> {
  final TextEditingController _newTaskCtrl = TextEditingController();
  final TextEditingController _searchCtrl = TextEditingController();

  bool _newUrgent = false;
  String? _newDueDate;
  bool _showCompleted = false;
  bool _searchOpen = false;
  String _searchQuery = '';
  _TodoStatusFilter _statusFilter = _TodoStatusFilter.open;
  _TodoViewTab _viewTab = _TodoViewTab.all;
  _TodoSortMode _sortMode = _TodoSortMode.manual;
  String? _editingId;
  String? _expandedOptionsId;
  String? _syncNotice;

  @override
  void dispose() {
    _newTaskCtrl.dispose();
    _searchCtrl.dispose();
    super.dispose();
  }

  String _todayIso() {
    final now = DateTime.now();
    return '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
  }

  Future<void> _submitNewTask() async {
    final text = _newTaskCtrl.text.trim();
    if (text.isEmpty) return;
    _newTaskCtrl.clear();
    final created = await widget.todoStore.addTodo(
      text,
      urgent: _newUrgent,
      dueDateIso:
          _newDueDate ?? (_viewTab == _TodoViewTab.today ? _todayIso() : null),
    );
    if (!mounted) return;
    setState(() {
      _newUrgent = false;
      _newDueDate = null;
      _expandedOptionsId = created.id;
    });
  }

  Future<void> _syncSlopcards() async {
    final ss = widget.settingsStore;
    final apiUrl = ss?.settings.slopcardsApiUrl.trim() ?? '';
    final token = ss?.slopcardsToken.trim() ?? '';
    if (apiUrl.isEmpty || token.isEmpty) {
      setState(() {
        _syncNotice =
            'Add a Slopcards endpoint and token in Settings to sync tasks.';
      });
      return;
    }
    setState(() => _syncNotice = null);
    await widget.todoStore.syncWithSlopcards(apiUrl: apiUrl, token: token);
    if (!mounted) return;
    setState(() {
      _syncNotice = widget.todoStore.lastSyncError ?? 'Tasks synced.';
    });
  }

  Future<void> _insertTemplate(String kind) async {
    final title = switch (kind) {
      'exam' => 'Exam Prep',
      'assignment' => 'Assignment Submission',
      _ => 'Lecture Review',
    };
    final steps = switch (kind) {
      'exam' => const <String>[
          'Review lecture slides',
          'Attempt past paper questions',
          'Summarize weak topics',
        ],
      'assignment' => const <String>[
          'Check rubric requirements',
          'Draft calculations & commentary',
          'Proofread and export PDF',
        ],
      _ => const <String>[
          'Re-read annotated notes',
          'Flag open questions',
          'Generate flashcards',
        ],
    };
    final created = await widget.todoStore.addTodo(
      title,
      urgent: kind == 'assignment',
      dueDateIso: _todayIso(),
    );
    for (final step in steps) {
      await widget.todoStore.addSubtask(created.id, step);
    }
    if (!mounted) return;
    setState(() => _expandedOptionsId = created.id);
  }

  List<SlopTodoItem> _filterAndSort(List<SlopTodoItem> source) {
    final today = _todayIso();
    final q = _searchQuery.trim().toLowerCase();
    final list = source.where((t) {
      if (_viewTab == _TodoViewTab.today) {
        final due = t.dueDateIso ?? '';
        if (due.isEmpty || due.compareTo(today) > 0) return false;
      }
      if (q.isNotEmpty) {
        final matchesTitle = t.title.toLowerCase().contains(q);
        final matchesNotes = t.notes.toLowerCase().contains(q);
        final matchesSub =
            t.subtasks.any((s) => s.title.toLowerCase().contains(q));
        if (!matchesTitle && !matchesNotes && !matchesSub) return false;
      }
      switch (_statusFilter) {
        case _TodoStatusFilter.open:
          return !t.completed;
        case _TodoStatusFilter.overdue:
          return t.isDueOrOverdue;
        case _TodoStatusFilter.done:
          return t.completed;
        case _TodoStatusFilter.all:
          return true;
      }
    }).toList();

    switch (_sortMode) {
      case _TodoSortMode.manual:
        list.sort((a, b) {
          if (a.urgent != b.urgent) return a.urgent ? -1 : 1;
          return a.order.compareTo(b.order);
        });
      case _TodoSortMode.due:
        list.sort((a, b) {
          final da = a.dueDateIso ?? '9999-99-99';
          final db = b.dueDateIso ?? '9999-99-99';
          final cmp = da.compareTo(db);
          if (cmp != 0) return cmp;
          return a.order.compareTo(b.order);
        });
      case _TodoSortMode.priority:
        list.sort((a, b) {
          if (a.urgent != b.urgent) return a.urgent ? -1 : 1;
          if (a.completed != b.completed) return a.completed ? 1 : -1;
          return b.updatedAtMs.compareTo(a.updatedAtMs);
        });
    }
    return list;
  }

  static const Map<_TodoStatusFilter, String> _statusLabels =
      <_TodoStatusFilter, String>{
    _TodoStatusFilter.open: 'Status: Open',
    _TodoStatusFilter.overdue: 'Status: Overdue',
    _TodoStatusFilter.done: 'Status: Done',
    _TodoStatusFilter.all: 'Status: All',
  };

  static const Map<_TodoSortMode, String> _sortLabels =
      <_TodoSortMode, String>{
    _TodoSortMode.manual: 'Sort: Manual',
    _TodoSortMode.due: 'Sort: Due',
    _TodoSortMode.priority: 'Sort: Priority',
  };

  /// Glass popover menu of [labels] anchored to [anchorContext].
  Future<T?> _pickFromMenu<T>(
    BuildContext anchorContext,
    Map<T, String> labels,
    T current,
  ) {
    final tokens = widget.tokens;
    return GlassPopover.show<T>(
      context: anchorContext,
      tokens: tokens,
      anchorRect: GlassPopover.rectOf(anchorContext),
      width: 200,
      padding: const EdgeInsets.all(6),
      builder: (ctx) => Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          for (final entry in labels.entries)
            _MenuRow(
              tokens: tokens,
              label: entry.value,
              selected: entry.key == current,
              onPressed: () => Navigator.of(ctx).pop(entry.key),
            ),
        ],
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return AnimatedBuilder(
      animation: widget.todoStore,
      builder: (context, _) {
        final open = widget.todoStore.openItems;
        final completed = widget.todoStore.completedItems;
        final dueItems = widget.todoStore.dueNotificationItems;
        final filtered = _filterAndSort(widget.todoStore.allItems);
        final canReorder = _statusFilter == _TodoStatusFilter.open &&
            _viewTab == _TodoViewTab.all &&
            _sortMode == _TodoSortMode.manual &&
            _searchQuery.trim().isEmpty;

        return Dialog(
          backgroundColor: Colors.transparent,
          elevation: 0,
          insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620, maxHeight: 720),
            child: GlassSheet(
              tokens: tokens,
              radius: 32,
              padding: const EdgeInsets.fromLTRB(20, 18, 20, 16),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  _buildHeader(tokens, open.length),
                  const SizedBox(height: 14),
                  _buildFilterBar(tokens),
                  if (_searchOpen) ...<Widget>[
                    const SizedBox(height: 10),
                    GlassSearchCapsule(
                      tokens: tokens,
                      controller: _searchCtrl,
                      autofocus: true,
                      blur: false,
                      hintText: 'Filter tasks...',
                      onChanged: (v) => setState(() => _searchQuery = v),
                      onClear: () => setState(() {
                        _searchCtrl.clear();
                        _searchQuery = '';
                      }),
                    ),
                  ],
                  if (_syncNotice != null) ...<Widget>[
                    const SizedBox(height: 8),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 6),
                      child: Text(
                        _syncNotice!,
                        style: TextStyle(color: tokens.accent, fontSize: 12),
                      ),
                    ),
                  ],
                  // Review banner only for tasks with an explicit due date.
                  if (dueItems.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 10),
                    _buildDueBanner(tokens, dueItems.length),
                  ],
                  const SizedBox(height: 12),
                  _buildQuickAdd(tokens),
                  const SizedBox(height: 10),
                  _buildTemplateRow(tokens),
                  const SizedBox(height: 10),
                  Expanded(
                    child: ListView(
                      children: <Widget>[
                        if (canReorder)
                          ReorderableListView.builder(
                            shrinkWrap: true,
                            physics: const NeverScrollableScrollPhysics(),
                            buildDefaultDragHandles: false,
                            itemCount: open.length,
                            proxyDecorator: (child, _, _) => Material(
                              type: MaterialType.transparency,
                              child: child,
                            ),
                            onReorderItem: (oldIdx, newIdx) {
                              widget.todoStore.reorderOpen(oldIdx, newIdx);
                            },
                            itemBuilder: (context, idx) {
                              final item = open[idx];
                              return AnimatedSize(
                                key: ValueKey<String>(item.id),
                                duration: GlassMetrics.motion(
                                  context,
                                  GlassMetrics.bead,
                                ),
                                curve: GlassMetrics.beadCurve,
                                child: _buildTodoTile(tokens, item, idx),
                              );
                            },
                          )
                        else if (filtered.isEmpty)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 32),
                            child: Center(
                              child: Text(
                                'No matching tasks.',
                                style: TextStyle(
                                  color: tokens.textSubtle,
                                  fontSize: 13.5,
                                ),
                              ),
                            ),
                          )
                        else
                          for (final item in filtered)
                            _buildTodoTile(tokens, item, -1),
                        if (_statusFilter == _TodoStatusFilter.open &&
                            completed.isNotEmpty) ...<Widget>[
                          const SizedBox(height: 6),
                          Align(
                            alignment: Alignment.centerLeft,
                            child: GlassCapsule(
                              tokens: tokens,
                              label: 'Completed (${completed.length})',
                              icon: _showCompleted
                                  ? Icons.expand_less_rounded
                                  : Icons.expand_more_rounded,
                              variant: GlassCapsuleVariant.ghost,
                              height: 36,
                              fontSize: 12.5,
                              foreground: tokens.textMuted,
                              onPressed: () => setState(
                                () => _showCompleted = !_showCompleted,
                              ),
                            ),
                          ),
                          if (_showCompleted)
                            for (final item in completed)
                              _buildTodoTile(tokens, item, -1),
                        ],
                      ],
                    ),
                  ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }

  Widget _buildHeader(SlopTokens tokens, int openCount) {
    final narrow = (MediaQuery.maybeSizeOf(context)?.width ?? 1024) < 420;
    return Row(
      children: <Widget>[
        if (!narrow) ...<Widget>[
          Container(
            width: GlassMetrics.orbMedium,
            height: GlassMetrics.orbMedium,
            decoration: BoxDecoration(
              color: tokens.accentSoft,
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.check_circle_outline_rounded,
              color: tokens.accent,
              size: 20,
            ),
          ),
          const SizedBox(width: 12),
        ],
        Expanded(
          child: Row(
            children: <Widget>[
              Flexible(
                flex: 3,
                child: Text(
                  'To-do list',
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: TextStyle(
                    color: tokens.text,
                    fontSize: narrow ? 21 : 24,
                    fontWeight: FontWeight.w500,
                    fontFamily: tokens.serifFamily,
                  ),
                ),
              ),
              const SizedBox(width: 8),
              Flexible(
                flex: 2,
                child: Container(
                  padding:
                      const EdgeInsets.symmetric(horizontal: 10, vertical: 3),
                  decoration: BoxDecoration(
                    color: tokens.accentSoft,
                    borderRadius: BorderRadius.circular(999),
                  ),
                  child: Text(
                    '$openCount open',
                    maxLines: 1,
                    overflow: TextOverflow.ellipsis,
                    style: TextStyle(
                      color: tokens.accent,
                      fontSize: 12,
                      fontWeight: FontWeight.w600,
                    ),
                  ),
                ),
              ),
            ],
          ),
        ),
        const SizedBox(width: 6),
        GlassOrb(
          tokens: tokens,
          icon: Icons.search_rounded,
          tooltip: 'Search tasks',
          size: 36,
          active: _searchOpen,
          activeStyle: GlassOrbActiveStyle.ring,
          onPressed: () => setState(() {
            _searchOpen = !_searchOpen;
            if (!_searchOpen) {
              _searchCtrl.clear();
              _searchQuery = '';
            }
          }),
        ),
        const SizedBox(width: 6),
        GlassOrb(
          tokens: tokens,
          icon: Icons.sync_rounded,
          tooltip: 'Sync SlopCards tasks',
          size: 36,
          onPressed: widget.todoStore.syncing
              ? null
              : () => unawaited(_syncSlopcards()),
        ),
        const SizedBox(width: 6),
        GlassOrb(
          tokens: tokens,
          icon: Icons.close_rounded,
          tooltip: 'Close',
          size: 36,
          onPressed: () => Navigator.of(context).pop(),
        ),
      ],
    );
  }

  Widget _buildFilterBar(SlopTokens tokens) {
    return Wrap(
      spacing: 8,
      runSpacing: 8,
      crossAxisAlignment: WrapCrossAlignment.center,
      children: <Widget>[
        BeadSelector<_TodoViewTab>(
          tokens: tokens,
          trackStyle: BeadTrackStyle.inset,
          thickness: 36,
          fontSize: 12.5,
          selected: _viewTab,
          onSelected: (v) => setState(() => _viewTab = v),
          options: <BeadOption<_TodoViewTab>>[
            BeadOption<_TodoViewTab>(
              value: _TodoViewTab.all,
              label: 'All (${widget.todoStore.allItems.length})',
            ),
            const BeadOption<_TodoViewTab>(
              value: _TodoViewTab.today,
              label: 'Today',
            ),
          ],
        ),
        Builder(
          builder: (anchorCtx) => GlassCapsule(
            tokens: tokens,
            label: _statusLabels[_statusFilter]!,
            icon: Icons.filter_list_rounded,
            trailingIcon: Icons.expand_more_rounded,
            height: 36,
            fontSize: 12.5,
            onPressed: () async {
              final v = await _pickFromMenu<_TodoStatusFilter>(
                anchorCtx,
                _statusLabels,
                _statusFilter,
              );
              if (v != null && mounted) setState(() => _statusFilter = v);
            },
          ),
        ),
        Builder(
          builder: (anchorCtx) => GlassCapsule(
            tokens: tokens,
            label: _sortLabels[_sortMode]!,
            icon: Icons.swap_vert_rounded,
            trailingIcon: Icons.expand_more_rounded,
            height: 36,
            fontSize: 12.5,
            onPressed: () async {
              final v = await _pickFromMenu<_TodoSortMode>(
                anchorCtx,
                _sortLabels,
                _sortMode,
              );
              if (v != null && mounted) setState(() => _sortMode = v);
            },
          ),
        ),
      ],
    );
  }

  Widget _buildDueBanner(SlopTokens tokens, int count) {
    return Container(
      padding: const EdgeInsets.fromLTRB(6, 6, 16, 6),
      decoration: BoxDecoration(
        color: tokens.error.withValues(alpha: 0.10),
        borderRadius: BorderRadius.circular(999),
        border: Border.all(color: tokens.error.withValues(alpha: 0.28)),
      ),
      child: Row(
        children: <Widget>[
          Container(
            width: 28,
            height: 28,
            decoration: BoxDecoration(
              color: tokens.error.withValues(alpha: 0.16),
              shape: BoxShape.circle,
            ),
            child: Icon(
              Icons.notifications_active_outlined,
              size: 15,
              color: tokens.error,
            ),
          ),
          const SizedBox(width: 10),
          Expanded(
            child: Text(
              '$count task${count == 1 ? '' : 's'} due for review',
              style: TextStyle(
                color: tokens.text,
                fontSize: 12.5,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
        ],
      ),
    );
  }

  /// Quick-add capsule: task text, urgent toggle and the accent add orb.
  Widget _buildQuickAdd(SlopTokens tokens) {
    return GlassSurface(
      tokens: tokens,
      blur: false,
      shadow: false,
      radius: 999,
      padding: const EdgeInsets.fromLTRB(18, 4, 4, 4),
      child: Row(
        children: <Widget>[
          Expanded(
            child: TextField(
              controller: _newTaskCtrl,
              onSubmitted: (_) => _submitNewTask(),
              cursorColor: tokens.accent,
              style: TextStyle(color: tokens.text, fontSize: 14),
              decoration: InputDecoration(
                hintText: 'Add a task...',
                hintStyle: TextStyle(color: tokens.textSubtle, fontSize: 14),
                border: InputBorder.none,
                enabledBorder: InputBorder.none,
                focusedBorder: InputBorder.none,
                isDense: true,
                contentPadding: const EdgeInsets.symmetric(vertical: 10),
              ),
            ),
          ),
          GlassOrb(
            tokens: tokens,
            icon: Icons.priority_high_rounded,
            tooltip: 'Mark urgent',
            size: GlassMetrics.orbMedium,
            variant: GlassOrbVariant.plain,
            active: _newUrgent,
            activeColor: tokens.error,
            iconColor: _newUrgent ? null : tokens.textMuted,
            onPressed: () => setState(() => _newUrgent = !_newUrgent),
          ),
          const SizedBox(width: 4),
          GlassOrb(
            tokens: tokens,
            icon: Icons.add_rounded,
            tooltip: 'Add task',
            size: GlassMetrics.orbMedium,
            variant: GlassOrbVariant.accent,
            onPressed: _submitNewTask,
          ),
        ],
      ),
    );
  }

  Widget _buildTemplateRow(SlopTokens tokens) {
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: <Widget>[
          Padding(
            padding: const EdgeInsets.only(left: 6, right: 4),
            child: Text(
              'Templates',
              style: TextStyle(
                color: tokens.textSubtle,
                fontSize: 12,
                fontWeight: FontWeight.w600,
              ),
            ),
          ),
          _templatePill(tokens, 'Exam prep', () => _insertTemplate('exam')),
          _templatePill(
            tokens,
            'Assignment',
            () => _insertTemplate('assignment'),
          ),
          _templatePill(
            tokens,
            'Lecture review',
            () => _insertTemplate('lecture'),
          ),
        ],
      ),
    );
  }

  Widget _templatePill(SlopTokens tokens, String label, VoidCallback onTap) {
    return Padding(
      padding: const EdgeInsets.only(left: 6),
      child: GlassCapsule(
        tokens: tokens,
        label: label,
        icon: Icons.add_rounded,
        height: 32,
        fontSize: 12,
        onPressed: onTap,
      ),
    );
  }

  Widget _buildTodoTile(SlopTokens tokens, SlopTodoItem item, int reorderIdx) {
    final isUrgent = item.urgent && !item.completed;
    final expanded = _expandedOptionsId == item.id;
    final editing = _editingId == item.id;
    final indent = reorderIdx >= 0 ? 58.0 : 34.0;

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.fromLTRB(8, 4, 6, 8),
      decoration: BoxDecoration(
        color: tokens.paper,
        borderRadius: BorderRadius.circular(24),
        border: Border.all(
          color: isUrgent
              ? tokens.error.withValues(alpha: 0.7)
              : tokens.glassBorder,
          width: isUrgent ? 1.5 : 1.0,
        ),
        boxShadow: <BoxShadow>[
          BoxShadow(
            color: tokens.glassShadow,
            blurRadius: 8,
            offset: const Offset(0, 2),
          ),
        ],
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              if (reorderIdx >= 0)
                ReorderableDragStartListener(
                  index: reorderIdx,
                  child: MouseRegion(
                    cursor: SystemMouseCursors.grab,
                    child: SizedBox(
                      width: 24,
                      height: 40,
                      child: Icon(
                        Icons.drag_indicator_rounded,
                        size: 16,
                        color: tokens.textSubtle,
                      ),
                    ),
                  ),
                ),
              _RoundCheck(
                tokens: tokens,
                checked: item.completed,
                size: 24,
                semanticLabel: item.title,
                onChanged: (val) => widget.todoStore.updateTodo(
                  item.id,
                  (t) => t.copyWith(completed: val),
                ),
              ),
              const SizedBox(width: 6),
              Expanded(
                child: editing
                    ? TextFormField(
                        initialValue: item.title,
                        autofocus: true,
                        cursorColor: tokens.accent,
                        style: TextStyle(color: tokens.text, fontSize: 14),
                        decoration: const InputDecoration(
                          isDense: true,
                          border: InputBorder.none,
                          enabledBorder: InputBorder.none,
                          focusedBorder: InputBorder.none,
                        ),
                        onFieldSubmitted: (val) {
                          if (val.trim().isNotEmpty) {
                            widget.todoStore.updateTodo(
                              item.id,
                              (t) => t.copyWith(title: val.trim()),
                            );
                          }
                          setState(() => _editingId = null);
                        },
                      )
                    : GestureDetector(
                        behavior: HitTestBehavior.opaque,
                        onTap: () => setState(() => _editingId = item.id),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 8),
                          child: Text(
                            item.title,
                            style: TextStyle(
                              color: item.completed
                                  ? tokens.textSubtle
                                  : tokens.text,
                              fontSize: 14,
                              fontWeight: FontWeight.w500,
                              decoration: item.completed
                                  ? TextDecoration.lineThrough
                                  : TextDecoration.none,
                            ),
                          ),
                        ),
                      ),
              ),
              if (isUrgent)
                Padding(
                  padding: const EdgeInsets.only(right: 2),
                  child: Icon(
                    Icons.priority_high_rounded,
                    size: 16,
                    color: tokens.error,
                  ),
                ),
              GlassOrb(
                tokens: tokens,
                icon: expanded ? Icons.expand_less_rounded : Icons.tune_rounded,
                tooltip: expanded ? 'Hide task options' : 'Task options',
                size: GlassMetrics.orbSmall,
                variant: GlassOrbVariant.plain,
                active: expanded,
                activeStyle: GlassOrbActiveStyle.tint,
                iconColor: expanded ? null : tokens.textMuted,
                onPressed: () => setState(
                  () => _expandedOptionsId = expanded ? null : item.id,
                ),
              ),
              GlassOrb(
                tokens: tokens,
                icon: Icons.delete_outline_rounded,
                tooltip: 'Delete task',
                size: GlassMetrics.orbSmall,
                variant: GlassOrbVariant.plain,
                iconColor: tokens.textSubtle,
                onPressed: () => widget.todoStore.deleteTodo(item.id),
              ),
            ],
          ),
          // Notes indented under the task.
          if (item.notes.trim().isNotEmpty)
            Padding(
              padding: EdgeInsets.only(left: indent + 2, right: 12, bottom: 4),
              child: Text(
                item.notes,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12.5,
                  height: 1.35,
                ),
              ),
            ),
          // Subtasks indented under the task.
          for (final sub in item.subtasks)
            Padding(
              padding: EdgeInsets.only(left: indent - 8),
              child: Row(
                children: <Widget>[
                  _RoundCheck(
                    tokens: tokens,
                    checked: sub.completed,
                    size: 20,
                    semanticLabel: sub.title,
                    onChanged: (_) =>
                        widget.todoStore.toggleSubtask(item.id, sub.id),
                  ),
                  const SizedBox(width: 4),
                  Expanded(
                    child: Text(
                      sub.title,
                      style: TextStyle(
                        color: sub.completed
                            ? tokens.textSubtle
                            : tokens.textMuted,
                        fontSize: 13,
                        decoration: sub.completed
                            ? TextDecoration.lineThrough
                            : TextDecoration.none,
                      ),
                    ),
                  ),
                ],
              ),
            ),
          if (expanded)
            Padding(
              padding: EdgeInsets.only(left: indent, top: 6),
              child: Wrap(
                spacing: 6,
                runSpacing: 6,
                children: <Widget>[
                  GlassCapsule(
                    tokens: tokens,
                    label: item.urgent ? 'Urgent' : 'Mark urgent',
                    icon: Icons.priority_high_rounded,
                    iconColor: item.urgent ? null : tokens.error,
                    height: 32,
                    fontSize: 12,
                    variant: item.urgent
                        ? GlassCapsuleVariant.danger
                        : GlassCapsuleVariant.secondary,
                    onPressed: () => widget.todoStore.updateTodo(
                      item.id,
                      (t) => t.copyWith(urgent: !t.urgent),
                    ),
                  ),
                  GlassCapsule(
                    tokens: tokens,
                    label: item.dueDateIso != null
                        ? 'Due ${item.dueDateIso}'
                        : 'Set due today',
                    icon: Icons.event_outlined,
                    height: 32,
                    fontSize: 12,
                    selected: item.dueDateIso != null,
                    onPressed: () {
                      final iso = _todayIso();
                      widget.todoStore.updateTodo(
                        item.id,
                        (t) => t.copyWith(
                          dueDateIso: t.dueDateIso == null ? iso : null,
                          clearDueDate: t.dueDateIso != null,
                        ),
                      );
                    },
                  ),
                  GlassCapsule(
                    tokens: tokens,
                    label: 'Add subtask',
                    icon: Icons.add_rounded,
                    height: 32,
                    fontSize: 12,
                    onPressed: () => _promptSubtask(item.id),
                  ),
                ],
              ),
            ),
        ],
      ),
    );
  }

  Future<void> _promptSubtask(String todoId) async {
    final res = await showDialog<String>(
      context: context,
      barrierColor: widget.tokens.backdrop,
      builder: (ctx) => _AddSubtaskDialog(tokens: widget.tokens),
    );
    if (res != null && res.trim().isNotEmpty) {
      await widget.todoStore.addSubtask(todoId, res);
    }
  }
}

/// Circular checkbox: an empty ring, or an ink-blue disc with a check.
class _RoundCheck extends StatelessWidget {
  const _RoundCheck({
    required this.tokens,
    required this.checked,
    required this.onChanged,
    this.size = 24,
    this.semanticLabel,
  });

  final SlopTokens tokens;
  final bool checked;
  final ValueChanged<bool> onChanged;
  final double size;
  final String? semanticLabel;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      checked: checked,
      child: GlassPressable(
        semanticLabel: semanticLabel,
        onPressed: () => onChanged(!checked),
        builder: (context, state) => SizedBox(
          width: 40,
          height: 40,
          child: Center(
            child: AnimatedContainer(
              duration: GlassMetrics.motion(context, GlassMetrics.press),
              width: size,
              height: size,
              decoration: BoxDecoration(
                shape: BoxShape.circle,
                color: checked ? tokens.accent : Colors.transparent,
                border: Border.all(
                  color: checked || state.hovered || state.focused
                      ? tokens.accent
                      : tokens.glassBorderStrong,
                  width: 1.8,
                ),
              ),
              child: checked
                  ? Icon(
                      Icons.check_rounded,
                      size: size * 0.66,
                      color: tokens.accentFg,
                    )
                  : null,
            ),
          ),
        ),
      ),
    );
  }
}

/// One option row in a glass popover menu.
class _MenuRow extends StatelessWidget {
  const _MenuRow({
    required this.tokens,
    required this.label,
    required this.selected,
    required this.onPressed,
  });

  final SlopTokens tokens;
  final String label;
  final bool selected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return GlassPressable(
      selected: selected,
      onPressed: onPressed,
      builder: (context, state) => Container(
        constraints: const BoxConstraints(minHeight: 40),
        padding: const EdgeInsets.symmetric(horizontal: 14, vertical: 8),
        decoration: BoxDecoration(
          color: selected
              ? tokens.accentSoft
              : (state.hovered || state.focused
                  ? tokens.surfaceSoftHover
                  : Colors.transparent),
          borderRadius: BorderRadius.circular(999),
        ),
        child: Row(
          children: <Widget>[
            Expanded(
              child: Text(
                label,
                style: TextStyle(
                  color: selected ? tokens.accent : tokens.text,
                  fontSize: 13,
                  fontWeight: selected ? FontWeight.w600 : FontWeight.w500,
                ),
              ),
            ),
            if (selected)
              Icon(Icons.check_rounded, size: 16, color: tokens.accent),
          ],
        ),
      ),
    );
  }
}

class _AddSubtaskDialog extends StatefulWidget {
  const _AddSubtaskDialog({required this.tokens});

  final SlopTokens tokens;

  @override
  State<_AddSubtaskDialog> createState() => _AddSubtaskDialogState();
}

class _AddSubtaskDialogState extends State<_AddSubtaskDialog> {
  final TextEditingController _ctrl = TextEditingController();

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final tokens = widget.tokens;
    return SlopGlassModal(
      tokens: tokens,
      maxWidth: 420,
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Add subtask',
            style: TextStyle(
              color: tokens.text,
              fontSize: 22,
              fontWeight: FontWeight.w500,
              fontFamily: tokens.serifFamily,
            ),
          ),
          const SizedBox(height: 16),
          SlopGlassTextField(
            tokens: tokens,
            controller: _ctrl,
            autofocus: true,
            hintText: 'Subtask',
            onSubmitted: (v) => Navigator.pop(context, v),
          ),
          const SizedBox(height: 18),
          Wrap(
            alignment: WrapAlignment.end,
            spacing: 10,
            runSpacing: 8,
            children: <Widget>[
              GlassCapsule(
                tokens: tokens,
                label: 'Cancel',
                onPressed: () => Navigator.pop(context),
              ),
              GlassCapsule(
                tokens: tokens,
                label: 'Add',
                icon: Icons.add_rounded,
                variant: GlassCapsuleVariant.primary,
                onPressed: () => Navigator.pop(context, _ctrl.text),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
