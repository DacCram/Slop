import 'package:material_ui/material_ui.dart';

import '../theme.dart';

class EmptyState extends StatelessWidget {
  const EmptyState({super.key, required this.onOpenPdf});

  final VoidCallback onOpenPdf;

  @override
  Widget build(BuildContext context) {
    return LayoutBuilder(
      builder: (BuildContext context, BoxConstraints constraints) {
        final narrow = constraints.maxWidth < 700;
        return SingleChildScrollView(
          padding: EdgeInsets.symmetric(
            horizontal: narrow ? 28 : 56,
            vertical: narrow ? 36 : 52,
          ),
          child: Center(
            child: ConstrainedBox(
              constraints: const BoxConstraints(maxWidth: 680),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.start,
                children: <Widget>[
                  Row(
                    children: <Widget>[
                      Container(width: 28, height: 2, color: SlopColors.accent),
                      const SizedBox(width: 10),
                      Text('PHASE 1 · PDF INK SPIKE', style: SlopType.micro),
                    ],
                  ),
                  const SizedBox(height: 22),
                  Text(
                    'Write on the printout.\nKeep the vector.',
                    style: SlopType.serifDisplay.copyWith(
                      fontSize: narrow ? 38 : 48,
                    ),
                  ),
                  const SizedBox(height: 18),
                  ConstrainedBox(
                    constraints: const BoxConstraints(maxWidth: 560),
                    child: const Text(
                      'Open a PDF from Files. Apple Pencil writes in page '
                      'coordinates above the printout; touch scrolls and '
                      'pinches. Ink is written to this iPad after every stroke.',
                      style: SlopType.body,
                    ),
                  ),
                  const SizedBox(height: 26),
                  Row(
                    children: <Widget>[
                      FilledButton.icon(
                        onPressed: onOpenPdf,
                        icon: const Icon(Icons.folder_open_outlined, size: 18),
                        label: const Text('Open PDF'),
                      ),
                      const SizedBox(width: 14),
                      const Flexible(
                        child: Text(
                          'iPad · Apple Pencil · unsigned SideStore build',
                          style: SlopType.micro,
                        ),
                      ),
                    ],
                  ),
                  const SizedBox(height: 44),
                  const Divider(),
                  const SizedBox(height: 20),
                  if (narrow)
                    const Column(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        _Principle(
                          index: '01',
                          title: 'Pencil only',
                          body:
                              'Only stylus pointers create ink. Palms and fingers can scroll and pinch, never draw.',
                        ),
                        SizedBox(height: 20),
                        _Principle(
                          index: '02',
                          title: 'Page coordinates',
                          body:
                              'Every point is normalized to the PDF page, so ink stays put through zoom, scroll, rotation, and reopen.',
                        ),
                        SizedBox(height: 20),
                        _Principle(
                          index: '03',
                          title: 'Saved per stroke',
                          body:
                              'Each lift commits a local JSON stroke. The saved indicator shows the last successful write.',
                        ),
                      ],
                    )
                  else
                    const Row(
                      crossAxisAlignment: CrossAxisAlignment.start,
                      children: <Widget>[
                        Expanded(
                          child: _Principle(
                            index: '01',
                            title: 'Pencil only',
                            body:
                                'Only stylus pointers create ink. Palms and fingers can scroll and pinch, never draw.',
                          ),
                        ),
                        SizedBox(width: 28),
                        Expanded(
                          child: _Principle(
                            index: '02',
                            title: 'Page coordinates',
                            body:
                                'Every point is normalized to the PDF page, so ink stays put through zoom, scroll, rotation, and reopen.',
                          ),
                        ),
                        SizedBox(width: 28),
                        Expanded(
                          child: _Principle(
                            index: '03',
                            title: 'Saved per stroke',
                            body:
                                'Each lift commits a local JSON stroke. The saved indicator shows the last successful write.',
                          ),
                        ),
                      ],
                    ),
                ],
              ),
            ),
          ),
        );
      },
    );
  }
}

class _Principle extends StatelessWidget {
  const _Principle({
    required this.index,
    required this.title,
    required this.body,
  });

  final String index;
  final String title;
  final String body;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: <Widget>[
        Text(index, style: SlopType.mono.copyWith(color: SlopColors.accentDeep)),
        const SizedBox(height: 6),
        Text(
          title,
          style: const TextStyle(
            fontSize: 15,
            height: 1.25,
            fontWeight: FontWeight.w600,
            color: SlopColors.ink,
          ),
        ),
        const SizedBox(height: 7),
        Text(body, style: SlopType.bodySmall),
      ],
    );
  }
}

class LoadingState extends StatelessWidget {
  const LoadingState({
    super.key,
    required this.documentName,
    required this.progress,
    required this.pagesRead,
    required this.pagesTotal,
  });

  final String documentName;
  final double progress;
  final int pagesRead;
  final int pagesTotal;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(32),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 460),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text('PREPARING PRINTOUT', style: SlopType.micro),
              const SizedBox(height: 14),
              Text(
                documentName,
                maxLines: 2,
                overflow: TextOverflow.ellipsis,
                style: SlopType.serif.copyWith(fontSize: 34),
              ),
              const SizedBox(height: 22),
              SizedBox(
                width: 300,
                child: LinearProgressIndicator(
                  value: pagesTotal > 0 ? progress : null,
                ),
              ),
              const SizedBox(height: 12),
              Text(
                pagesTotal > 0
                    ? 'Reading page sizes · $pagesRead / $pagesTotal'
                    : 'Opening the PDF and reading page sizes',
                style: SlopType.mono,
              ),
            ],
          ),
        ),
      ),
    );
  }
}

class ErrorState extends StatelessWidget {
  const ErrorState({
    super.key,
    required this.message,
    required this.onOpenPdf,
  });

  final String message;
  final VoidCallback onOpenPdf;

  @override
  Widget build(BuildContext context) {
    return Center(
      child: SingleChildScrollView(
        padding: const EdgeInsets.all(32),
        child: ConstrainedBox(
          constraints: const BoxConstraints(maxWidth: 600),
          child: Column(
            crossAxisAlignment: CrossAxisAlignment.start,
            children: <Widget>[
              Text('OPEN FAILED', style: SlopType.micro.copyWith(color: SlopColors.danger)),
              const SizedBox(height: 14),
              const Text(
                'That printout did not open.',
                style: SlopType.serif,
              ),
              const SizedBox(height: 12),
              const Text(
                'The selected file may be encrypted, damaged, or not a PDF. '
                'Your existing ink has not been touched.',
                style: SlopType.body,
              ),
              const SizedBox(height: 18),
              Container(
                constraints: const BoxConstraints(maxHeight: 130),
                width: double.infinity,
                padding: const EdgeInsets.all(12),
                decoration: BoxDecoration(
                  color: SlopColors.chrome,
                  border: Border.all(color: SlopColors.border),
                  borderRadius: BorderRadius.circular(6),
                ),
                child: SingleChildScrollView(
                  child: Text(message, style: SlopType.mono),
                ),
              ),
              const SizedBox(height: 22),
              FilledButton.icon(
                onPressed: onOpenPdf,
                icon: const Icon(Icons.folder_open_outlined, size: 18),
                label: const Text('Choose another PDF'),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
