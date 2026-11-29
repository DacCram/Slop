import 'package:material_ui/material_ui.dart';

import '../models/workspace.dart';
import '../services/todo_store.dart';
import '../theme/slop_theme.dart';

Future<void> showSlopcardsTodoOverlay({
  required BuildContext context,
  required SlopTokens tokens,
  required TodoStore todoStore,
}) {
  return showDialog<void>(
    context: context,
    barrierColor: tokens.backdrop,
    builder: (ctx) => _SlopcardsTodoOverlay(
      tokens: tokens,
      todoStore: todoStore,
    ),
  );
}

class _SlopcardsTodoOverlay extends StatefulWidget {
  const _SlopcardsTodoOverlay({
    required this.tokens,
    required this.todoStore,
  });

  final SlopTokens tokens;
  final TodoStore todoStore;

  @override
  State<_SlopcardsTodoOverlay> createState() => _SlopcardsTodoOverlayState();
}

class _SlopcardsTodoOverlayState extends State<_SlopcardsTodoOverlay> {
  final TextEditingController _newTaskCtrl = TextEditingController();
  bool _newUrgent = false;
  String? _newDueDate;
  bool _showCompleted = false;
  String? _editingId;
  String? _expandedOptionsId;

  @override
  void dispose() {
    _newTaskCtrl.dispose();
    super.dispose();
  }

  Future<void> _submitNewTask() async {
    final text = _newTaskCtrl.text.trim();
    if (text.isEmpty) return;
    _newTaskCtrl.clear();
    final created = await widget.todoStore.addTodo(
      text,
      urgent: _newUrgent,
      dueDateIso: _newDueDate,
    );
    setState(() {
      _newUrgent = false;
      _newDueDate = null;
      _expandedOptionsId = created.id;
    });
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

        return Dialog(
          backgroundColor: Colors.transparent,
          insetPadding: const EdgeInsets.symmetric(horizontal: 18, vertical: 28),
          child: ConstrainedBox(
            constraints: const BoxConstraints(maxWidth: 540, maxHeight: 680),
            child: SlopGlassCard(
              tokens: tokens,
              strong: true,
              borderRadius: 22,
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
                      Text(
                        'Slopcards To-dos',
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 18,
                          fontWeight: FontWeight.w700,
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
                        icon: Icons.close,
                        size: 32,
                        onTap: () => Navigator.of(context).pop(),
                      ),
                    ],
                  ),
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
                  const SizedBox(height: 12),
                  Expanded(
                    child: ListView(
                      children: <Widget>[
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
                        ),
                        if (completed.isNotEmpty) ...<Widget>[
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
                      final now = DateTime.now();
                      final iso =
                          '${now.year}-${now.month.toString().padLeft(2, '0')}-${now.day.toString().padLeft(2, '0')}';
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
    final ctrl = TextEditingController();
    final res = await showDialog<String>(
      context: context,
      builder: (ctx) => SlopGlassModal(
        tokens: widget.tokens,
        child: Column(
          mainAxisSize: MainAxisSize.min,
          crossAxisAlignment: CrossAxisAlignment.stretch,
          children: <Widget>[
            Text(
              'Add Subtask',
              style: TextStyle(
                color: widget.tokens.text,
                fontSize: 17,
                fontWeight: FontWeight.w700,
              ),
            ),
            const SizedBox(height: 16),
            SlopGlassTextField(
              tokens: widget.tokens,
              controller: ctrl,
              autofocus: true,
            ),
            const SizedBox(height: 18),
            Row(
              mainAxisAlignment: MainAxisAlignment.end,
              children: <Widget>[
                SlopGlassButton(
                  tokens: widget.tokens,
                  label: 'Cancel',
                  onPressed: () => Navigator.pop(ctx),
                ),
                const SizedBox(width: 10),
                SlopGlassButton(
                  tokens: widget.tokens,
                  label: 'Add',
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
    if (res != null && res.trim().isNotEmpty) {
      await widget.todoStore.addSubtask(todoId, res);
    }
  }
}
