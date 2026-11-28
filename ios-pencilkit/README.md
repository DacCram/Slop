# SlopNotes Native iPadOS PencilKit Wrapper (`PKCanvasView`)

This directory contains the Capacitor + Swift `PKCanvasView` plugin that gives SlopNotes true native Metal PencilKit Apple Pencil input on iPadOS while preserving SlopNotes' React/PDF printout stage, normalized coordinates, cloud sync, and lossless vector export.

## Architecture

1. **Web / PWA (`ContinuousPageStage.tsx`)**: Continues to render the printout PDFs, paper, lasso, and committed ink layers, and automatically detects `window.Capacitor.Plugins.SlopNotesPencilKit`.
2. **Native iOS Layer (`SlopNotesPencilKitPlugin.swift`)**: Overlays a transparent `PKCanvasView` (`isOpaque = false`, `drawingPolicy = .pencilOnly` or `.anyInput`) on top of the `WKWebView` stage. Apple Pencil strokes render at native 120Hz ProMotion PencilKit latency, then hand off their `PKStrokePoint` paths (world coordinates, force, tilt, timestamps) to `pencilKitBridge.ts` on lift.

## Building for iPad / TestFlight (on macOS with Xcode)

1. Install Capacitor CLI & iOS platform in the repo:
   ```bash
   npm install @capacitor/core @capacitor/cli @capacitor/ios
   npm run build:notes
   npx cap add ios --config capacitor.notes.config.ts
   ```
2. Add the local PencilKit pod in `ios/App/Podfile`:
   ```ruby
   pod 'SlopNotesPencilKit', :path => '../../ios-pencilkit'
   ```
3. Sync and open in Xcode:
   ```bash
   cd ios/App && pod install && cd ../..
   npx cap sync ios --config capacitor.notes.config.ts
   npx cap open ios --config capacitor.notes.config.ts
   ```
4. Select your iPad target or **Any iOS Device (arm64)** in Xcode, sign with your Apple Developer Team, and Run / Archive for TestFlight.
