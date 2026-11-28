Pod::Spec.new do |s|
  s.name = 'SlopNotesPencilKit'
  s.version = '1.0.0'
  s.summary = 'Native iPadOS PencilKit PKCanvasView bridge for SlopNotes'
  s.license = 'MIT'
  s.homepage = 'https://slopnotes.pages.dev'
  s.author = 'SlopNotes'
  s.source = { :path => '.' }
  s.source_files = 'Sources/SlopNotesPencilKitPlugin/**/*.{swift,h,m}'
  s.ios.deployment_target = '14.0'
  s.dependency 'Capacitor'
  s.frameworks = 'PencilKit', 'UIKit'
  s.swift_version = '5.5'
end
