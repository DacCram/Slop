import 'package:flutter/foundation.dart';

class ShortcutEntry {
  const ShortcutEntry({required this.label, required this.keys});
  final String label;
  final String keys;
}

class OsShortcuts {
  const OsShortcuts({required this.isApple});

  factory OsShortcuts.detect([TargetPlatform? platform]) {
    final p = platform ?? defaultTargetPlatform;
    return OsShortcuts(
      isApple: p == TargetPlatform.iOS || p == TargetPlatform.macOS,
    );
  }

  final bool isApple;

  String get mod => isApple ? '⌘' : 'Ctrl';
  String get alt => isApple ? '⌥' : 'Alt';
  String get shift => isApple ? '⇧' : 'Shift';

  String format(String combo) {
    var out = combo.replaceAll('Mod+', isApple ? '⌘' : 'Ctrl+');
    out = out.replaceAll('Alt+', isApple ? '⌥' : 'Alt+');
    out = out.replaceAll('Shift+', isApple ? '⇧' : 'Shift+');
    if (isApple) {
      out = out.replaceAll('+', '');
    }
    return out;
  }

  List<ShortcutEntry> get entries => <ShortcutEntry>[
    ShortcutEntry(label: 'Command Palette / Search', keys: format('Mod+K')),
    ShortcutEntry(label: 'Undo', keys: format('Mod+Z')),
    ShortcutEntry(label: 'Redo', keys: format('Mod+Shift+Z')),
    ShortcutEntry(label: 'New Page', keys: format('Mod+N')),
    ShortcutEntry(label: 'Pen Tool', keys: 'P'),
    ShortcutEntry(label: 'Highlighter', keys: 'H'),
    ShortcutEntry(label: 'Eraser', keys: 'E'),
    ShortcutEntry(label: 'Lasso Select', keys: 'L'),
    ShortcutEntry(label: 'Text Box', keys: 'T'),
    ShortcutEntry(label: 'Zoom In / Out', keys: format('Mod+= / -')),
    ShortcutEntry(label: 'Fit Width', keys: format('Mod+0')),
    ShortcutEntry(label: 'Toggle Sidebar', keys: format('Mod+\\')),
  ];
}
