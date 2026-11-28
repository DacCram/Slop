/// Build identity injected by the GitHub Actions workflow.
///
/// `BUILD_NUMBER` is the Actions run number and `BUILD_SHA` is the commit that
/// produced the IPA. Both are visible in the app chrome so a real-device tester
/// can prove which artifact they are exercising.
const String kAppVersion = '0.1.0';

const String kBuildNumber = String.fromEnvironment(
  'BUILD_NUMBER',
  defaultValue: 'dev',
);

const String kBuildSha = String.fromEnvironment('BUILD_SHA');

String get kBuildLabel {
  if (kBuildSha.isEmpty) {
    return 'v$kAppVersion · build $kBuildNumber';
  }
  final shortSha = kBuildSha.length > 7 ? kBuildSha.substring(0, 7) : kBuildSha;
  return 'v$kAppVersion · build $kBuildNumber · $shortSha';
}

String get kBuildTooltip {
  if (kBuildSha.isEmpty) {
    return 'Local development build';
  }
  return 'Commit $kBuildSha';
}
