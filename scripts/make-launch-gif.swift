#!/usr/bin/env swift

import AppKit
import ImageIO
import UniformTypeIdentifiers

let projectRoot = URL(fileURLWithPath: FileManager.default.currentDirectoryPath)
let uiURL = projectRoot.appendingPathComponent("apps/landing/assets/agent-micro-ui.png")
let iconURL = projectRoot.appendingPathComponent("apps/landing/assets/app-icon.png")
let outputURL = projectRoot.appendingPathComponent("apps/landing/assets/agent-micro-demo.gif")

guard let uiImage = NSImage(contentsOf: uiURL),
      let iconImage = NSImage(contentsOf: iconURL) else {
  fputs("Missing Agent Micro image assets.\n", stderr)
  exit(1)
}

let canvasWidth = 900
let canvasHeight = 506
let fps = 8
let seconds = 15
let frameCount = fps * seconds
let sceneFrameCount = frameCount / 4

guard let destination = CGImageDestinationCreateWithURL(
  outputURL as CFURL,
  UTType.gif.identifier as CFString,
  frameCount,
  nil
) else {
  fputs("Could not create GIF destination.\n", stderr)
  exit(1)
}

CGImageDestinationSetProperties(destination, [
  kCGImagePropertyGIFDictionary: [
    kCGImagePropertyGIFLoopCount: 0
  ]
] as CFDictionary)

let scenes = [
  (
    eyebrow: "MODEL",
    title: "Switch models\nwithout breaking flow.",
    detail: "Move between Codex models from one compact surface.",
    point: NSPoint(x: 401, y: 430),
    radius: NSSize(width: 42, height: 21)
  ),
  (
    eyebrow: "FAST MODE",
    title: "Toggle Fast\nin one click.",
    detail: "Change response speed without returning to the terminal.",
    point: NSPoint(x: 180, y: 221),
    radius: NSSize(width: 34, height: 34)
  ),
  (
    eyebrow: "APPROVALS",
    title: "Approve or decline\nfrom the pad.",
    detail: "Keep the agent moving while your focus stays on the work.",
    point: NSPoint(x: 246, y: 221),
    radius: NSSize(width: 34, height: 34)
  ),
  (
    eyebrow: "AGENTS 1–6",
    title: "Jump between\nsix agents.",
    detail: "The controls always follow the agent you selected.",
    point: NSPoint(x: 245, y: 95),
    radius: NSSize(width: 35, height: 35)
  )
]

func color(_ hex: UInt32, alpha: CGFloat = 1) -> NSColor {
  NSColor(
    calibratedRed: CGFloat((hex >> 16) & 0xff) / 255,
    green: CGFloat((hex >> 8) & 0xff) / 255,
    blue: CGFloat(hex & 0xff) / 255,
    alpha: alpha
  )
}

func roundedRect(_ rect: NSRect, radius: CGFloat, fill: NSColor, stroke: NSColor? = nil, lineWidth: CGFloat = 1) {
  let path = NSBezierPath(roundedRect: rect, xRadius: radius, yRadius: radius)
  fill.setFill()
  path.fill()
  if let stroke {
    stroke.setStroke()
    path.lineWidth = lineWidth
    path.stroke()
  }
}

func drawText(
  _ text: String,
  x: CGFloat,
  top: CGFloat,
  width: CGFloat,
  font: NSFont,
  color: NSColor,
  lineHeight: CGFloat? = nil,
  alpha: CGFloat = 1
) {
  let style = NSMutableParagraphStyle()
  style.lineBreakMode = .byWordWrapping
  if let lineHeight {
    style.minimumLineHeight = lineHeight
    style.maximumLineHeight = lineHeight
  }
  let attributes: [NSAttributedString.Key: Any] = [
    .font: font,
    .foregroundColor: color.withAlphaComponent(alpha),
    .paragraphStyle: style
  ]
  let attributed = NSAttributedString(string: text, attributes: attributes)
  let measured = attributed.boundingRect(
    with: NSSize(width: width, height: 500),
    options: [.usesLineFragmentOrigin, .usesFontLeading]
  )
  attributed.draw(
    with: NSRect(
      x: x,
      y: CGFloat(canvasHeight) - top - ceil(measured.height),
      width: width,
      height: ceil(measured.height)
    ),
    options: [.usesLineFragmentOrigin, .usesFontLeading]
  )
}

func smoothStep(_ value: CGFloat) -> CGFloat {
  let x = min(max(value, 0), 1)
  return x * x * (3 - 2 * x)
}

func sceneOpacity(frameInScene: Int, sceneIndex: Int) -> CGFloat {
  let fadeFrames = 5
  if frameInScene < fadeFrames && sceneIndex != 0 {
    return smoothStep(CGFloat(frameInScene + 1) / CGFloat(fadeFrames))
  }
  if frameInScene >= sceneFrameCount - fadeFrames {
    return smoothStep(CGFloat(sceneFrameCount - frameInScene) / CGFloat(fadeFrames))
  }
  return 1
}

let screenshotRect = NSRect(x: 472, y: 96, width: 356, height: 291)
let screenshotSource = NSRect(x: 0, y: 140, width: 558, height: 456)
let screenshotScale = screenshotRect.width / screenshotSource.width

for frameIndex in 0..<frameCount {
  autoreleasepool {
    guard let bitmap = NSBitmapImageRep(
      bitmapDataPlanes: nil,
      pixelsWide: canvasWidth,
      pixelsHigh: canvasHeight,
      bitsPerSample: 8,
      samplesPerPixel: 4,
      hasAlpha: true,
      isPlanar: false,
      colorSpaceName: .deviceRGB,
      bytesPerRow: 0,
      bitsPerPixel: 0
    ) else {
      return
    }

    NSGraphicsContext.saveGraphicsState()
    guard let graphics = NSGraphicsContext(bitmapImageRep: bitmap) else {
      NSGraphicsContext.restoreGraphicsState()
      return
    }
    NSGraphicsContext.current = graphics
    graphics.imageInterpolation = .high

    color(0xF5F8FC).setFill()
    NSRect(x: 0, y: 0, width: canvasWidth, height: canvasHeight).fill()

    color(0x1677FF, alpha: 0.045).setStroke()
    for x in stride(from: 18, through: canvasWidth, by: 32) {
      let path = NSBezierPath()
      path.move(to: NSPoint(x: x, y: 0))
      path.line(to: NSPoint(x: x, y: canvasHeight))
      path.lineWidth = 1
      path.stroke()
    }
    for y in stride(from: 18, through: canvasHeight, by: 32) {
      let path = NSBezierPath()
      path.move(to: NSPoint(x: 0, y: y))
      path.line(to: NSPoint(x: canvasWidth, y: y))
      path.lineWidth = 1
      path.stroke()
    }

    let halo = NSBezierPath(ovalIn: NSRect(x: 520, y: 70, width: 370, height: 370))
    color(0xA9C9EA, alpha: 0.22).setFill()
    halo.fill()

    let shadow = NSShadow()
    shadow.shadowColor = color(0x1E2C3D, alpha: 0.16)
    shadow.shadowBlurRadius = 28
    shadow.shadowOffset = NSSize(width: 0, height: -12)
    shadow.set()
    roundedRect(
      NSRect(x: 430, y: 24, width: 438, height: 458),
      radius: 42,
      fill: color(0xFFFFFF, alpha: 0.82),
      stroke: color(0x1677FF, alpha: 0.12)
    )
    NSGraphicsContext.current?.saveGraphicsState()
    NSShadow().set()

    uiImage.draw(
      in: screenshotRect,
      from: screenshotSource,
      operation: .sourceOver,
      fraction: 1,
      respectFlipped: true,
      hints: [.interpolation: NSImageInterpolation.high]
    )

    let sceneIndex = min(frameIndex / sceneFrameCount, scenes.count - 1)
    let frameInScene = frameIndex % sceneFrameCount
    let scene = scenes[sceneIndex]
    let opacity = sceneOpacity(frameInScene: frameInScene, sceneIndex: sceneIndex)
    let pulse = (sin(CGFloat(frameInScene) * .pi / 4) + 1) / 2

    var highlightPoint = scene.point
    if sceneIndex == 3 {
      let agentStep = (frameInScene / 5) % 4
      let agentPoints = [
        NSPoint(x: 245, y: 95),
        NSPoint(x: 325, y: 95),
        NSPoint(x: 245, y: 160),
        NSPoint(x: 325, y: 160)
      ]
      highlightPoint = agentPoints[agentStep]
    }

    let mappedX = screenshotRect.minX + highlightPoint.x * screenshotScale
    let mappedY = screenshotRect.maxY - highlightPoint.y * screenshotScale
    let ringWidth = (scene.radius.width * 2 + pulse * 10) * screenshotScale
    let ringHeight = (scene.radius.height * 2 + pulse * 10) * screenshotScale
    let ringRect = NSRect(
      x: mappedX - ringWidth / 2,
      y: mappedY - ringHeight / 2,
      width: ringWidth,
      height: ringHeight
    )

    let glowPath = NSBezierPath(ovalIn: ringRect.insetBy(dx: -7, dy: -7))
    color(0x1677FF, alpha: 0.12 * opacity).setFill()
    glowPath.fill()

    let ringPath = NSBezierPath(ovalIn: ringRect)
    ringPath.lineWidth = 3
    color(0x1677FF, alpha: 0.92 * opacity).setStroke()
    ringPath.stroke()

    let dotPath = NSBezierPath(ovalIn: NSRect(x: mappedX - 4, y: mappedY - 4, width: 8, height: 8))
    color(0x1677FF, alpha: opacity).setFill()
    dotPath.fill()

    iconImage.draw(
      in: NSRect(x: 48, y: 426, width: 42, height: 42),
      from: .zero,
      operation: .sourceOver,
      fraction: 1
    )
    drawText(
      "AGENT MICRO",
      x: 103,
      top: 47,
      width: 260,
      font: NSFont.monospacedSystemFont(ofSize: 13, weight: .bold),
      color: color(0x5E6C7A)
    )
    drawText(
      scene.eyebrow,
      x: 48,
      top: 142,
      width: 330,
      font: NSFont.monospacedSystemFont(ofSize: 12, weight: .bold),
      color: color(0x1677FF),
      alpha: opacity
    )
    drawText(
      scene.title,
      x: 46,
      top: 171,
      width: 350,
      font: NSFont.systemFont(ofSize: 37, weight: .bold),
      color: color(0x26313D),
      lineHeight: 40,
      alpha: opacity
    )
    drawText(
      scene.detail,
      x: 48,
      top: 283,
      width: 330,
      font: NSFont.systemFont(ofSize: 16, weight: .regular),
      color: color(0x687786),
      lineHeight: 23,
      alpha: opacity
    )

    roundedRect(
      NSRect(x: 48, y: 53, width: 272, height: 35),
      radius: 17.5,
      fill: color(0xFFFFFF, alpha: 0.78),
      stroke: color(0x1D2A38, alpha: 0.08)
    )
    drawText(
      "OPEN SOURCE  ·  macOS  ·  CODEX CLI",
      x: 64,
      top: 430,
      width: 250,
      font: NSFont.monospacedSystemFont(ofSize: 9.5, weight: .semibold),
      color: color(0x687786)
    )

    let segmentWidth: CGFloat = 73
    for index in 0..<4 {
      roundedRect(
        NSRect(x: 48 + CGFloat(index) * (segmentWidth + 7), y: 28, width: segmentWidth, height: 4),
        radius: 2,
        fill: index == sceneIndex ? color(0x1677FF) : color(0xBFC9D4)
      )
    }

    let badgeRect = NSRect(x: 742, y: 443, width: 100, height: 25)
    roundedRect(badgeRect, radius: 12.5, fill: color(0xFFFFFF, alpha: 0.9), stroke: color(0x1D2A38, alpha: 0.08))
    drawText(
      "15 SEC DEMO",
      x: 755,
      top: 47,
      width: 78,
      font: NSFont.monospacedSystemFont(ofSize: 9, weight: .bold),
      color: color(0x5E6C7A)
    )

    graphics.flushGraphics()
    NSGraphicsContext.restoreGraphicsState()

    guard let cgImage = bitmap.cgImage else {
      return
    }
    let frameDelay = frameIndex.isMultiple(of: 2) ? 0.12 : 0.13
    CGImageDestinationAddImage(destination, cgImage, [
      kCGImagePropertyGIFDictionary: [
        kCGImagePropertyGIFDelayTime: frameDelay,
        kCGImagePropertyGIFUnclampedDelayTime: frameDelay
      ]
    ] as CFDictionary)
  }
}

guard CGImageDestinationFinalize(destination) else {
  fputs("Could not finalize GIF.\n", stderr)
  exit(1)
}

let attributes = try FileManager.default.attributesOfItem(atPath: outputURL.path)
let byteCount = attributes[.size] as? NSNumber ?? 0
print("Created \(outputURL.path) (\(byteCount.intValue) bytes, \(frameCount) frames, \(seconds)s)")
