import Foundation
import Capacitor
import PencilKit
import UIKit

@available(iOS 14.0, *)
@objc(SlopNotesPencilKitPlugin)
public class SlopNotesPencilKitPlugin: CAPPlugin, CAPBridgedPlugin, PKCanvasViewDelegate {
    public let identifier = "SlopNotesPencilKitPlugin"
    public let jsName = "SlopNotesPencilKit"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "configure", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setTool", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setViewport", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "setVisible", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "clear", returnType: CAPPluginReturnPromise),
    ]

    private var canvasView: PKCanvasView?
    private var stageRect: CGRect = .zero
    private var tx: CGFloat = 0
    private var ty: CGFloat = 0
    private var scale: CGFloat = 1
    private var currentToolName: String = "pen"
    private var currentColorHex: String = "#141413"
    private var currentSize: CGFloat = 3
    private var currentOpacity: CGFloat = 1
    private var isSuppressingCallback = false

    @objc func configure(_ call: CAPPluginCall) {
        let enabled = call.getBool("enabled") ?? true
        let fingerDrawing = call.getBool("fingerDrawing") ?? false
        let rectObj = call.getObject("stageRect")
        let nextRect = parseRect(rectObj)

        DispatchQueue.main.async {
            guard let webView = self.bridge?.webView else {
                call.reject("WebView unavailable")
                return
            }
            if !enabled {
                self.canvasView?.removeFromSuperview()
                self.canvasView = nil
                call.resolve()
                return
            }
            let cv = self.canvasView ?? self.createCanvasView(in: webView)
            if nextRect != .zero {
                self.stageRect = nextRect
                cv.frame = nextRect
            }
            cv.drawingPolicy = fingerDrawing ? .anyInput : .pencilOnly
            cv.isHidden = false
            call.resolve()
        }
    }

    @objc func setTool(_ call: CAPPluginCall) {
        let tool = call.getString("tool") ?? "pen"
        let colorHex = call.getString("color") ?? "#141413"
        let size = CGFloat(call.getDouble("size") ?? 3.0)
        let opacity = CGFloat(call.getDouble("opacity") ?? 1.0)

        self.currentToolName = tool
        self.currentColorHex = colorHex
        self.currentSize = size
        self.currentOpacity = opacity

        DispatchQueue.main.async {
            guard let cv = self.canvasView else {
                call.resolve()
                return
            }
            let uiColor = self.colorFromHex(colorHex, alpha: opacity)
            switch tool {
            case "highlighter":
                cv.tool = PKInkingTool(.marker, color: uiColor, width: max(8, size * 3.5))
            case "eraser-stroke":
                cv.tool = PKEraserTool(.vector)
            case "eraser-pixel":
                if #available(iOS 16.4, *) {
                    cv.tool = PKEraserTool(.bitmap, width: max(8, size * 2))
                } else {
                    cv.tool = PKEraserTool(.bitmap)
                }
            case "pan", "text", "lasso-freeform", "lasso-rect":
                cv.isUserInteractionEnabled = false
            default:
                cv.isUserInteractionEnabled = true
                cv.tool = PKInkingTool(.pen, color: uiColor, width: max(1, size))
            }
            if tool == "highlighter" || tool == "eraser-stroke" || tool == "eraser-pixel" || tool == "pen" {
                cv.isUserInteractionEnabled = true
            }
            call.resolve()
        }
    }

    @objc func setViewport(_ call: CAPPluginCall) {
        self.tx = CGFloat(call.getDouble("tx") ?? 0.0)
        self.ty = CGFloat(call.getDouble("ty") ?? 0.0)
        self.scale = max(0.05, CGFloat(call.getDouble("scale") ?? 1.0))
        let nextRect = parseRect(call.getObject("stageRect"))

        DispatchQueue.main.async {
            if nextRect != .zero, let cv = self.canvasView {
                self.stageRect = nextRect
                cv.frame = nextRect
            }
            call.resolve()
        }
    }

    @objc func setVisible(_ call: CAPPluginCall) {
        let visible = call.getBool("visible") ?? true
        DispatchQueue.main.async {
            self.canvasView?.isHidden = !visible
            call.resolve()
        }
    }

    @objc func clear(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            self.isSuppressingCallback = true
            self.canvasView?.drawing = PKDrawing()
            self.isSuppressingCallback = false
            call.resolve()
        }
    }

    private func createCanvasView(in webView: UIView) -> PKCanvasView {
        let cv = PKCanvasView(frame: webView.bounds)
        cv.isOpaque = false
        cv.backgroundColor = .clear
        cv.isScrollEnabled = false
        cv.drawingPolicy = .pencilOnly
        cv.delegate = self
        webView.addSubview(cv)
        self.canvasView = cv
        return cv
    }

    public func canvasViewDrawingDidChange(_ canvasView: PKCanvasView) {
        if isSuppressingCallback { return }
        let strokes = canvasView.drawing.strokes
        guard !strokes.isEmpty else { return }

        let safeScale = max(0.05, self.scale)
        let originTx = self.tx
        let originTy = self.ty
        let baseTs = Date().timeIntervalSince1970 * 1000.0

        var serializedStrokes: [[String: Any]] = []
        for pkStroke in strokes {
            var pts: [[String: Any]] = []
            for pt in pkStroke.path {
                let wx = (pt.location.x - originTx) / safeScale
                let wy = (pt.location.y - originTy) / safeScale
                let pressure = max(0.05, min(1.0, pt.force))
                let tiltDegX = Double(pt.altitude) * cos(Double(pt.azimuth)) * (180.0 / .pi)
                let tiltDegY = Double(pt.altitude) * sin(Double(pt.azimuth)) * (180.0 / .pi)
                pts.append([
                    "x": Double(wx),
                    "y": Double(wy),
                    "p": Double(pressure),
                    "tx": tiltDegX,
                    "ty": tiltDegY,
                    "t": baseTs + pt.timeOffset * 1000.0,
                ])
            }
            if !pts.isEmpty {
                serializedStrokes.append([
                    "tool": self.currentToolName,
                    "color": self.currentColorHex,
                    "size": Double(self.currentSize),
                    "opacity": Double(self.currentOpacity),
                    "points": pts,
                ])
            }
        }

        // Clear native PKDrawing after handing off lossless vector points to SlopNotes JS state
        isSuppressingCallback = true
        canvasView.drawing = PKDrawing()
        isSuppressingCallback = false

        if !serializedStrokes.isEmpty {
            notifyListeners("pencilKitStroke", data: ["strokes": serializedStrokes])
        }
    }

    private func parseRect(_ obj: JSObject?) -> CGRect {
        guard let obj = obj else { return .zero }
        let x = obj["x"] as? Double ?? 0
        let y = obj["y"] as? Double ?? 0
        let w = obj["width"] as? Double ?? 0
        let h = obj["height"] as? Double ?? 0
        return CGRect(x: x, y: y, width: w, height: h)
    }

    private func colorFromHex(_ hex: String, alpha: CGFloat) -> UIColor {
        var clean = hex.trimmingCharacters(in: .whitespacesAndNewlines)
        if clean.hasPrefix("#") { clean.removeFirst() }
        guard clean.count == 6, let rgbVal = UInt64(clean, radix: 16) else {
            return UIColor.black.withAlphaComponent(alpha)
        }
        let r = CGFloat((rgbVal >> 16) & 0xFF) / 255.0
        let g = CGFloat((rgbVal >> 8) & 0xFF) / 255.0
        let b = CGFloat(rgbVal & 0xFF) / 255.0
        return UIColor(red: r, green: g, blue: b, alpha: alpha)
    }
}
