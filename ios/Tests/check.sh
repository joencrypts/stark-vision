#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/.."
work=$(mktemp -d)
trap 'rm -r "$work"' EXIT
ulimit -c 0
plutil -lint StarkVision/Info.plist Glasses.entitlements StarkVision.xcodeproj/project.pbxproj
xcrun swiftc -frontend -parse StarkVision/*.swift
xcrun swiftc -swift-version 5 -typecheck StarkVision/{Gateway,PairingStore,Session,DirectProvider}.swift
xcrun swiftc -swift-version 5 -parse-as-library StarkVision/Gateway.swift Tests/GatewayTests.swift -o "$work/check"
python3 Tests/fixture.py "$work/check"
xcrun swiftc -swift-version 5 -parse-as-library StarkVision/{Gateway,PairingStore,Session,DirectProvider}.swift \
  Tests/DirectProviderTests.swift -o "$work/direct"
"$work/direct"
