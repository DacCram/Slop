import 'package:material_ui/material_ui.dart';

import '../theme/slop_theme.dart';
import 'glass/glass.dart';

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

/// Status sheet for the editor's Share orb: Preparing -> Ready -> Error,
/// drawn as a glass popover hanging off the orb.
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
    return GlassPopover(
      tokens: tokens,
      width: 300,
      padding: const EdgeInsets.all(14),
      child: switch (state.phase) {
        SharePdfPhase.idle => const SizedBox.shrink(),
        SharePdfPhase.preparing => _preparing(),
        SharePdfPhase.ready => _ready(),
        SharePdfPhase.error => _error(),
      },
    );
  }

  Widget _disc(IconData icon, {Color? color, Color? fill}) => Container(
        width: 40,
        height: 40,
        decoration: BoxDecoration(
          color: fill ?? tokens.accentSoft,
          shape: BoxShape.circle,
        ),
        child: Icon(icon, size: 19, color: color ?? tokens.accent),
      );

  Widget _preparing() {
    return Row(
      children: <Widget>[
        Container(
          width: 40,
          height: 40,
          padding: const EdgeInsets.all(11),
          decoration: BoxDecoration(
            color: tokens.accentSoft,
            shape: BoxShape.circle,
          ),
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
                  fontSize: 13.5,
                  fontWeight: FontWeight.w600,
                ),
              ),
              Text(
                'Vector pages, ink and bookmarks',
                style: TextStyle(color: tokens.textMuted, fontSize: 11.5),
              ),
            ],
          ),
        ),
        GlassCapsule(
          tokens: tokens,
          label: 'Cancel',
          variant: GlassCapsuleVariant.ghost,
          height: 32,
          fontSize: 12.5,
          onPressed: onCancel,
        ),
      ],
    );
  }

  Widget _ready() {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            Padding(
              padding: const EdgeInsets.only(left: 4),
              child: Text(
                'PDF ready',
                style: TextStyle(
                  color: tokens.text,
                  fontSize: 15,
                  fontWeight: FontWeight.w700,
                ),
              ),
            ),
            const Spacer(),
            GlassOrb(
              tokens: tokens,
              icon: Icons.close,
              tooltip: 'Close',
              size: 32,
              variant: GlassOrbVariant.plain,
              iconColor: tokens.textMuted,
              onPressed: onCancel,
            ),
          ],
        ),
        const SizedBox(height: 8),
        Container(
          padding: const EdgeInsets.fromLTRB(6, 6, 16, 6),
          decoration: BoxDecoration(
            color: tokens.surfaceSoft,
            borderRadius: BorderRadius.circular(999),
            border: Border.all(color: tokens.glassBorder),
          ),
          child: Row(
            children: <Widget>[
              _disc(Icons.description_outlined),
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
                        fontSize: 14,
                        fontWeight: FontWeight.w500,
                        fontFamily: tokens.serifFamily,
                      ),
                    ),
                    Text(
                      'PDF, ${formatShareFileSize(state.byteCount)}',
                      style: TextStyle(
                        color: tokens.textSubtle,
                        fontSize: 11.5,
                      ),
                    ),
                  ],
                ),
              ),
            ],
          ),
        ),
        const SizedBox(height: 12),
        GlassCapsule(
          tokens: tokens,
          label: 'Share PDF',
          icon: Icons.ios_share,
          variant: GlassCapsuleVariant.primary,
          expand: true,
          height: 44,
          onPressed: onShareNow,
        ),
        const SizedBox(height: 8),
        Row(
          children: <Widget>[
            Expanded(
              child: GlassCapsule(
                tokens: tokens,
                label: 'Save',
                icon: Icons.download_outlined,
                expand: true,
                onPressed: onSavePdf,
              ),
            ),
            if (onMoreOptions != null) ...<Widget>[
              const SizedBox(width: 8),
              GlassOrb(
                tokens: tokens,
                tooltip: 'More export options',
                icon: Icons.more_horiz_rounded,
                size: 40,
                onPressed: onMoreOptions,
              ),
            ],
          ],
        ),
      ],
    );
  }

  Widget _error() {
    return Column(
      mainAxisSize: MainAxisSize.min,
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: <Widget>[
        Row(
          children: <Widget>[
            _disc(
              Icons.warning_amber_rounded,
              color: tokens.error,
              fill: tokens.error.withValues(alpha: 0.12),
            ),
            const SizedBox(width: 10),
            Expanded(
              child: Text(
                state.errorMessage ?? 'Could not prepare PDF',
                maxLines: 4,
                overflow: TextOverflow.ellipsis,
                style: TextStyle(color: tokens.text, fontSize: 12.5),
              ),
            ),
          ],
        ),
        const SizedBox(height: 12),
        Row(
          mainAxisAlignment: MainAxisAlignment.end,
          children: <Widget>[
            GlassCapsule(
              tokens: tokens,
              label: 'Close',
              variant: GlassCapsuleVariant.ghost,
              onPressed: onCancel,
            ),
            const SizedBox(width: 8),
            GlassCapsule(
              tokens: tokens,
              label: 'Retry',
              icon: Icons.refresh_rounded,
              variant: GlassCapsuleVariant.primary,
              onPressed: onShareNow,
            ),
          ],
        ),
      ],
    );
  }
}
