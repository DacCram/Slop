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

  /// Port of the website `formatOsShortcut`: `Ctrl K`, `Ctrl+Shift+Z`,
  /// `⌘K`, `⇧⌘Z`. Combos without `Mod+` (e.g. `Mod++ / - / 0` tails) keep
  /// their trailing text.
  String format(String combo) {
    if (!combo.startsWith('Mod+')) {
      return combo
          .replaceAll('Alt+', isApple ? '⌥' : 'Alt+')
          .replaceAll('Shift+', isApple ? '⇧' : 'Shift+');
    }
    var rest = combo.substring(4);
    var alt = false;
    var shiftKey = false;
    while (true) {
      if (rest.startsWith('Alt+')) {
        alt = true;
        rest = rest.substring(4);
      } else if (rest.startsWith('Shift+')) {
        shiftKey = true;
        rest = rest.substring(6);
      } else {
        break;
      }
    }
    final key = rest.length == 1 ? rest.toUpperCase() : rest;
    if (isApple) {
      return '${alt ? '⌥' : ''}${shiftKey ? '⇧' : ''}⌘$key';
    }
    if (alt || shiftKey) {
      return <String>['Ctrl', if (alt) 'Alt', if (shiftKey) 'Shift', key]
          .join('+');
    }
    return 'Ctrl $key';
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
