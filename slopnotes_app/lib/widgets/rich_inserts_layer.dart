import 'dart:typed_data';

import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';
import 'glass/glass.dart';

/// Website `PageImageItem` / `NoteTableItem` / `PageTagItem` live in
/// `page.webExtra` (`images`, `tables`, `tags`) so they round-trip through
/// sync unchanged. These helpers read them defensively.
List<Map<String, Object?>> pageExtraList(
  Map<String, Object?>? extra,
  String key,
) {
  final raw = extra?[key];
  if (raw is! List) return const <Map<String, Object?>>[];
  return <Map<String, Object?>>[
    for (final item in raw)
      if (item is Map) Map<String, Object?>.from(item),
  ];
}

double _num(Object? v, [double fallback = 0]) =>
    v is num ? v.toDouble() : (double.tryParse('$v') ?? fallback);

List<List<String>> tableRows(Map<String, Object?> tbl) => <List<String>>[
      for (final r in tbl['rows'] as List? ?? const <Object?>[])
        <String>[for (final c in (r is List ? r : const <Object?>[])) '${c ?? ''}'],
    ];

/// World-space bounds used to keep ink from starting on a table or tag pin
/// (website `data-no-canvas-touch`).
List<Rect> richInsertBlockingRects(Map<String, Object?>? extra) {
  final rects = <Rect>[];
  for (final tbl in pageExtraList(extra, 'tables')) {
    final rows = tableRows(tbl).length;
    rects.add(
      Rect.fromLTWH(
        _num(tbl['x']),
        _num(tbl['y']),
        _num(tbl['width'], 440),
        rows * 31.0 + 30.0,
      ),
    );
  }
  for (final tag in pageExtraList(extra, 'tags')) {
    final text = '${tag['kind'] ?? ''}${tag['label'] ?? ''}';
    rects.add(
      Rect.fromLTWH(
        _num(tag['x']),
        _num(tag['y']),
        48.0 + text.length * 7.0,
        26,
      ),
    );
  }
  return rects;
}

/// Static pictures (website: `<img>` at z-[5], below shapes).
class PageImagesLayer extends StatefulWidget {
  const PageImagesLayer({
    super.key,
    required this.images,
    required this.loadBlob,
  });

  final List<Map<String, Object?>> images;
  final Future<Uint8List?> Function(String blobId)? loadBlob;

  @override
  State<PageImagesLayer> createState() => _PageImagesLayerState();
}

class _PageImagesLayerState extends State<PageImagesLayer> {
  final Map<String, Uint8List?> _bytes = <String, Uint8List?>{};
  final Set<String> _loading = <String>{};

  void _ensure(String blobId) {
    if (_bytes.containsKey(blobId) || _loading.contains(blobId)) return;
    final loader = widget.loadBlob;
    if (loader == null) return;
    _loading.add(blobId);
    loader(blobId).then((b) {
      if (!mounted) return;
      setState(() {
        _loading.remove(blobId);
        _bytes[blobId] = b;
      });
    });
  }

  @override
  Widget build(BuildContext context) {
    final children = <Widget>[];
    for (final img in widget.images) {
      final blobId = img['blobId']?.toString() ?? '';
      if (blobId.isEmpty) continue;
      _ensure(blobId);
      final bytes = _bytes[blobId];
      if (bytes == null || bytes.isEmpty) continue;
      children.add(
        Positioned(
          left: _num(img['x']),
          top: _num(img['y']),
          width: _num(img['width'], 240),
          height: _num(img['height'], 180),
          child: IgnorePointer(
            child: Container(
              decoration: BoxDecoration(
                borderRadius: BorderRadius.circular(4),
                border: Border.all(color: Colors.white.withValues(alpha: 0.1)),
                boxShadow: const <BoxShadow>[
                  BoxShadow(
                    color: Color(0x1F000000),
                    blurRadius: 3,
                    offset: Offset(0, 1),
                  ),
                ],
              ),
              child: ClipRRect(
                borderRadius: BorderRadius.circular(4),
                child: Image.memory(
                  bytes,
                  fit: BoxFit.contain,
                  gaplessPlayback: true,
                  semanticLabel: img['fileName']?.toString(),
                ),
              ),
            ),
          ),
        ),
      );
    }
    if (children.isEmpty) return const SizedBox.shrink();
    return Positioned.fill(child: Stack(clipBehavior: Clip.none, children: children));
  }
}

/// Editable comparison tables and tag pins (website z-30, above ink).
class PageTablesTagsLayer extends StatelessWidget {
  const PageTablesTagsLayer({
    super.key,
    required this.tables,
    required this.tags,
    required this.darkPaper,
    required this.tokens,
    required this.onTablesChanged,
    required this.onTagsChanged,
  });

  final List<Map<String, Object?>> tables;
  final List<Map<String, Object?>> tags;
  final bool darkPaper;
  final SlopTokens tokens;
  final ValueChanged<List<Map<String, Object?>>> onTablesChanged;
  final ValueChanged<List<Map<String, Object?>>> onTagsChanged;

  void _updateTable(String id, Map<String, Object?> Function(Map<String, Object?>) fn) {
    onTablesChanged(<Map<String, Object?>>[
      for (final t in tables) if (t['id'] == id) fn(t) else t,
    ]);
  }

  @override
  Widget build(BuildContext context) {
    if (tables.isEmpty && tags.isEmpty) return const SizedBox.shrink();
    return Positioned.fill(
      child: Stack(
        clipBehavior: Clip.none,
        children: <Widget>[
          for (final tbl in tables)
            Positioned(
              key: ValueKey<String>('tbl_${tbl['id']}'),
              left: _num(tbl['x']),
              top: _num(tbl['y']),
              width: _num(tbl['width'], 440),
              child: _NoteTable(
                rows: tableRows(tbl),
                darkPaper: darkPaper,
                tokens: tokens,
                onCellChanged: (r, c, v) => _updateTable(
                  tbl['id'].toString(),
                  (t) {
                    final rows = tableRows(t);
                    if (r < rows.length && c < rows[r].length) rows[r][c] = v;
                    return <String, Object?>{...t, 'rows': rows};
                  },
                ),
                onAddRow: () => _updateTable(tbl['id'].toString(), (t) {
                  final rows = tableRows(t);
                  final cols = rows.isEmpty ? 3 : rows.first.length;
                  return <String, Object?>{
                    ...t,
                    'rows': <List<String>>[...rows, List<String>.filled(cols, '')],
                  };
                }),
                onRemove: () => onTablesChanged(<Map<String, Object?>>[
                  for (final t in tables)
                    if (t['id'] != tbl['id']) t,
                ]),
              ),
            ),
          for (final tag in tags)
            Positioned(
              key: ValueKey<String>('tag_${tag['id']}'),
              left: _num(tag['x']),
              top: _num(tag['y']),
              child: _TagPin(
                tag: tag,
                tokens: tokens,
                onToggle: () => onTagsChanged(<Map<String, Object?>>[
                  for (final t in tags)
                    if (t['id'] == tag['id'])
                      <String, Object?>{...t, 'done': t['done'] != true}
                    else
                      t,
                ]),
              ),
            ),
        ],
      ),
    );
  }
}

/// Tag pin: a small glass capsule with a circular status dot (ink-blue dot,
/// or a check orb once done) and the sentence-case tag kind + label.
class _TagPin extends StatelessWidget {
  const _TagPin({required this.tag, required this.tokens, required this.onToggle});

  final Map<String, Object?> tag;
  final SlopTokens tokens;
  final VoidCallback onToggle;

  static String _sentence(String raw) {
    final t = raw.trim();
    if (t.isEmpty) return t;
    return t[0].toUpperCase() + t.substring(1).toLowerCase();
  }

  @override
  Widget build(BuildContext context) {
    final done = tag['done'] == true;
    final kind = _sentence('${tag['kind'] ?? 'custom'}');
    return GlassPressable(
      tooltip: done ? 'Mark tag as open' : 'Mark tag as done',
      selected: done,
      onPressed: onToggle,
      builder: (context, state) => Opacity(
        opacity: done ? 0.6 : 1,
        child: GlassSurface(
          tokens: tokens,
          strong: true,
          blur: false,
          radius: GlassMetrics.capsuleRadius,
          borderColor: state.focused ? tokens.accent : null,
          padding: const EdgeInsets.fromLTRB(5, 3, 12, 3),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Container(
                width: 16,
                height: 16,
                alignment: Alignment.center,
                decoration: BoxDecoration(
                  color: done ? tokens.accent : tokens.accentSoft,
                  shape: BoxShape.circle,
                ),
                child: done
                    ? Icon(Icons.check, size: 11, color: tokens.accentFg)
                    : Container(
                        width: 6,
                        height: 6,
                        decoration: BoxDecoration(
                          color: tokens.accent,
                          shape: BoxShape.circle,
                        ),
                      ),
              ),
              const SizedBox(width: 6),
              Text(
                kind,
                style: TextStyle(
                  color: tokens.accent,
                  fontSize: 11,
                  fontWeight: FontWeight.w700,
                  decoration: done ? TextDecoration.lineThrough : null,
                ),
              ),
              const SizedBox(width: 6),
              Text(
                '${tag['label'] ?? ''}',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 11.5,
                  decoration: done ? TextDecoration.lineThrough : null,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class _NoteTable extends StatefulWidget {
  const _NoteTable({
    required this.rows,
    required this.darkPaper,
    required this.tokens,
    required this.onCellChanged,
    required this.onAddRow,
    required this.onRemove,
  });

  final List<List<String>> rows;
  final bool darkPaper;
  final SlopTokens tokens;
  final void Function(int row, int col, String value) onCellChanged;
  final VoidCallback onAddRow;
  final VoidCallback onRemove;

  @override
  State<_NoteTable> createState() => _NoteTableState();
}

class _NoteTableState extends State<_NoteTable> {
  bool _hover = false;
  int _focusedCells = 0;

  @override
  Widget build(BuildContext context) {
    final dark = widget.darkPaper;
    final ink = dark ? const Color(0xFFF5F3EE) : const Color(0xFF141413);
    final cellBorder = dark
        ? Colors.white.withValues(alpha: 0.10)
        : Colors.black.withValues(alpha: 0.08);
    final showFooter = _hover || _focusedCells > 0;
    return MouseRegion(
      onEnter: (_) => setState(() => _hover = true),
      onExit: (_) => setState(() => _hover = false),
      child: GestureDetector(
        onTap: () => setState(() => _hover = !_hover),
        child: Container(
          clipBehavior: Clip.antiAlias,
          decoration: BoxDecoration(
            color: dark
                ? const Color(0xFF1E1E1C).withValues(alpha: 0.9)
                : Colors.white.withValues(alpha: 0.85),
            borderRadius: BorderRadius.circular(GlassMetrics.thumbRadius),
            border: Border.all(
              color: showFooter
                  ? widget.tokens.accent.withValues(alpha: 0.45)
                  : dark
                      ? Colors.white.withValues(alpha: 0.15)
                      : Colors.black.withValues(alpha: 0.10),
            ),
            boxShadow: <BoxShadow>[
              BoxShadow(
                color: widget.tokens.glassShadowColor,
                blurRadius: 18,
                spreadRadius: -2,
                offset: const Offset(0, 8),
              ),
            ],
          ),
          child: Material(
            type: MaterialType.transparency,
            child: Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Table(
                  border: TableBorder.all(color: cellBorder),
                  children: <TableRow>[
                    for (var r = 0; r < widget.rows.length; r++)
                      TableRow(
                        decoration: r == 0
                            ? BoxDecoration(
                                color: dark
                                    ? Colors.white.withValues(alpha: 0.10)
                                    : Colors.black.withValues(alpha: 0.04),
                              )
                            : null,
                        children: <Widget>[
                          for (var c = 0; c < widget.rows[r].length; c++)
                            Padding(
                              padding: const EdgeInsets.all(6),
                              child: Focus(
                                onFocusChange: (f) =>
                                    setState(() => _focusedCells += f ? 1 : -1),
                                child: _TableCellField(
                                  value: widget.rows[r][c],
                                  bold: r == 0,
                                  color: ink,
                                  onChanged: (v) => widget.onCellChanged(r, c, v),
                                ),
                              ),
                            ),
                        ],
                      ),
                  ],
                ),
                AnimatedOpacity(
                  opacity: showFooter ? 1 : 0,
                  duration: const Duration(milliseconds: 150),
                  child: IgnorePointer(
                    ignoring: !showFooter,
                    child: Container(
                      decoration: BoxDecoration(
                        border: Border(
                          top: BorderSide(color: cellBorder),
                        ),
                      ),
                      padding: const EdgeInsets.symmetric(horizontal: 6, vertical: 3),
                      child: Row(
                        mainAxisAlignment: MainAxisAlignment.end,
                        children: <Widget>[
                          GlassCapsule(
                            tokens: widget.tokens,
                            label: 'Add row',
                            icon: Icons.add,
                            variant: GlassCapsuleVariant.secondary,
                            height: 24,
                            fontSize: 11.5,
                            minTapTarget: 0,
                            onPressed: widget.onAddRow,
                          ),
                          const SizedBox(width: 6),
                          GlassCapsule(
                            tokens: widget.tokens,
                            label: 'Remove',
                            tooltip: 'Remove table',
                            icon: Icons.delete_outline,
                            variant: GlassCapsuleVariant.danger,
                            height: 24,
                            fontSize: 11.5,
                            minTapTarget: 0,
                            onPressed: widget.onRemove,
                          ),
                        ],
                      ),
                    ),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

class _TableCellField extends StatefulWidget {
  const _TableCellField({
    required this.value,
    required this.bold,
    required this.color,
    required this.onChanged,
  });

  final String value;
  final bool bold;
  final Color color;
  final ValueChanged<String> onChanged;

  @override
  State<_TableCellField> createState() => _TableCellFieldState();
}

class _TableCellFieldState extends State<_TableCellField> {
  late final TextEditingController _ctrl = TextEditingController(text: widget.value);

  @override
  void didUpdateWidget(covariant _TableCellField oldWidget) {
    super.didUpdateWidget(oldWidget);
    if (widget.value != _ctrl.text) {
      _ctrl.value = TextEditingValue(
        text: widget.value,
        selection: TextSelection.collapsed(offset: widget.value.length),
      );
    }
  }

  @override
  void dispose() {
    _ctrl.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return TextField(
      controller: _ctrl,
      onChanged: widget.onChanged,
      style: TextStyle(
        color: widget.color,
        fontSize: 12,
        fontWeight: widget.bold ? FontWeight.w600 : FontWeight.w400,
      ),
      cursorColor: widget.color,
      decoration: const InputDecoration(
        isDense: true,
        border: InputBorder.none,
        contentPadding: EdgeInsets.symmetric(horizontal: 4, vertical: 2),
      ),
    );
  }
}
