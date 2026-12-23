import AppKit
import CoreAudio
import CoreGraphics
import CoreMediaIO
import CoreServices
import Darwin
import Foundation
import ImageIO
import Vision

func jsonOut(_ obj: [String: Any]) {
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: []),
       let text = String(data: data, encoding: .utf8) {
        print(text)
    } else {
        print("{\"ok\":false}")
    }
}

func primaryScreenHeight() -> CGFloat {
    return NSScreen.screens.first?.frame.height ?? NSScreen.main?.frame.height ?? 0
}

func matchScreen(x: Double, y: Double, w: Double, h: Double) -> NSScreen? {
    let screens = NSScreen.screens
    guard !screens.isEmpty else { return NSScreen.main }
    if w <= 0 || h <= 0 { return screens.first }
    let pH = primaryScreenHeight()
    let cx = x + w * 0.5
    let cy = Double(pH) - (y + h * 0.5)
    for scr in screens {
        if scr.frame.contains(CGPoint(x: cx, y: cy)) {
            return scr
        }
    }
    for scr in screens {
        if abs(Double(scr.frame.width) - w) < 2.0 && abs(Double(scr.frame.height) - h) < 2.0 {
            return scr
        }
    }
    return screens.first
}

func cmdNotchInfo(_ args: [String]) {
    let x = args.count > 2 ? (Double(args[2]) ?? 0) : 0
    let y = args.count > 3 ? (Double(args[3]) ?? 0) : 0
    let w = args.count > 4 ? (Double(args[4]) ?? 0) : 0
    let h = args.count > 5 ? (Double(args[5]) ?? 0) : 0
    guard let scr = matchScreen(x: x, y: y, w: w, h: h) else {
        jsonOut(["ok": false, "hasNotch": false, "notchWidth": 0, "notchHeight": 0, "menuBarHeight": 0])
        return
    }
    var notchW: Double = 0
    var notchH: Double = 0
    var leftW: Double = 0
    var rightW: Double = 0
    let menuH = max(0.0, Double(scr.frame.maxY - scr.visibleFrame.maxY))
    if #available(macOS 12.0, *) {
        notchH = Double(scr.safeAreaInsets.top)
        if let left = scr.auxiliaryTopLeftArea, let right = scr.auxiliaryTopRightArea {
            leftW = Double(left.width)
            rightW = Double(right.width)
            notchW = max(0.0, Double(scr.frame.width) - leftW - rightW)
        }
    }
    let hasNotch = (notchH > 0.5 && notchW > 10.0) || (notchH >= 30.0)
    if hasNotch && notchW < 10.0 { notchW = 200.0 }

    // Measure unobstructed menu-bar clearance flanking physical notch via NSStatusWindowLevel (layer 25)
    let scrLeft = Double(scr.frame.origin.x)
    let scrRight = scrLeft + Double(scr.frame.width)
    let notchLeft = scrLeft + (Double(scr.frame.width) - notchW) * 0.5
    let notchRight = notchLeft + notchW
    var availLeftW = leftW > 0 ? leftW : max(0.0, notchLeft - scrLeft)
    var availRightW = rightW > 0 ? rightW : max(0.0, scrRight - notchRight)

    if hasNotch {
        let primaryH = Double(primaryScreenHeight())
        let cgTopY = primaryH - Double(scr.frame.origin.y + scr.frame.height)
        let myPid = ProcessInfo.processInfo.processIdentifier
        let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
        if let raw = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] {
            var maxLeftItemEnd = scrLeft
            var minRightItemStart = scrRight
            for w in raw {
                let layer = (w[kCGWindowLayer as String] as? Int) ?? -1
                if layer != 25 { continue }
                let pid = Int32((w[kCGWindowOwnerPID as String] as? Int) ?? 0)
                if pid == myPid { continue }
                guard let bDict = w[kCGWindowBounds as String] as? [String: Any],
                      let rect = CGRect(dictionaryRepresentation: bDict as CFDictionary) else { continue }
                if rect.width < 4 || rect.height < 6 || rect.width >= scr.frame.width * 0.62 { continue }
                if Double(rect.origin.y) < cgTopY - 4 || Double(rect.origin.y) > cgTopY + max(menuH, notchH) + 6 { continue }
                if Double(rect.midX) > notchRight + 4 {
                    minRightItemStart = min(minRightItemStart, Double(rect.origin.x))
                } else if Double(rect.midX) < notchLeft - 4 {
                    maxLeftItemEnd = max(maxLeftItemEnd, Double(rect.maxX))
                }
            }
            availRightW = max(0.0, min(availRightW, minRightItemStart - notchRight))
            availLeftW = max(0.0, min(availLeftW, notchLeft - maxLeftItemEnd))
        }
    }

    jsonOut([
        "ok": true,
        "hasNotch": hasNotch,
        "notchWidth": notchW,
        "notchHeight": hasNotch ? notchH : 0.0,
        "menuBarHeight": menuH,
        "leftWingWidth": leftW,
        "rightWingWidth": rightW,
        "availLeftWidth": availLeftW,
        "availRightWidth": availRightW
    ])
}

func listOnScreenWindows(skipPid: Int32) -> [[String: Any]] {
    let opts: CGWindowListOption = [.optionOnScreenOnly, .excludeDesktopElements]
    guard let raw = CGWindowListCopyWindowInfo(opts, kCGNullWindowID) as? [[String: Any]] else {
        return []
    }
    var results: [[String: Any]] = []
    for w in raw {
        let layer = (w[kCGWindowLayer as String] as? Int) ?? -1
        if layer != 0 { continue }
        let pid = Int32((w[kCGWindowOwnerPID as String] as? Int) ?? 0)
        if pid <= 0 || pid == skipPid { continue }
        let alpha = (w[kCGWindowAlpha as String] as? Double) ?? 1.0
        if alpha <= 0.02 { continue }
        guard let bDict = w[kCGWindowBounds as String] as? [String: Any],
              let rect = CGRect(dictionaryRepresentation: bDict as CFDictionary) else { continue }
        if rect.width < 40 || rect.height < 30 { continue }
        let proc = (w[kCGWindowOwnerName as String] as? String) ?? ""
        if proc == "Window Server" || proc == "Dock" || proc == "NotificationCenter" || proc == "ControlCenter" { continue }
        let title = (w[kCGWindowName as String] as? String) ?? ""
        results.append([
            "hwnd": String(pid),
            "pid": Int(pid),
            "process": proc,
            "title": title.isEmpty ? proc : title,
            "x": Int(rect.origin.x.rounded()),
            "y": Int(rect.origin.y.rounded()),
            "width": Int(rect.width.rounded()),
            "height": Int(rect.height.rounded()),
            "topmost": false,
            "ghost": false,
            "opacity": Int((alpha * 100.0).rounded())
        ])
    }
    return results
}

func cmdWindowAt(_ args: [String]) {
    guard args.count >= 4, let x = Double(args[2]), let y = Double(args[3]) else {
        jsonOut(["ok": false])
        return
    }
    let skipPid = args.count >= 5 ? (Int32(args[4]) ?? 0) : 0
    let wins = listOnScreenWindows(skipPid: skipPid)
    for w in wins {
        let wx = Double(w["x"] as? Int ?? 0)
        let wy = Double(w["y"] as? Int ?? 0)
        let ww = Double(w["width"] as? Int ?? 0)
        let wh = Double(w["height"] as? Int ?? 0)
        if x >= wx && x <= wx + ww && y >= wy && y <= wy + wh {
            var out = w
            out["ok"] = true
            jsonOut(out)
            return
        }
    }
    jsonOut(["ok": false])
}

func cmdWindowList(_ args: [String]) {
    let skipPid = args.count >= 3 ? (Int32(args[2]) ?? 0) : 0
    let wins = Array(listOnScreenWindows(skipPid: skipPid).prefix(20))
    jsonOut(["ok": true, "windows": wins])
}

func cmdForeground() {
    guard let app = NSWorkspace.shared.frontmostApplication else {
        jsonOut(["ok": false, "fullscreen": false])
        return
    }
    let pid = app.processIdentifier
    let procName = app.localizedName ?? app.bundleURL?.deletingPathExtension().lastPathComponent ?? ""
    let wins = listOnScreenWindows(skipPid: 0).filter { ($0["pid"] as? Int) == Int(pid) }
    let topWin = wins.first
    let title = (topWin?["title"] as? String) ?? procName
    var isFs = false
    if let tw = topWin {
        let wx = Double(tw["x"] as? Int ?? 0)
        let wy = Double(tw["y"] as? Int ?? 0)
        let ww = Double(tw["width"] as? Int ?? 0)
        let wh = Double(tw["height"] as? Int ?? 0)
        if let scr = matchScreen(x: wx, y: wy, w: ww, h: wh) {
            if ww >= Double(scr.frame.width) - 2 && wh >= Double(scr.frame.height) - 2 {
                isFs = true
            }
        }
    }
    jsonOut([
        "ok": true,
        "hwnd": String(pid),
        "pid": Int(pid),
        "process": procName,
        "title": title,
        "fullscreen": isFs
    ])
}

func cmdFocusPid(_ args: [String]) {
    guard args.count >= 3, let pid = Int32(args[2]), pid > 0 else {
        jsonOut(["ok": false])
        return
    }
    guard let running = NSRunningApplication(processIdentifier: pid) else {
        jsonOut(["ok": false])
        return
    }
    let ok: Bool
    if #available(macOS 14.0, *) {
        ok = running.activate(options: [.activateAllWindows])
    } else {
        ok = running.activate(options: [.activateAllWindows, .activateIgnoringOtherApps])
    }
    jsonOut(["ok": ok])
}

func cmdPrivacy() {
    var micOn = false
    var camOn = false

    // Check CoreAudio input devices
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDevices,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var dataSize: UInt32 = 0
    if AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &dataSize) == noErr {
        let count = Int(dataSize) / MemoryLayout<AudioDeviceID>.size
        var devices = [AudioDeviceID](repeating: 0, count: count)
        if AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &dataSize, &devices) == noErr {
            for dev in devices {
                var streamAddr = AudioObjectPropertyAddress(
                    mSelector: kAudioDevicePropertyStreams,
                    mScope: kAudioObjectPropertyScopeInput,
                    mElement: kAudioObjectPropertyElementMain
                )
                var streamSize: UInt32 = 0
                if AudioObjectGetPropertyDataSize(dev, &streamAddr, 0, nil, &streamSize) != noErr || streamSize == 0 {
                    continue
                }
                var runAddr = AudioObjectPropertyAddress(
                    mSelector: kAudioDevicePropertyDeviceIsRunningSomewhere,
                    mScope: kAudioObjectPropertyScopeGlobal,
                    mElement: kAudioObjectPropertyElementMain
                )
                var isRunning: UInt32 = 0
                var runSize = UInt32(MemoryLayout<UInt32>.size)
                if AudioObjectGetPropertyData(dev, &runAddr, 0, nil, &runSize, &isRunning) == noErr && isRunning != 0 {
                    micOn = true
                    break
                }
            }
        }
    }

    // Check CoreMediaIO camera devices
    var camAddr = CMIOObjectPropertyAddress(
        mSelector: CMIOObjectPropertySelector(kCMIOHardwarePropertyDevices),
        mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal),
        mElement: CMIOObjectPropertyElement(0)
    )
    var camSize: UInt32 = 0
    if CMIOObjectGetPropertyDataSize(CMIOObjectID(kCMIOObjectSystemObject), &camAddr, 0, nil, &camSize) == noErr && camSize > 0 {
        let count = Int(camSize) / MemoryLayout<CMIODeviceID>.size
        var cams = [CMIODeviceID](repeating: 0, count: count)
        var used: UInt32 = 0
        if CMIOObjectGetPropertyData(CMIOObjectID(kCMIOObjectSystemObject), &camAddr, 0, nil, camSize, &used, &cams) == noErr {
            for cam in cams {
                var runAddr = CMIOObjectPropertyAddress(
                    mSelector: CMIOObjectPropertySelector(kCMIODevicePropertyDeviceIsRunningSomewhere),
                    mScope: CMIOObjectPropertyScope(kCMIOObjectPropertyScopeGlobal),
                    mElement: CMIOObjectPropertyElement(0)
                )
                var running: UInt32 = 0
                var outUsed: UInt32 = 0
                if CMIOObjectGetPropertyData(cam, &runAddr, 0, nil, UInt32(MemoryLayout<UInt32>.size), &outUsed, &running) == noErr && running != 0 {
                    camOn = true
                    break
                }
            }
        }
    }

    jsonOut(["ok": true, "mic": micOn, "cam": camOn])
}

func getDeviceStringProp(_ dev: AudioDeviceID, selector: AudioObjectPropertySelector) -> String {
    var addr = AudioObjectPropertyAddress(
        mSelector: selector,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var cfStr: Unmanaged<CFString>?
    var size = UInt32(MemoryLayout<Unmanaged<CFString>?>.size)
    if AudioObjectGetPropertyData(dev, &addr, 0, nil, &size, &cfStr) == noErr, let unm = cfStr {
        return unm.takeRetainedValue() as String
    }
    return ""
}

func defaultOutputDeviceId() -> AudioDeviceID {
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDefaultOutputDevice,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var dev: AudioDeviceID = 0
    var size = UInt32(MemoryLayout<AudioDeviceID>.size)
    AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &size, &dev)
    return dev
}

func cmdAudioDevices() {
    let activeId = defaultOutputDeviceId()
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDevices,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var dataSize: UInt32 = 0
    var list: [[String: Any]] = []
    if AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &dataSize) == noErr {
        let count = Int(dataSize) / MemoryLayout<AudioDeviceID>.size
        var devices = [AudioDeviceID](repeating: 0, count: count)
        if AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &dataSize, &devices) == noErr {
            for dev in devices {
                var outAddr = AudioObjectPropertyAddress(
                    mSelector: kAudioDevicePropertyStreams,
                    mScope: kAudioObjectPropertyScopeOutput,
                    mElement: kAudioObjectPropertyElementMain
                )
                var outSize: UInt32 = 0
                if AudioObjectGetPropertyDataSize(dev, &outAddr, 0, nil, &outSize) != noErr || outSize == 0 {
                    continue
                }
                let uid = getDeviceStringProp(dev, selector: kAudioDevicePropertyDeviceUID)
                let name = getDeviceStringProp(dev, selector: kAudioObjectPropertyName)
                if uid.isEmpty || name.isEmpty { continue }
                list.append([
                    "id": uid,
                    "name": name,
                    "active": dev == activeId
                ])
            }
        }
    }
    let activeUid = activeId != 0 ? getDeviceStringProp(activeId, selector: kAudioDevicePropertyDeviceUID) : ""
    jsonOut(["ok": true, "activeDeviceId": activeUid, "devices": list])
}

func cmdAudioSetDevice(_ args: [String]) {
    guard args.count >= 3 else {
        jsonOut(["ok": false])
        return
    }
    let targetUid = args[2]
    var addr = AudioObjectPropertyAddress(
        mSelector: kAudioHardwarePropertyDevices,
        mScope: kAudioObjectPropertyScopeGlobal,
        mElement: kAudioObjectPropertyElementMain
    )
    var dataSize: UInt32 = 0
    guard AudioObjectGetPropertyDataSize(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &dataSize) == noErr else {
        jsonOut(["ok": false])
        return
    }
    let count = Int(dataSize) / MemoryLayout<AudioDeviceID>.size
    var devices = [AudioDeviceID](repeating: 0, count: count)
    guard AudioObjectGetPropertyData(AudioObjectID(kAudioObjectSystemObject), &addr, 0, nil, &dataSize, &devices) == noErr else {
        jsonOut(["ok": false])
        return
    }
    for dev in devices {
        let uid = getDeviceStringProp(dev, selector: kAudioDevicePropertyDeviceUID)
        if uid == targetUid {
            var devVar = dev
            var defAddr = AudioObjectPropertyAddress(
                mSelector: kAudioHardwarePropertyDefaultOutputDevice,
                mScope: kAudioObjectPropertyScopeGlobal,
                mElement: kAudioObjectPropertyElementMain
            )
            let status = AudioObjectSetPropertyData(AudioObjectID(kAudioObjectSystemObject), &defAddr, 0, nil, UInt32(MemoryLayout<AudioDeviceID>.size), &devVar)
            if status == noErr {
                cmdAudioDevices()
            } else {
                jsonOut(["ok": false])
            }
            return
        }
    }
    jsonOut(["ok": false])
}

typealias DSGetBrightnessFn = @convention(c) (CGDirectDisplayID, UnsafeMutablePointer<Float>) -> Int32
typealias DSSetBrightnessFn = @convention(c) (CGDirectDisplayID, Float) -> Int32
typealias DSCanChangeFn = @convention(c) (CGDirectDisplayID) -> Bool

func loadDisplayServices() -> (DSGetBrightnessFn?, DSSetBrightnessFn?, DSCanChangeFn?) {
    guard let handle = dlopen("/System/Library/PrivateFrameworks/DisplayServices.framework/DisplayServices", RTLD_LAZY) else {
        return (nil, nil, nil)
    }
    let g = dlsym(handle, "DisplayServicesGetBrightness").map { unsafeBitCast($0, to: DSGetBrightnessFn.self) }
    let s = dlsym(handle, "DisplayServicesSetBrightness").map { unsafeBitCast($0, to: DSSetBrightnessFn.self) }
    let c = dlsym(handle, "DisplayServicesCanChangeBrightness").map { unsafeBitCast($0, to: DSCanChangeFn.self) }
    return (g, s, c)
}

func cmdBrightnessGet() {
    let (getFn, _, canFn) = loadDisplayServices()
    guard let getB = getFn else {
        jsonOut(["ok": true, "monitors": []])
        return
    }
    var displays = [CGDirectDisplayID](repeating: 0, count: 8)
    var count: UInt32 = 0
    CGGetOnlineDisplayList(8, &displays, &count)
    var monitors: [[String: Any]] = []
    for i in 0..<Int(count) {
        let did = displays[i]
        if let can = canFn, !can(did) { continue }
        var val: Float = 0
        if getB(did, &val) == 0 {
            let pct = max(0, min(100, Int((val * 100.0).rounded())))
            monitors.append([
                "id": String(did),
                "name": CGDisplayIsBuiltin(did) != 0 ? "Built-in Display" : "Display \(did)",
                "value": pct,
                "brightness": pct
            ])
        }
    }
    jsonOut(["ok": true, "monitors": monitors])
}

func cmdBrightnessSet(_ args: [String]) {
    guard args.count >= 4, let valPct = Double(args[3]) else {
        jsonOut(["ok": false])
        return
    }
    let (_, setFn, canFn) = loadDisplayServices()
    guard let setB = setFn else {
        jsonOut(["ok": false, "unsupported": true])
        return
    }
    let targetId = args[2]
    let level = Float(max(0.0, min(1.0, valPct / 100.0)))
    var displays = [CGDirectDisplayID](repeating: 0, count: 8)
    var count: UInt32 = 0
    CGGetOnlineDisplayList(8, &displays, &count)
    var updated = false
    for i in 0..<Int(count) {
        let did = displays[i]
        if let can = canFn, !can(did) { continue }
        if targetId == "all" || targetId == String(did) {
            if setB(did, level) == 0 {
                updated = true
            }
        }
    }
    jsonOut(["ok": updated])
}

func cmdOcr(_ args: [String]) {
    guard args.count >= 3 else {
        jsonOut(["ok": false, "error": "Missing image path."])
        return
    }
    let imgUrl = URL(fileURLWithPath: args[2])
    guard let src = CGImageSourceCreateWithURL(imgUrl as CFURL, nil),
          let cgImg = CGImageSourceCreateImageAtIndex(src, 0, nil) else {
        jsonOut(["ok": false, "error": "Failed to read image."])
        return
    }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = true
    if args.count >= 4 && !args[3].isEmpty {
        req.recognitionLanguages = [args[3] == "tr" ? "tr-TR" : "en-US", "en-US"]
    }
    let handler = VNImageRequestHandler(cgImage: cgImg, options: [:])
    do {
        try handler.perform([req])
        let lines = (req.results ?? []).compactMap { $0.topCandidates(1).first?.string }
        jsonOut(["ok": true, "text": lines.joined(separator: "\n"), "lines": lines, "lang": "vision"])
    } catch {
        jsonOut(["ok": false, "error": error.localizedDescription])
    }
}

func cmdCaptureRect(_ args: [String]) {
    guard args.count >= 7,
          let x = Double(args[2]),
          let y = Double(args[3]),
          let w = Double(args[4]),
          let h = Double(args[5]) else {
        jsonOut(["ok": false])
        return
    }
    let outPath = args[6]
    let p = Process()
    p.executableURL = URL(fileURLWithPath: "/usr/sbin/screencapture")
    p.arguments = ["-x", "-R", "\(Int(x.rounded())),\(Int(y.rounded())),\(max(1, Int(w.rounded()))),\(max(1, Int(h.rounded())))", outPath]
    do {
        try p.run()
        p.waitUntilExit()
        jsonOut(["ok": p.terminationStatus == 0 && FileManager.default.fileExists(atPath: outPath)])
    } catch {
        jsonOut(["ok": false])
    }
}

func cmdMediaNowPlaying() {
    guard let handle = dlopen("/System/Library/PrivateFrameworks/MediaRemote.framework/MediaRemote", RTLD_LAZY),
          let infoSym = dlsym(handle, "MRMediaRemoteGetNowPlayingInfo") else {
        jsonOut(["ok": false, "active": false, "is_playing": false])
        return
    }
    typealias MRInfoBlock = @convention(block) (CFDictionary?) -> Void
    typealias MRPlayingBlock = @convention(block) (Bool) -> Void
    typealias MRGetInfoFn = @convention(c) (DispatchQueue, MRInfoBlock) -> Void
    typealias MRGetPlayingFn = @convention(c) (DispatchQueue, MRPlayingBlock) -> Void

    let getInfo = unsafeBitCast(infoSym, to: MRGetInfoFn.self)
    let getPlaying = dlsym(handle, "MRMediaRemoteGetNowPlayingApplicationIsPlaying").map {
        unsafeBitCast($0, to: MRGetPlayingFn.self)
    }

    let q = DispatchQueue(label: "com.lumadock.mediaremote")
    let semInfo = DispatchSemaphore(value: 0)
    var infoDict: [String: Any] = [:]
    let infoHandler: MRInfoBlock = { dict in
        if let d = dict as? [String: Any] {
            infoDict = d
        }
        semInfo.signal()
    }
    getInfo(q, infoHandler)
    _ = semInfo.wait(timeout: .now() + 0.45)

    var appIsPlaying = false
    if let gp = getPlaying {
        let semPlay = DispatchSemaphore(value: 0)
        let playHandler: MRPlayingBlock = { playing in
            appIsPlaying = playing
            semPlay.signal()
        }
        gp(q, playHandler)
        _ = semPlay.wait(timeout: .now() + 0.35)
    }

    let title = (infoDict["kMRMediaRemoteNowPlayingInfoTitle"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    if title.isEmpty {
        jsonOut(["ok": true, "active": false, "is_playing": false])
        return
    }
    let artist = (infoDict["kMRMediaRemoteNowPlayingInfoArtist"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let album = (infoDict["kMRMediaRemoteNowPlayingInfoAlbum"] as? String ?? "").trimmingCharacters(in: .whitespacesAndNewlines)
    let elapsedSec = (infoDict["kMRMediaRemoteNowPlayingInfoElapsedTime"] as? NSNumber)?.doubleValue ?? 0.0
    let durationSec = (infoDict["kMRMediaRemoteNowPlayingInfoDuration"] as? NSNumber)?.doubleValue ?? 0.0
    let rate = (infoDict["kMRMediaRemoteNowPlayingInfoPlaybackRate"] as? NSNumber)?.doubleValue ?? 0.0
    let isPlaying = appIsPlaying || rate > 0.05

    jsonOut([
        "ok": true,
        "active": true,
        "is_playing": isPlaying,
        "title": title,
        "artist": artist,
        "album": album,
        "position": max(0, Int((elapsedSec * 1000.0).rounded())),
        "duration": max(0, Int((durationSec * 1000.0).rounded())),
        "app": "NowPlaying"
    ])
}

func cmdMediaCommand(_ args: [String]) {
    guard args.count >= 3,
          let handle = dlopen("/System/Library/PrivateFrameworks/MediaRemote.framework/MediaRemote", RTLD_LAZY),
          let sym = dlsym(handle, "MRMediaRemoteSendCommand") else {
        jsonOut(["ok": false])
        return
    }
    typealias MRSendCmdFn = @convention(c) (UInt32, CFDictionary?) -> Bool
    let sendCmd = unsafeBitCast(sym, to: MRSendCmdFn.self)
    let op = args[2].lowercased()
    let code: UInt32
    switch op {
    case "play": code = 0
    case "pause": code = 1
    case "playpause", "toggle": code = 2
    case "stop": code = 3
    case "next": code = 4
    case "previous", "prev": code = 5
    default:
        jsonOut(["ok": false])
        return
    }
    let ok = sendCmd(code, nil)
    jsonOut(["ok": ok])
}

/// May LumaDock steer this app? Without "ask" the question is only looked up: no window ever opens.
func cmdAutomation(_ args: [String]) {
    guard args.count >= 3 else { jsonOut(["ok": false]); return }
    let bundleId = args[2]
    let ask = args.count > 3 && args[3] == "ask"
    guard !NSRunningApplication.runningApplications(withBundleIdentifier: bundleId).isEmpty else {
        jsonOut(["ok": true, "state": "closed"])
        return
    }
    let target = NSAppleEventDescriptor(bundleIdentifier: bundleId)
    guard let desc = target.aeDesc else { jsonOut(["ok": false]); return }
    let status = AEDeterminePermissionToAutomateTarget(desc, typeWildCard, typeWildCard, ask)
    let state: String
    switch status {
    case noErr: state = "granted"
    case OSStatus(-1743): state = "denied"   // errAEEventNotPermitted
    case OSStatus(-1744): state = "ask"      // errAEEventWouldRequireUserConsent
    case OSStatus(-600): state = "closed"    // procNotFound
    default: state = "denied"
    }
    jsonOut(["ok": true, "state": state])
}

let argv = CommandLine.arguments
let cmd = argv.count > 1 ? argv[1] : ""
switch cmd {
case "notch-info":
    cmdNotchInfo(argv)
case "window-at":
    cmdWindowAt(argv)
case "window-list":
    cmdWindowList(argv)
case "foreground":
    cmdForeground()
case "focus-pid":
    cmdFocusPid(argv)
case "privacy":
    cmdPrivacy()
case "audio-devices":
    cmdAudioDevices()
case "audio-set-device":
    cmdAudioSetDevice(argv)
case "brightness-get":
    cmdBrightnessGet()
case "brightness-set":
    cmdBrightnessSet(argv)
case "ocr":
    cmdOcr(argv)
case "capture-rect":
    cmdCaptureRect(argv)
case "media-nowplaying":
    cmdMediaNowPlaying()
case "media-command":
    cmdMediaCommand(argv)
case "automation":
    cmdAutomation(argv)
default:
    jsonOut(["ok": false, "error": "Unknown command"])
}
