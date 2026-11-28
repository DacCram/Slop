import 'package:flutter/foundation.dart';
import 'package:material_ui/material_ui.dart';

import '../build_info.dart';
import '../models/ink.dart';
import '../models/save_state.dart';
import '../models/stylus_sample.dart';
import '../theme.dart';

class SlopTopBar extends StatelessWidget {
  const SlopTopBar({
    super.key,
    required this.documentName,
    required this.pageCount,
    required this.saveState,
    required this.onOpenPdf,
    required this.onRetrySave,
    required this.busy,
  });

  final String? documentName;
  final int? pageCount;
  final ValueListenable<SaveState>? saveState;
  final VoidCallback onOpenPdf;
  final VoidCallback onRetrySave;
  final bool busy;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final compact = constraints.maxWidth < 900;
        final state = saveState;

        return ColoredBox(
          color: SlopColors.chrome,
          child: Padding(
            padding: EdgeInsets.fromLTRB(
              compact ? 16 : 22,
              10,
              compact ? 14 : 20,
              10,
            ),
            child: Row(
              children: <Widget>[
                Column(
                  crossAxisAlignment: CrossAxisAlignment.start,
                  mainAxisSize: MainAxisSize.min,
                  children: <Widget>[
                    const Text('SlopNotes', style: SlopType.serif),
                    if (!compact) ...<Widget>[
                      const SizedBox(height: 2),
                      Text('PDF INK · PHASE 1', style: SlopType.micro),
                    ],
                  ],
                ),
                const SizedBox(width: 18),
                Container(
                  width: 1,
                  height: 34,
                  color: SlopColors.border,
                ),
                const SizedBox(width: 18),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Text(
                        documentName ?? 'No printout open',
                        maxLines: 1,
                        overflow: TextOverflow.ellipsis,
                        style: const TextStyle(
                          fontSize: 14,
                          height: 1.2,
                          fontWeight: FontWeight.w600,
                          color: SlopColors.ink,
                        ),
                      ),
                      if (!compact) ...<Widget>[
                        const SizedBox(height: 3),
                        Text(
                          documentName == null
                              ? 'Choose a PDF from Files'
                              : 'PDF · ${pageCount ?? 0} pages',
                          maxLines: 1,
                          overflow: TextOverflow.ellipsis,
                          style: SlopType.micro,
                        ),
                      ],
                    ],
                  ),
                ),
                if (state != null) ...<Widget>[
                  const SizedBox(width: 12),
                  SavedIndicator(
                    state: state,
                    compact: compact,
                    onRetry: onRetrySave,
                  ),
                ],
                SizedBox(width: compact ? 12 : 18),
                Tooltip(
                  message: kBuildTooltip,
                  child: Text(
                    compact ? 'build $kBuildNumber' : kBuildLabel,
                    style: SlopType.mono.copyWith(fontSize: compact ? 10 : 11),
                  ),
                ),
                SizedBox(width: compact ? 12 : 16),
                FilledButton.icon(
                  onPressed: busy ? null : onOpenPdf,
                  style: FilledButton.styleFrom(
                    padding: EdgeInsets.symmetric(
                      horizontal: compact ? 12 : 16,
                      vertical: 11,
                    ),
                  ),
                  icon: busy
                      ? const SizedBox(
                          width: 14,
                          height: 14,
                          child: CircularProgressIndicator(
                            strokeWidth: 1.5,
                            color: SlopColors.canvas,
                          ),
                        )
                      : const Icon(Icons.folder_open_outlined, size: 16),
                  label: Text(compact ? 'Open' : 'Open PDF'),
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class SavedIndicator extends StatelessWidget {
  const SavedIndicator({
    super.key,
    required this.state,
    required this.compact,
    required this.onRetry,
  });

  final ValueListenable<SaveState> state;
  final bool compact;
  final VoidCallback onRetry;

  @override
  Widget build(BuildContext context) {
    return ValueListenableBuilder<SaveState>(
      valueListenable: state,
      builder: (BuildContext context, SaveState value, Widget? child) {
        final (Color color, String label, String? tooltip) = switch (value.phase) {
          SavePhase.idle => (SlopColors.faint, 'No ink yet', null),
          SavePhase.saving => (SlopColors.accent, 'Saving…', null),
          SavePhase.saved => (
            SlopColors.forest,
            compact ? 'Saved' : 'Saved ${_formatTime(value.at)}',
            'Ink written to the app container',
          ),
          SavePhase.failed => (
            SlopColors.danger,
            compact ? 'Not saved' : 'Save failed · retry',
            value.message,
          ),
        };

        final content = Row(
          mainAxisSize: MainAxisSize.min,
          children: <Widget>[
            Container(
              width: 6,
              height: 6,
              decoration: BoxDecoration(
                color: color,
                shape: BoxShape.circle,
              ),
            ),
            const SizedBox(width: 7),
            Text(
              label,
              style: TextStyle(
                fontSize: 11.5,
                height: 1.2,
                fontWeight: FontWeight.w600,
                color: value.phase == SavePhase.failed
                    ? SlopColors.danger
                    : SlopColors.muted,
              ),
            ),
          ],
        );

        final tappable = value.phase == SavePhase.failed;
        return Tooltip(
          message: tooltip ?? '',
          child: Semantics(
            liveRegion: true,
            label: label,
            button: tappable,
            child: tappable
                ? InkWell(
                    onTap: onRetry,
                    borderRadius: BorderRadius.circular(5),
                    child: Padding(
                      padding: const EdgeInsets.symmetric(
                        horizontal: 4,
                        vertical: 6,
                      ),
                      child: content,
                    ),
                  )
                : Padding(
                    padding: const EdgeInsets.symmetric(vertical: 6),
                    child: content,
                  ),
          ),
        );
      },
    );
  }
}

class SlopBottomBar extends StatelessWidget {
  const SlopBottomBar({
    super.key,
    required this.tool,
    required this.onToolChanged,
    required this.page,
    required this.zoom,
    required this.pageCount,
    required this.ink,
    required this.onClearPage,
    required this.onResetZoom,
    required this.liveInput,
  });

  final InkTool tool;
  final ValueChanged<InkTool> onToolChanged;
  final ValueListenable<int> page;
  final ValueListenable<double> zoom;
  final int pageCount;
  final InkDocument ink;
  final VoidCallback onClearPage;
  final VoidCallback onResetZoom;
  final ValueListenable<StylusSample?> liveInput;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final wide = constraints.maxWidth >= 900;

        return DecoratedBox(
          decoration: const BoxDecoration(
            color: SlopColors.chrome,
            border: Border(top: BorderSide(color: SlopColors.border)),
          ),
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: 16, vertical: 9),
            child: Row(
              children: <Widget>[
                _ToolSwitch(tool: tool, onChanged: onToolChanged),
                const SizedBox(width: 18),
                Expanded(
                  child: Row(
                    mainAxisAlignment: MainAxisAlignment.center,
                    children: <Widget>[
                      ValueListenableBuilder<int>(
                        valueListenable: page,
                        builder: (BuildContext context, int value, Widget? _) {
                          return Text(
                            'Page ${value + 1} / $pageCount',
                            style: SlopType.label,
                          );
                        },
                      ),
                      const SizedBox(width: 10),
                      Container(width: 1, height: 18, color: SlopColors.border),
                      const SizedBox(width: 6),
                      ValueListenableBuilder<double>(
                        valueListenable: zoom,
                        builder: (BuildContext context, double value, Widget? _) {
                          return Tooltip(
                            message: 'Reset zoom to fit width',
                            child: TextButton(
                              onPressed: onResetZoom,
                              style: TextButton.styleFrom(
                                minimumSize: const Size(44, 40),
                                padding: const EdgeInsets.symmetric(
                                  horizontal: 8,
                                ),
                              ),
                              child: Text(
                                '${(value * 100).round()}%',
                                style: SlopType.mono.copyWith(
                                  color: SlopColors.inkSoft,
                                ),
                              ),
                            ),
                          );
                        },
                      ),
                    ],
                  ),
                ),
                if (wide) ...<Widget>[
                  ValueListenableBuilder<StylusSample?>(
                    valueListenable: liveInput,
                    builder: (BuildContext context, StylusSample? value, Widget? _) {
                      return Row(
                        mainAxisSize: MainAxisSize.min,
                        children: <Widget>[
                          Icon(
                            value == null
                                ? Icons.touch_app_outlined
                                : Icons.edit_outlined,
                            size: 15,
                            color: value == null
                                ? SlopColors.faint
                                : SlopColors.accentDeep,
                          ),
                          const SizedBox(width: 7),
                          Text(
                            value == null
                                ? 'Touch scrolls · Pencil inks'
                                : 'Pencil · P ${value.pressureLabel} · T ${value.tiltLabel}',
                            style: SlopType.micro.copyWith(
                              color: value == null
                                  ? SlopColors.faint
                                  : SlopColors.inkSoft,
                              letterSpacing: 0.4,
                            ),
                          ),
                        ],
                      );
                    },
                  ),
                  const SizedBox(width: 18),
                ],
                AnimatedBuilder(
                  animation: Listenable.merge(<Listenable>[ink, page]),
                  builder: (BuildContext context, Widget? child) {
                    final count = ink.strokeCountForPage(page.value);
                    return Tooltip(
                      message: 'Remove all ink from this page',
                      child: TextButton.icon(
                        onPressed: count == 0 ? null : onClearPage,
                        style: TextButton.styleFrom(
                          foregroundColor: SlopColors.danger,
                          disabledForegroundColor: SlopColors.faint,
                          padding: EdgeInsets.symmetric(
                            horizontal: wide ? 12 : 10,
                          ),
                        ),
                        icon: const Icon(Icons.delete_outline, size: 17),
                        label: wide ? const Text('Clear page') : const SizedBox.shrink(),
                      ),
                    );
                  },
                ),
              ],
            ),
          ),
        );
      },
    );
  }
}

class _ToolSwitch extends StatelessWidget {
  const _ToolSwitch({required this.tool, required this.onChanged});

  final InkTool tool;
  final ValueChanged<InkTool> onChanged;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(2),
      decoration: BoxDecoration(
        color: SlopColors.paper,
        border: Border.all(color: SlopColors.borderStrong),
        borderRadius: BorderRadius.circular(7),
      ),
      child: Row(
        mainAxisSize: MainAxisSize.min,
        children: <Widget>[
          _ToolSegment(
            icon: Icons.edit_outlined,
            label: 'Pen',
            selected: tool == InkTool.pen,
            onTap: () => onChanged(InkTool.pen),
          ),
          _ToolSegment(
            icon: Icons.auto_fix_normal,
            label: 'Eraser',
            selected: tool == InkTool.eraser,
            onTap: () => onChanged(InkTool.eraser),
          ),
        ],
      ),
    );
  }
}

class _ToolSegment extends StatelessWidget {
  const _ToolSegment({
    required this.icon,
    required this.label,
    required this.selected,
    required this.onTap,
  });

  final IconData icon;
  final String label;
  final bool selected;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      button: true,
      selected: selected,
      label: '$label tool',
      child: InkWell(
        onTap: onTap,
        borderRadius: BorderRadius.circular(5),
        child: AnimatedContainer(
          duration: const Duration(milliseconds: 160),
          curve: Curves.easeOut,
          padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 8),
          decoration: BoxDecoration(
            color: selected ? SlopColors.ink : Colors.transparent,
            borderRadius: BorderRadius.circular(5),
          ),
          child: Row(
            mainAxisSize: MainAxisSize.min,
            children: <Widget>[
              Icon(
                icon,
                size: 16,
                color: selected ? SlopColors.canvas : SlopColors.inkSoft,
              ),
              const SizedBox(width: 6),
              Text(
                label,
                style: TextStyle(
                  fontSize: 12,
                  fontWeight: FontWeight.w600,
                  color: selected ? SlopColors.canvas : SlopColors.inkSoft,
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}

String _formatTime(DateTime? time) {
  if (time == null) {
    return 'now';
  }
  final local = time.toLocal();
  String two(int value) => value.toString().padLeft(2, '0');
  return '${two(local.hour)}:${two(local.minute)}:${two(local.second)}';
}
