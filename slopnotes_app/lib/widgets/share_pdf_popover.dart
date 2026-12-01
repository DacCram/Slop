import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';

enum SharePdfPhase { idle, preparing, ready, error }

@immutable
class SharePdfState {
  const SharePdfState({
    this.phase = SharePdfPhase.idle,
    this.fileName,
    this.byteCount = 0,
    this.errorMessage,
  });

  final SharePdfPhase phase;
  final String? fileName;
  final int byteCount;
  final String? errorMessage;

  static const SharePdfState idle = SharePdfState();
}

String formatShareFileSize(int bytes) {
  if (bytes < 0) return '';
  if (bytes < 1000) return '$bytes B';
  if (bytes < 1000 * 1000) {
    return '${(bytes / 1000).round().clamp(1, 999)} KB';
  }
  final tenths = (bytes / 100000).round();
  return tenths < 100
      ? '${(tenths / 10).toStringAsFixed(1)} MB'
      : '${(bytes / 1000000).round()} MB';
}

/// Status popover for the editor's Share orb: Preparing -> Ready -> Error.
class SharePdfPopover extends StatelessWidget {
  const SharePdfPopover({
    super.key,
    required this.tokens,
    required this.state,
    required this.onShareNow,
    required this.onSavePdf,
    required this.onCancel,
    this.onMoreOptions,
  });

  final SlopTokens tokens;
  final SharePdfState state;
  final VoidCallback onShareNow;
  final VoidCallback onSavePdf;
  final VoidCallback onCancel;
  final VoidCallback? onMoreOptions;

  @override
  Widget build(BuildContext context) {
    if (state.phase == SharePdfPhase.idle) {
      return const SizedBox.shrink();
    }
    return SizedBox(
      width: 288,
      child: SlopGlassCard(
        tokens: tokens,
        strong: true,
        borderRadius: 24,
        padding: const EdgeInsets.all(14),
        child: switch (state.phase) {
          SharePdfPhase.idle => const SizedBox.shrink(),
          SharePdfPhase.preparing => Row(
              children: <Widget>[
                SizedBox(
                  width: 18,
                  height: 18,
                  child: CircularProgressIndicator(
                    strokeWidth: 2,
                    color: tokens.accent,
                  ),
                ),
                const SizedBox(width: 12),
                Expanded(
                  child: Column(
                    crossAxisAlignment: CrossAxisAlignment.start,
                    mainAxisSize: MainAxisSize.min,
                    children: <Widget>[
                      Text(
                        'Preparing PDF…',
                        style: TextStyle(
                          color: tokens.text,
                          fontSize: 13,
                          fontWeight: FontWeight.w600,
                        ),
                      ),
                      Text(
                        'Vector pages, ink and bookmarks',
                        style: TextStyle(
                          color: tokens.textMuted,
                          fontSize: 11,
                        ),
                      ),
                    ],
                  ),
                ),
                TextButton(
                  onPressed: onCancel,
                  child: Text(
                    'Cancel',
                    style: TextStyle(color: tokens.textMuted, fontSize: 12),
                  ),
                ),
              ],
            ),
          SharePdfPhase.ready => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Text(
                      'PDF READY',
                      style: TextStyle(
                        color: tokens.textSubtle,
                        fontSize: 10,
                        fontWeight: FontWeight.w700,
                        letterSpacing: 1.1,
                      ),
                    ),
                    const Spacer(),
                    InkWell(
                      onTap: onCancel,
                      borderRadius: BorderRadius.circular(999),
                      child: Padding(
                        padding: const EdgeInsets.all(4),
                        child: Icon(
                          Icons.close,
                          size: 15,
                          color: tokens.textMuted,
                        ),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 8),
                Container(
                  padding: const EdgeInsets.all(8),
                  decoration: BoxDecoration(
                    color: tokens.surfaceSoft,
                    borderRadius: BorderRadius.circular(14),
                    border: Border.all(color: tokens.glassBorder),
                  ),
                  child: Row(
                    children: <Widget>[
                      Container(
                        width: 34,
                        height: 34,
                        decoration: BoxDecoration(
                          color: tokens.accentSoft,
                          borderRadius: BorderRadius.circular(10),
                        ),
                        child: Icon(
                          Icons.description_outlined,
                          size: 18,
                          color: tokens.accent,
                        ),
                      ),
                      const SizedBox(width: 10),
                      Expanded(
                        child: Column(
                          crossAxisAlignment: CrossAxisAlignment.start,
                          children: <Widget>[
                            Text(
                              state.fileName ?? 'Notes.pdf',
                              maxLines: 1,
                              overflow: TextOverflow.ellipsis,
                              style: TextStyle(
                                color: tokens.text,
                                fontSize: 12.5,
                                fontWeight: FontWeight.w600,
                              ),
                            ),
                            Text(
                              '${formatShareFileSize(state.byteCount)} · PDF',
                              style: TextStyle(
                                color: tokens.textSubtle,
                                fontSize: 10.5,
                              ),
                            ),
                          ],
                        ),
                      ),
                    ],
                  ),
                ),
                const SizedBox(height: 10),
                SlopGlassButton(
                  tokens: tokens,
                  label: 'Share PDF',
                  icon: Icons.ios_share,
                  primary: true,
                  onPressed: onShareNow,
                ),
                const SizedBox(height: 6),
                Row(
                  children: <Widget>[
                    Expanded(
                      child: SlopGlassButton(
                        tokens: tokens,
                        label: 'Save',
                        icon: Icons.download_outlined,
                        onPressed: onSavePdf,
                      ),
                    ),
                    if (onMoreOptions != null) ...<Widget>[
                      const SizedBox(width: 6),
                      SlopOrbButton(
                        tokens: tokens,
                        tooltip: 'More export options',
                        icon: Icons.more_horiz,
                        size: 34,
                        onTap: onMoreOptions,
                      ),
                    ],
                  ],
                ),
              ],
            ),
          SharePdfPhase.error => Column(
              mainAxisSize: MainAxisSize.min,
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: <Widget>[
                Row(
                  children: <Widget>[
                    Icon(Icons.warning_amber_rounded,
                        size: 18, color: tokens.error),
                    const SizedBox(width: 8),
                    Expanded(
                      child: Text(
                        state.errorMessage ?? 'Could not prepare PDF',
                        style: TextStyle(color: tokens.text, fontSize: 12.5),
                      ),
                    ),
                  ],
                ),
                const SizedBox(height: 10),
                Row(
                  mainAxisAlignment: MainAxisAlignment.end,
                  children: <Widget>[
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Close',
                      onPressed: onCancel,
                    ),
                    const SizedBox(width: 8),
                    SlopGlassButton(
                      tokens: tokens,
                      label: 'Retry',
                      primary: true,
                      onPressed: onShareNow,
                    ),
                  ],
                ),
              ],
            ),
        },
      ),
    );
  }
}
