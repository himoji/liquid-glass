// Native Liquid Glass reference renderer.
// Shows the backdrop with one SwiftUI .glassEffect() capsule, steps it through the positions in bench/geometry.json
// (scene W x H pt, glass GW x GH pt, radius GR) and screencaptures the window at each step (2x on a Retina display).
// Usage: GlassRef <bg.png> <outdir> <regular|clear> <dark|light> <geometry.json>
import SwiftUI
import AppKit

let args = CommandLine.arguments
let bgPath = args[1], outDir = args[2], variant = args.count > 3 ? args[3] : "regular"
let scheme: ColorScheme = (args.count > 4 && args[4] == "light") ? .light : .dark
struct Geometry: Decodable { let W, H, GW, GH, GR: CGFloat; let positions: [[CGFloat]] }
let geo = try! JSONDecoder().decode(Geometry.self, from: Data(contentsOf: URL(fileURLWithPath: args[5])))
let W = geo.W, H = geo.H, GW = geo.GW, GH = geo.GH, GR = geo.GR
// positions (glass centre, in pt); the same list is used by the web harness
let positions: [CGPoint] = geo.positions.map { CGPoint(x: $0[0], y: $0[1]) }

final class Model: ObservableObject { @Published var i = -1 }
let model = Model()

struct Scene: View {
  @ObservedObject var m: Model
  let img = NSImage(contentsOfFile: bgPath)!
  var body: some View {
    let p = positions[max(m.i, 0)]
    ZStack(alignment: .topLeading) {
      Image(nsImage: img).resizable().frame(width: W, height: H)
      Color.clear
        .frame(width: GW, height: GH)
        .glassEffect(variant == "clear" ? .clear : .regular, in: .rect(cornerRadius: GR))
        .position(x: p.x, y: p.y)
        .opacity(m.i < 0 ? 0 : 1)
    }
    .frame(width: W, height: H)
    .ignoresSafeArea()
    .environment(\.colorScheme, scheme)
  }
}

final class AppDelegate: NSObject, NSApplicationDelegate {
  var win: NSWindow!
  var retries = 0
  func applicationDidFinishLaunching(_ n: Notification) {
    win = NSWindow(contentRect: NSRect(x: 80, y: 80, width: W, height: H),
                   styleMask: [.borderless], backing: .buffered, defer: false)
    win.contentView = NSHostingView(rootView: Scene(m: model))
    win.isOpaque = true
    win.hasShadow = false
    win.level = .floating
    win.makeKeyAndOrderFront(nil)
    NSApp.activate(ignoringOtherApps: true)
    win.appearance = NSAppearance(named: scheme == .light ? .aqua : .darkAqua)
    step(-1)
  }
  func step(_ i: Int) {
    model.i = i
    DispatchQueue.main.asyncAfter(deadline: .now() + 0.9) {
      let p = Process()
      p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
      p.arguments = ["-x", "-o", "-l", String(self.win.windowNumber), i < 0 ? outDir + "/bg.png" : String(format: "%@/f%02d.png", outDir, i)]
      try? p.run(); p.waitUntilExit()
      let path = i < 0 ? outDir + "/bg.png" : String(format: "%@/f%02d.png", outDir, i)
      if !FileManager.default.fileExists(atPath: path) && self.retries < 4 { self.retries += 1; self.step(i); return }
      self.retries = 0
      if i + 1 < positions.count { self.step(i + 1) } else { NSApp.terminate(nil) }
    }
  }
}

let app = NSApplication.shared
let d = AppDelegate()
app.delegate = d
app.setActivationPolicy(.regular)
app.run()
