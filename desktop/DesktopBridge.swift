import AppKit
import ApplicationServices
import CoreGraphics
import Foundation

func emit(_ obj: Any) {
    if let data = try? JSONSerialization.data(withJSONObject: obj, options: [.sortedKeys]), let out = String(data: data, encoding: .utf8) { print(out) }
    else { print("{\"error\":\"Unable to encode result\"}") }
}
func fail(_ message: String) -> Never { emit(["error": message]); exit(1) }
func attr(_ el: AXUIElement, _ name: String) -> CFTypeRef? {
    var value: CFTypeRef?
    guard AXUIElementCopyAttributeValue(el, name as CFString, &value) == .success else { return nil }
    return value
}
func string(_ el: AXUIElement, _ name: String) -> String { (attr(el,name) as? String ?? "").prefix(160).description }
func children(_ el: AXUIElement) -> [AXUIElement] { attr(el,kAXChildrenAttribute) as? [AXUIElement] ?? [] }
func axWindow(_ app: NSRunningApplication) -> AXUIElement {
    guard AXIsProcessTrusted() else { fail("Accessibility permission is required for the desktop bridge. Grant it in macOS System Settings only if approved.") }
    let root = AXUIElementCreateApplication(app.processIdentifier)
    guard let raw = attr(root,kAXFocusedWindowAttribute) ?? attr(root,kAXMainWindowAttribute), CFGetTypeID(raw) == AXUIElementGetTypeID() else { fail("No accessible window for the selected application.") }
    return unsafeBitCast(raw, to: AXUIElement.self)
}
func role(_ el: AXUIElement) -> String { string(el,kAXRoleAttribute) }
func secure(_ el: AXUIElement) -> Bool { let r = (role(el)+" "+string(el,kAXSubroleAttribute)+" "+string(el,kAXTitleAttribute)+" "+string(el,kAXDescriptionAttribute)).lowercased(); return r.contains("secure") || r.contains("password") || r.contains("passcode") || r.contains("credit card") }
func title(_ el: AXUIElement) -> String { string(el,kAXTitleAttribute) }
func find(_ root: AXUIElement, _ path: String) -> AXUIElement? {
    guard path == "0" || path.hasPrefix("0.") else { return nil }
    var el = root
    for part in path.split(separator:".").dropFirst() { guard let i=Int(part), i>=0, i<100 else { return nil }; let c=children(el); guard i<c.count else { return nil }; el=c[i] }
    return el
}
let args = Array(CommandLine.arguments.dropFirst())
guard let cmd = args.first else { fail("Command required") }
// Permission prompts are only requested by the explicit VS Code setup command.
if cmd == "permissions" || cmd == "request-accessibility" || cmd == "request-screen" {
    if cmd == "request-accessibility" && !AXIsProcessTrusted() {
        let options = [kAXTrustedCheckOptionPrompt.takeUnretainedValue() as String: true] as CFDictionary
        _ = AXIsProcessTrustedWithOptions(options)
    }
    if cmd == "request-screen" && !CGPreflightScreenCaptureAccess() { _ = CGRequestScreenCaptureAccess() }
    emit(["accessibility": AXIsProcessTrusted(), "screenRecording": CGPreflightScreenCaptureAccess()]); exit(0)
}
if cmd == "list" {
    var apps: [[String:String]] = NSWorkspace.shared.runningApplications.filter { $0.activationPolicy == .regular }.compactMap { a in guard let b=a.bundleIdentifier, let n=a.localizedName else { return nil }; return ["bundle":b,"name":n] }
    for b in ["com.apple.TextEdit","com.apple.Preview","com.apple.Safari","com.google.Chrome","com.apple.finder","com.apple.calculator"] where !apps.contains(where:{$0["bundle"]==b}) {
        if let url=NSWorkspace.shared.urlForApplication(withBundleIdentifier:b) { apps.append(["bundle":b,"name":url.deletingPathExtension().lastPathComponent]) }
    }
    emit(apps); exit(0)
}
guard args.count >= 2 else { fail("Selected application required") }
let bundle=args[1]
guard let app=NSRunningApplication.runningApplications(withBundleIdentifier:bundle).first else { fail("Selected application is not running. Activate it first.") }
if cmd == "window" {
    guard CGPreflightScreenCaptureAccess() else { fail("Screen Recording permission is required to capture the selected window.") }
    let windows = CGWindowListCopyWindowInfo([.optionOnScreenOnly,.excludeDesktopElements], kCGNullWindowID) as? [[String:Any]] ?? []
    let owned=windows.filter { ($0[kCGWindowOwnerPID as String] as? Int32)==app.processIdentifier && ($0[kCGWindowLayer as String] as? Int)==0 }
    guard let w=owned.first, let n=w[kCGWindowNumber as String] as? Int else { fail("No visible window for the selected application.") }
    emit(["windowId":n]);exit(0)
}
let window=axWindow(app)
if cmd == "inspect" {
    var nodes: [[String:Any]]=[]
    func walk(_ el:AXUIElement,_ path:String,_ depth:Int) {
        guard depth<=9,nodes.count<120,!secure(el) else { return }
        let r=role(el), t=title(el), d=string(el,kAXDescriptionAttribute)
        var entry:[String:Any] = ["id":path,"role":r,"title":t,"description":d]
        if r == "AXStaticText" { entry["text"]=string(el,kAXValueAttribute) }
        var settable: DarwinBoolean=false
        if AXUIElementIsAttributeSettable(el,kAXValueAttribute as CFString,&settable) == .success { entry["editable"]=settable.boolValue && ["AXTextField","AXTextArea","AXComboBox"].contains(r) }
        var actions:CFArray?
        if AXUIElementCopyActionNames(el,&actions) == .success { entry["pressable"]=(actions as? [String] ?? []).contains(kAXPressAction) }
        nodes.append(entry)
        for (i,c) in children(el).prefix(100).enumerated() { if nodes.count>=120 { break }; walk(c,path+"."+String(i),depth+1) }
    }
    walk(window,"0",0);emit(["window":title(window),"controls":nodes]);exit(0)
}
if cmd == "press" || cmd == "fill" {
    guard args.count>=6, title(window)==args[2], let el=find(window,args[3]), role(el)==args[4],title(el)==args[5],!secure(el) else { fail("Window or control changed; inspect again.") }
    var result:AXError
    if cmd=="press" { result=AXUIElementPerformAction(el,kAXPressAction as CFString) }
    else { guard args.count==7,["AXTextField","AXTextArea","AXComboBox"].contains(role(el)),args[6].count<=2000 else { fail("Control is not a supported ordinary text input.") };result=AXUIElementSetAttributeValue(el,kAXValueAttribute as CFString,args[6] as CFString) }
    guard result == .success else { fail("Selected application did not accept the accessibility action.") }
    emit(["ok":true]);exit(0)
}
fail("Unsupported desktop action")
