import 'package:flutter/services.dart';
import 'package:material_ui/material_ui.dart';

import 'screens/notebook_screen.dart';
import 'theme.dart';

void main() {
  WidgetsFlutterBinding.ensureInitialized();
  SystemChrome.setSystemUIOverlayStyle(
    const SystemUiOverlayStyle(
      statusBarColor: Colors.transparent,
      statusBarIconBrightness: Brightness.dark,
      statusBarBrightness: Brightness.light,
    ),
  );
  runApp(const SlopNotesSpikeApp());
}

class SlopNotesSpikeApp extends StatelessWidget {
  const SlopNotesSpikeApp({super.key});

  @override
  Widget build(BuildContext context) {
    return MaterialApp(
      title: 'SlopNotes Spike',
      debugShowCheckedModeBanner: false,
      theme: buildSlopTheme(),
      themeMode: ThemeMode.light,
      home: const NotebookScreen(),
    );
  }
}
