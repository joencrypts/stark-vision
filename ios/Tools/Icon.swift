// Run from ios with "swift Tools/Icon.swift". Match the desktop viewfinder mark.
import CoreGraphics
import Foundation
import ImageIO

let side = 1024
let space = CGColorSpace(name: CGColorSpace.sRGB)!
let context = CGContext(data: nil, width: side, height: side, bitsPerComponent: 8,
                        bytesPerRow: 0, space: space, bitmapInfo: CGImageAlphaInfo.noneSkipLast.rawValue)!
let ink = CGColor(red: 16 / 255, green: 20 / 255, blue: 22 / 255, alpha: 1)
let mint = CGColor(red: 156 / 255, green: 1, blue: 213 / 255, alpha: 1)
context.setFillColor(ink)
context.fill(CGRect(x: 0, y: 0, width: side, height: side))
context.translateBy(x: 512, y: 512)
context.scaleBy(x: 18, y: 18)
context.setLineCap(.round)
context.setLineJoin(.round)
context.setStrokeColor(mint)
context.setLineWidth(3.5)
for x: CGFloat in [-1, 1] {
    for y: CGFloat in [-1, 1] {
        context.saveGState()
        context.scaleBy(x: x, y: y)
        context.move(to: CGPoint(x: 6, y: 17))
        context.addLine(to: CGPoint(x: 12, y: 17))
        context.addArc(center: CGPoint(x: 12, y: 12), radius: 5, startAngle: .pi / 2,
                       endAngle: 0, clockwise: true)
        context.addLine(to: CGPoint(x: 17, y: 8))
        context.strokePath()
        context.restoreGState()
    }
}
context.setLineWidth(2.7)
context.move(to: CGPoint(x: -17, y: 0))
context.addQuadCurve(to: CGPoint(x: 17, y: 0), control: CGPoint(x: 0, y: 19))
context.addQuadCurve(to: CGPoint(x: -17, y: 0), control: CGPoint(x: 0, y: -19))
context.closePath()
context.strokePath()
context.setFillColor(mint)
context.fillEllipse(in: CGRect(x: -5.6, y: -5.6, width: 11.2, height: 11.2))
let destination = URL(fileURLWithPath: "StarkVision/Assets.xcassets/AppIcon.appiconset/StarkVision.png")
let writer = CGImageDestinationCreateWithURL(destination as CFURL, "public.png" as CFString, 1, nil)!
CGImageDestinationAddImage(writer, context.makeImage()!, nil)
precondition(CGImageDestinationFinalize(writer))
