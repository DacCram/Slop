import 'tier1_editor_docs_e2e.dart';
import 'tier1_ink_shapes_e2e.dart';
import 'tier1_sync_export_e2e.dart';
import 'tier1_theme_shell_e2e.dart';
import 'tier2_editor_docs_e2e.dart';
import 'tier2_ink_shapes_e2e.dart';
import 'tier2_sync_export_e2e.dart';
import 'tier2_theme_shell_e2e.dart';
import 'tier3_cross_feature_e2e.dart';
import 'tier4_real_world_e2e.dart';

void main() {
  registerTier1ThemeShellTests();
  registerTier1InkShapesTests();
  registerTier1EditorDocsTests();
  registerTier1SyncExportTests();

  registerTier2ThemeShellTests();
  registerTier2InkShapesTests();
  registerTier2EditorDocsTests();
  registerTier2SyncExportTests();

  registerTier3CrossFeatureTests();
  registerTier4RealWorldTests();
}
