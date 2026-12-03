import 'dart:async';

import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/settings_store.dart';
import '../services/todo_store.dart';
import '../theme/slop_theme.dart';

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
          insetPadding: const EdgeInsets.symmetric(horizontal: 16, vertical: 24),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 620, maxHeight: 720),
            child: SlopGlassCard(
              tokens: tokens,
              strong: true,
              borderRadius: 28,
              padding: const EdgeInsets.all(18),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Icon(
                        Icons.check_circle_outline,
                        color: tokens.accent,
                        size: 20,
                      ),
                      const SizedBox(width: 8),
                      Flexible(
                        child: Text(
                          'To-Do List',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: TextStyle(
                            color: tokens.text,
                            fontSize: 20,
                            fontWeight: FontWeight.w600,
                            fontFamily: tokens.serifFamily,
                          ),
                        ),
                      ),
                      const SizedBox(width: 8),
                      Container(
                        padding: const EdgeInsets.symmetric(
                          horizontal: 8,
                          vertical: 2,
                        ),
                        decoration: BoxDecoration(
                          color: tokens.accentSoft,
                          borderRadius: BorderRadius.circular(999),
                        ),
                        child: Text(
                          '${open.length} open',
                          style: TextStyle(
                            color: tokens.accent,
                            fontSize: 11,
                            fontWeight: FontWeight.w700,
                          ),
                        ),
                      ),
                      const Spacer(),
                      SlopOrbButton(
                        tokens: tokens,
                        icon: Icons.search,
                        tooltip: 'Search tasks',
                        size: 32,
                        active: _searchOpen,
                        onTap: () => setState(() {
                          _searchOpen = !_searchOpen;
                          if (!_searchOpen) {
                            _searchCtrl.clear();
                            _searchQuery = '';
                          }
                        }),
                      ),
                      const SizedBox(width: 6),
                      SlopOrbButton(
                        tokens: tokens,
                        icon: Icons.refresh,
                        tooltip: 'Sync SlopCards tasks',
                        size: 32,
                        onTap: widget.todoStore.syncing
                            ? null
                            : () => unawaited(_syncSlopcards()),
                      ),
                      const SizedBox(width: 6),
                      SlopOrbButton(
                        tokens: tokens,
                        icon: Icons.close,
                        tooltip: 'Close',
                        size: 32,
                        onTap: () => Navigator.of(context).pop(),
                      ),
                    ],
                  ),
                  const SizedBox(height: 10),

                  // View tabs + Status + Sort bar
                  Wrap(
                    spacing: 8,
                    runSpacing: 8,
                    crossAxisAlignment: WrapCrossAlignment.center,
                    children: <Widget>[
                      SlopLiquidSegmentedRow<_TodoViewTab>(
                        tokens: tokens,
                        compact: true,
                        options: <SlopLiquidOption<_TodoViewTab>>[
                          SlopLiquidOption<_TodoViewTab>(
                            value: _TodoViewTab.all,
                            label: 'All (${widget.todoStore.allItems.length})',
                          ),
                          const SlopLiquidOption<_TodoViewTab>(
                            value: _TodoViewTab.today,
                            label: 'Today',
                          ),
                        ],
                        selectedValue: _viewTab,
                        onSelected: (v) => setState(() => _viewTab = v),
                      ),
                      SlopGlassPill(
                        tokens: tokens,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 1,
                        ),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<_TodoStatusFilter>(
                            value: _statusFilter,
                            isDense: true,
                            dropdownColor: tokens.glassStrong,
                            style: TextStyle(color: tokens.text, fontSize: 11.5),
                            items: const <DropdownMenuItem<_TodoStatusFilter>>[
                              DropdownMenuItem(
                                value: _TodoStatusFilter.open,
                                child: Text('Status: Open'),
                              ),
                              DropdownMenuItem(
                                value: _TodoStatusFilter.overdue,
                                child: Text('Status: Overdue'),
                              ),
                              DropdownMenuItem(
                                value: _TodoStatusFilter.done,
                                child: Text('Status: Done'),
                              ),
                              DropdownMenuItem(
                                value: _TodoStatusFilter.all,
                                child: Text('Status: All'),
                              ),
                            ],
                            onChanged: (v) {
                              if (v != null) setState(() => _statusFilter = v);
                            },
                          ),
                        ),
                      ),
                      SlopGlassPill(
                        tokens: tokens,
                        padding: const EdgeInsets.symmetric(
                          horizontal: 10,
                          vertical: 1,
                        ),
                        child: DropdownButtonHideUnderline(
                          child: DropdownButton<_TodoSortMode>(
                            value: _sortMode,
                            isDense: true,
                            dropdownColor: tokens.glassStrong,
                            style: TextStyle(color: tokens.text, fontSize: 11.5),
                            items: const <DropdownMenuItem<_TodoSortMode>>[
                              DropdownMenuItem(
                                value: _TodoSortMode.manual,
                                child: Text('Sort: Manual'),
                              ),
                              DropdownMenuItem(
                                value: _TodoSortMode.due,
                                child: Text('Sort: Due'),
                              ),
                              DropdownMenuItem(
                                value: _TodoSortMode.priority,
                                child: Text('Sort: Priority'),
                              ),
                            ],
                            onChanged: (v) {
                              if (v != null) setState(() => _sortMode = v);
                            },
                          ),
                        ),
                      ),
                    ],
                  ),

                  if (_searchOpen) ...<Widget>[
                    const SizedBox(height: 10),
                    SlopGlassTextField(
                      tokens: tokens,
                      controller: _searchCtrl,
                      autofocus: true,
                      hintText: 'Filter tasks...',
                      onChanged: (v) => setState(() => _searchQuery = v),
                    ),
                  ],

                  if (_syncNotice != null) ...<Widget>[
                    const SizedBox(height: 8),
                    Text(
                      _syncNotice!,
                      style: TextStyle(color: tokens.accent, fontSize: 11.5),
                    ),
                  ],

                  // Review notification banner ONLY for tasks with an explicit due date.
                  if (dueItems.isNotEmpty) ...<Widget>[
                    const SizedBox(height: 10),
                    Container(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 12,
                        vertical: 8,
                      ),
                      decoration: BoxDecoration(
                        color: widget.tokens.error.withValues(alpha: 0.14),
                        borderRadius: BorderRadius.circular(12),
                        border: Border.all(
                          color: widget.tokens.error.withValues(alpha: 0.5),
                        ),
                      ),
                      child: Row(
                        children: <Widget>[
                          Icon(
                            Icons.notifications_active_outlined,
                            size: 16,
                            color: widget.tokens.error,
                          ),
                          const SizedBox(width: 8),
                          Expanded(
                            child: Text(
                              '${dueItems.length} task${dueItems.length == 1 ? '' : 's'} due for review',
                              style: TextStyle(
                                color: tokens.text,
                                fontSize: 12,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                          ),
                        ],
                      ),
                    ),
                  ],
                  const SizedBox(height: 12),

                  // Quick Add bar
                  Row(
                    children: <Widget>[
                      Expanded(
                        child: TextField(
                          controller: _newTaskCtrl,
                          onSubmitted: (_) => _submitNewTask(),
                          style: TextStyle(color: tokens.text, fontSize: 13.5),
                          decoration: InputDecoration(
                            hintText: 'Add a task...',
                            hintStyle: TextStyle(color: tokens.textSubtle),
                            filled: true,
                            fillColor: tokens.surfaceRaised,
                            isDense: true,
                            border: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(999),
                              borderSide: BorderSide(color: tokens.glassBorder),
                            ),
                            enabledBorder: OutlineInputBorder(
                              borderRadius: BorderRadius.circular(999),
                              borderSide: BorderSide(color: tokens.glassBorder),
                            ),
                          ),
                        ),
                      ),
                      const SizedBox(width: 6),
                      IconButton(
                        tooltip: 'Mark urgent',
                        icon: Icon(
                          Icons.priority_high,
                          size: 18,
                          color: _newUrgent ? tokens.error : tokens.textMuted,
                        ),
                        onPressed: () =>
                            setState(() => _newUrgent = !_newUrgent),
                      ),
                      SlopOrbButton(
                        tokens: tokens,
                        icon: Icons.add,
                        size: 36,
                        active: true,
                        onTap: _submitNewTask,
                      ),
                    ],
                  ),
                  const SizedBox(height: 8),
                  SingleChildScrollView(
                    scrollDirection: Axis.horizontal,
                    child: Row(
                      children: <Widget>[
                        Text(
                          'Templates:',
                          style: TextStyle(
                            color: tokens.textSubtle,
                            fontSize: 11,
                            fontWeight: FontWeight.w600,
                          ),
                        ),
                        const SizedBox(width: 6),
                        _templatePill(
                          tokens,
                          'Exam Prep',
                          () => _insertTemplate('exam'),
                        ),
                        const SizedBox(width: 6),
                        _templatePill(
                          tokens,
                          'Assignment',
                          () => _insertTemplate('assignment'),
                        ),
                        const SizedBox(width: 6),
                        _templatePill(
                          tokens,
                          'Lecture Review',
                          () => _insertTemplate('lecture'),
                        ),
                      ],
                    ),
                  ),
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
                            onReorderItem: (oldIdx, newIdx) {
                              widget.todoStore.reorderOpen(oldIdx, newIdx);
                            },
                            itemBuilder: (context, idx) {
                              final item = open[idx];
                              return AnimatedSize(
                                key: ValueKey<String>(item.id),
                                duration: const Duration(milliseconds: 220),
                                curve: Curves.easeOutCubic,
                                child: _buildTodoTile(tokens, item, idx),
                              );
                            },
                          )
                        else if (filtered.isEmpty)
                          Padding(
                            padding: const EdgeInsets.symmetric(vertical: 28),
                            child: Center(
                              child: Text(
                                'No matching tasks.',
                                style: TextStyle(
                                  color: tokens.textSubtle,
                                  fontSize: 13,
                                ),
                              ),
                            ),
                          )
                        else
                          for (final item in filtered)
                            _buildTodoTile(tokens, item, -1),
                        if (_statusFilter == _TodoStatusFilter.open &&
                            completed.isNotEmpty) ...<Widget>[
                          const SizedBox(height: 10),
                          InkWell(
                            borderRadius: BorderRadius.circular(10),
                            onTap: () => setState(
                              () => _showCompleted = !_showCompleted,
                            ),
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: 6,
                                vertical: 6,
                              ),
                              child: Row(
                                children: <Widget>[
                                  Icon(
                                    _showCompleted
                                        ? Icons.expand_less
                                        : Icons.expand_more,
                                    size: 18,
                                    color: tokens.textMuted,
                                  ),
                                  const SizedBox(width: 6),
                                  Text(
                                    'Completed (${completed.length})',
                                    style: TextStyle(
                                      color: tokens.textMuted,
                                      fontSize: 12,
                                      fontWeight: FontWeight.w600,
                                    ),
                                  ),
                                ],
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

  Widget _templatePill(SlopTokens tokens, String label, VoidCallback onTap) {
    return GestureDetector(
      onTap: onTap,
      child: Container(
        padding: const EdgeInsets.symmetric(horizontal: 9, vertical: 4),
        decoration: BoxDecoration(
          color: tokens.surfaceSoft,
          borderRadius: BorderRadius.circular(999),
          border: Border.all(color: tokens.glassBorder),
        ),
        child: Text(
          '+ $label',
          style: TextStyle(
            color: tokens.textMuted,
            fontSize: 10.5,
            fontWeight: FontWeight.w600,
          ),
        ),
      ),
    );
  }

  Widget _buildTodoTile(SlopTokens tokens, SlopTodoItem item, int reorderIdx) {
    final isUrgent = item.urgent && !item.completed;
    final expanded = _expandedOptionsId == item.id;
    final editing = _editingId == item.id;

    return Container(
      margin: const EdgeInsets.only(bottom: 8),
      padding: const EdgeInsets.all(10),
      decoration: BoxDecoration(
        color: tokens.surface,
        borderRadius: BorderRadius.circular(14),
        border: Border.all(
          color: isUrgent ? tokens.error : tokens.glassBorder,
          width: isUrgent ? 1.6 : 1.0,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.start,
        children: <Widget>[
          Row(
            children: <Widget>[
              if (reorderIdx >= 0)
                ReorderableDragStartListener(
                  index: reorderIdx,
                  child: Padding(
                    padding: const EdgeInsets.only(right: 6),
                    child: Icon(
                      Icons.drag_indicator,
                      size: 16,
                      color: tokens.textSubtle,
                    ),
                  ),
                ),
              Checkbox(
                value: item.completed,
                activeColor: tokens.accent,
                onChanged: (val) => widget.todoStore.updateTodo(
                  item.id,
                  (t) => t.copyWith(completed: val ?? !t.completed),
                ),
              ),
              Expanded(
                child: editing
                    ? TextFormField(
                        initialValue: item.title,
                        autofocus: true,
                        style: TextStyle(color: tokens.text, fontSize: 13.5),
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
                        onTap: () => setState(() => _editingId = item.id),
                        child: Text(
                          item.title,
                          style: TextStyle(
                            color: item.completed
                                ? tokens.textSubtle
                                : tokens.text,
                            fontSize: 13.5,
                            fontWeight: FontWeight.w500,
                            decoration: item.completed
                                ? TextDecoration.lineThrough
                                : TextDecoration.none,
                          ),
                        ),
                      ),
              ),
              IconButton(
                visualDensity: VisualDensity.compact,
                icon: Icon(
                  expanded ? Icons.expand_less : Icons.tune,
                  size: 16,
                  color: tokens.textMuted,
                ),
                onPressed: () => setState(
                  () => _expandedOptionsId = expanded ? null : item.id,
                ),
              ),
              IconButton(
                visualDensity: VisualDensity.compact,
                icon: Icon(
                  Icons.delete_outline,
                  size: 16,
                  color: tokens.textSubtle,
                ),
                onPressed: () => widget.todoStore.deleteTodo(item.id),
              ),
            ],
          ),
          // Indented notes under task
          if (item.notes.trim().isNotEmpty)
            Padding(
              padding: const EdgeInsets.only(left: 42, bottom: 4),
              child: Text(
                item.notes,
                style: TextStyle(
                  color: tokens.textMuted,
                  fontSize: 12,
                  height: 1.35,
                ),
              ),
            ),
          // Subtasks indented under task
          for (final sub in item.subtasks)
            Padding(
              padding: const EdgeInsets.only(left: 34),
              child: Row(
                children: <Widget>[
                  Checkbox(
                    value: sub.completed,
                    visualDensity: VisualDensity.compact,
                    activeColor: tokens.accent,
                    onChanged: (_) =>
                        widget.todoStore.toggleSubtask(item.id, sub.id),
                  ),
                  Expanded(
                    child: Text(
                      sub.title,
                      style: TextStyle(
                        color: sub.completed
                            ? tokens.textSubtle
                            : tokens.textMuted,
                        fontSize: 12.5,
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
              padding: const EdgeInsets.only(left: 34, top: 6),
              child: Wrap(
                spacing: 8,
                runSpacing: 6,
                children: <Widget>[
                  ActionChip(
                    label: Text(
                      item.urgent ? 'Urgent: ON' : 'Mark Urgent',
                      style: TextStyle(color: tokens.text, fontSize: 11),
                    ),
                    backgroundColor: item.urgent
                        ? const Color(0x33EF4444)
                        : tokens.surfaceRaised,
                    onPressed: () => widget.todoStore.updateTodo(
                      item.id,
                      (t) => t.copyWith(urgent: !t.urgent),
                    ),
                  ),
                  ActionChip(
                    label: Text(
                      item.dueDateIso != null
                          ? 'Due: ${item.dueDateIso}'
                          : 'Set Due Today',
                      style: TextStyle(color: tokens.text, fontSize: 11),
                    ),
                    backgroundColor: tokens.surfaceRaised,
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
                  ActionChip(
                    label: Text(
                      '+ Subtask',
                      style: TextStyle(color: tokens.text, fontSize: 11),
                    ),
                    backgroundColor: tokens.surfaceRaised,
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
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: <Widget>[
          Text(
            'Add Subtask',
            style: TextStyle(
              color: tokens.text,
              fontSize: 17,
              fontWeight: FontWeight.w700,
            ),
          ),
          const SizedBox(height: 16),
          SlopGlassTextField(
            tokens: tokens,
            controller: _ctrl,
            autofocus: true,
            onSubmitted: (v) => Navigator.pop(context, v),
          ),
          const SizedBox(height: 18),
          Row(
            mainAxisAlignment: MainAxisAlignment.end,
            children: <Widget>[
              SlopGlassButton(
                tokens: tokens,
                label: 'Cancel',
                onPressed: () => Navigator.pop(context),
              ),
              const SizedBox(width: 10),
              SlopGlassButton(
                tokens: tokens,
                label: 'Add',
                primary: true,
                onPressed: () => Navigator.pop(context, _ctrl.text),
              ),
            ],
          ),
        ],
      ),
    );
  }
}
