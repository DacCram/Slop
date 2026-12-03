import AVFoundation
import Flutter
import PDFKit
import UIKit

@main
@objc class AppDelegate: FlutterAppDelegate, FlutterImplicitEngineDelegate,
  AVSpeechSynthesizerDelegate
{
  private var nativeChannel: FlutterMethodChannel?
  private let speechSynth = AVSpeechSynthesizer()

  override func application(
    _ application: UIApplication,
    didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?
  ) -> Bool {
    return super.application(application, didFinishLaunchingWithOptions: launchOptions)
  }

  func didInitializeImplicitFlutterEngine(_ engineBridge: FlutterImplicitEngineBridge) {
    GeneratedPluginRegistrant.register(with: engineBridge.pluginRegistry)
    if let registrar = engineBridge.pluginRegistry.registrar(forPlugin: "SlopNotesNative") {
      let channel = FlutterMethodChannel(
        name: "com.slopnotes/native",
        binaryMessenger: registrar.messenger()
      )
      channel.setMethodCallHandler { [weak self] call, result in
        self?.handleMethodCall(call, result: result)
      }
      nativeChannel = channel
    }
  }

  private func handleMethodCall(_ call: FlutterMethodCall, result: @escaping FlutterResult) {
    switch call.method {
    case "extractPdfOutlineAndText":
      guard let args = call.arguments as? [String: Any],
            let path = args["path"] as? String else {
        result(FlutterError(code: "INVALID_ARGS", message: "Missing path", details: nil))
        return
      }
      let maxPages = args["maxPages"] as? Int
      DispatchQueue.global(qos: .userInitiated).async {
        let payload = Self.extractPdf(path: path, maxPages: maxPages)
        DispatchQueue.main.async {
          result(payload)
        }
      }

    case "shareFile":
      guard let args = call.arguments as? [String: Any],
            let path = args["path"] as? String else {
        result(FlutterError(code: "INVALID_ARGS", message: "Missing path", details: nil))
        return
      }
      let subject = args["subject"] as? String
      DispatchQueue.main.async {
        let ok = Self.presentShareSheet(path: path, subject: subject)
        result(ok)
      }

    case "speakText":
      guard let args = call.arguments as? [String: Any],
            let text = args["text"] as? String else {
        result(false)
        return
      }
      speechSynth.delegate = self
      if speechSynth.isSpeaking {
        speechSynth.stopSpeaking(at: .immediate)
      }
      speechSynth.speak(AVSpeechUtterance(string: text))
      result(true)

    case "stopSpeaking":
      if speechSynth.isSpeaking {
        speechSynth.stopSpeaking(at: .immediate)
      }
      result(nil)

    default:
      result(FlutterMethodNotImplemented)
    }
  }

  private static func extractPdf(path: String, maxPages: Int?) -> [String: Any]? {
    let url = URL(fileURLWithPath: path)
    guard let doc = PDFDocument(url: url) else {
      return nil
    }

    var bookmarks: [[String: Any]] = []
    if let root = doc.outlineRoot {
      collectOutline(node: root, level: 0, doc: doc, out: &bookmarks)
    }

    let total = doc.pageCount
    let limit = maxPages != nil ? min(total, max(0, maxPages!)) : total
    var pages: [[String: Any]] = []
    pages.reserveCapacity(limit)

    for idx in 0..<limit {
      guard let page = doc.page(at: idx) else { continue }
      let box = page.bounds(for: .mediaBox)
      let widthPt = Double(box.width)
      let heightPt = Double(box.height)

      var linesPayload: [[String: Any]] = []
      if let attr = page.attributedString, attr.length > 0 {
        let fullStr = attr.string as NSString
        var offset = 0
        let length = fullStr.length
        while offset < length {
          let lineRange = fullStr.lineRange(for: NSRange(location: offset, length: 0))
          let rawLine = fullStr.substring(with: lineRange)
          let trimmed = rawLine.trimmingCharacters(in: .whitespacesAndNewlines)
          if !trimmed.isEmpty {
            var fontSize = 11.0
            if let font = attr.attribute(.font, at: lineRange.location, effectiveRange: nil) as? UIFont {
              fontSize = Double(font.pointSize)
            }
            var yFromTop = Double(heightPt) * 0.5
            if let sel = page.selection(for: lineRange) {
              let selBounds = sel.bounds(for: page)
              // PDF coordinates have origin at bottom-left; convert to top-down yFromTop.
              yFromTop = max(0.0, heightPt - Double(selBounds.maxY - box.minY))
            }
            linesPayload.append([
              "text": trimmed,
              "yFromTop": yFromTop,
              "fontSize": fontSize,
            ])
          }
          offset = NSMaxRange(lineRange)
        }
      }

      pages.append([
        "pageNumber": idx + 1,
        "widthPt": widthPt,
        "heightPt": heightPt,
        "lines": linesPayload,
      ])
    }

    return [
      "pageCount": total,
      "bookmarks": bookmarks,
      "pages": pages,
    ]
  }

  private static func collectOutline(
    node: PDFOutline,
    level: Int,
    doc: PDFDocument,
    out: inout [[String: Any]]
  ) {
    if level > 0, let title = node.label?.trimmingCharacters(in: .whitespacesAndNewlines), !title.isEmpty {
      var pageNumber = 1
      if let dest = node.destination, let page = dest.page {
        let idx = doc.index(for: page)
        if idx != NSNotFound {
          pageNumber = idx + 1
        }
      } else if let action = node.action as? PDFActionGoTo, let page = action.destination.page {
        let idx = doc.index(for: page)
        if idx != NSNotFound {
          pageNumber = idx + 1
        }
      }
      out.append([
        "title": title,
        "pageNumber": pageNumber,
        "level": level,
      ])
    }
    for i in 0..<node.numberOfChildren {
      if let child = node.child(at: i) {
        collectOutline(node: child, level: level + 1, doc: doc, out: &out)
      }
    }
  }

  private static func presentShareSheet(path: String, subject: String?) -> Bool {
    let url = URL(fileURLWithPath: path)
    guard FileManager.default.fileExists(atPath: path) else { return false }
    guard let windowScene = UIApplication.shared.connectedScenes
      .compactMap({ $0 as? UIWindowScene })
      .first(where: { $0.activationState == .foregroundActive })
      ?? UIApplication.shared.connectedScenes.compactMap({ $0 as? UIWindowScene }).first,
      let rootVC = windowScene.windows.first(where: { $0.isKeyWindow })?.rootViewController
        ?? windowScene.windows.first?.rootViewController else {
      return false
    }

    var topVC = rootVC
    while let presented = topVC.presentedViewController {
      topVC = presented
    }

    let activityVC = UIActivityViewController(activityItems: [url], applicationActivities: nil)
    if let subject = subject, !subject.isEmpty {
      activityVC.setValue(subject, forKey: "subject")
    }
    if let popover = activityVC.popoverPresentationController {
      popover.sourceView = topVC.view
      let bounds = topVC.view.bounds
      popover.sourceRect = CGRect(x: bounds.midX, y: bounds.midY, width: 1, height: 1)
      popover.permittedArrowDirections = []
    }
    topVC.present(activityVC, animated: true)
    return true
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didFinish utterance: AVSpeechUtterance
  ) {
    nativeChannel?.invokeMethod("speechFinished", arguments: nil)
  }

  func speechSynthesizer(
    _ synthesizer: AVSpeechSynthesizer,
    didCancel utterance: AVSpeechUtterance
  ) {
    nativeChannel?.invokeMethod("speechFinished", arguments: nil)
  }
}
