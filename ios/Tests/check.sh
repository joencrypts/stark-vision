#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
ulimit -c 0
plutil -lint Personal-Info.plist StarkVision/Info.plist Glasses.entitlements StarkVision.xcodeproj/project.pbxproj
xcrun swiftc -frontend -parse StarkVision/*.swift
python3 - <<'PYTHON'
import plistlib
import subprocess
from pathlib import Path
info = plistlib.loads(Path("StarkVision/Info.plist").read_bytes())
entitlements = plistlib.loads(Path("Glasses.entitlements").read_bytes())
assert "bluetooth-central" in info["UIBackgroundModes"] and info["NSBluetoothAlwaysUsageDescription"]
assert "_bonjour._tcp" in info["NSBonjourServices"] and info["NSLocalNetworkUsageDescription"]
assert info["MWDAT"]["AppLinkURLScheme"] == info["CFBundleURLTypes"][0]["CFBundleURLSchemes"][0] + "://"
assert info["MWDAT"]["Analytics"]["OptOut"]
assert entitlements["com.apple.developer.networking.HotspotConfiguration"]
assert entitlements["com.apple.developer.networking.wifi-info"]
personal = plistlib.loads(Path("Personal-Info.plist").read_bytes())
assert personal.pop("UISupportedExternalAccessoryProtocols") == ["com.meta.ar.wearable"]
personal["UIBackgroundModes"].remove("external-accessory")
assert personal == info, "The Personal Team plist should only add the two Classic entries"
assert "UISupportedExternalAccessoryProtocols" not in info and "external-accessory" not in info["UIBackgroundModes"]
project = plistlib.loads(subprocess.check_output([
    "plutil", "-convert", "xml1", "-o", "-", "StarkVision.xcodeproj/project.pbxproj"
]))
configs = {o["name"]: o["buildSettings"] for o in project["objects"].values()
           if o.get("isa") == "XCBuildConfiguration" and "INFOPLIST_FILE" in o["buildSettings"]}
assert configs["Debug"]["INFOPLIST_FILE"] == "Personal-Info.plist"
assert "CODE_SIGN_ENTITLEMENTS" not in configs["Debug"]
assert "CODE_SIGN_ENTITLEMENTS" not in Path("Settings.xcconfig").read_text()
assert configs["Release"]["INFOPLIST_FILE"] == "StarkVision/Info.plist"
assert configs["Release"]["CODE_SIGN_ENTITLEMENTS"] == "Glasses.entitlements"
print("Personal Team Bluetooth Classic and Release Wi-Fi configuration checks passed")
PYTHON
xcrun swiftc -swift-version 5 -parse-as-library StarkVision/CaptureFlow.swift Tests/CaptureFlowTests.swift -o "$work/capture"
"$work/capture"
xcrun swiftc -swift-version 5 -typecheck StarkVision/{Gateway,PairingStore,Session,DirectProvider}.swift
xcrun swiftc -swift-version 5 -parse-as-library StarkVision/Gateway.swift Tests/GatewayTests.swift -o "$work/check"
python3 Tests/fixture.py "$work/check"
xcrun swiftc -swift-version 5 -parse-as-library StarkVision/{Gateway,PairingStore,Session,DirectProvider}.swift \
  Tests/DirectProviderTests.swift -o "$work/direct"
"$work/direct"
