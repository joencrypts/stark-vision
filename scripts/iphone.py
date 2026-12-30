#!/usr/bin/env python3
"""Check or install a personal Bluetooth build on a single paired iPhone."""

import argparse
import json
import os
from pathlib import Path
import plistlib
import re
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parents[1]
IOS = ROOT / "ios"
PROJECT = IOS / "StarkVision.xcodeproj"
DEVELOPER = Path("/Applications/Xcode.app/Contents/Developer")


class SetupError(Exception):
    pass


def target(devices, selected=None):
    phones = []
    for device in devices:
        hw = device.get("hardwareProperties", {})
        link = device.get("connectionProperties", {})
        if hw.get("deviceType") != "iPhone" or hw.get("platform") != "iOS":
            continue
        if link.get("pairingState") != "paired" or not hw.get("udid"):
            continue
        if selected and selected not in (hw["udid"], device.get("identifier")):
            continue
        if link.get("tunnelState") == "connected" or link.get("transportType") == "wired":
            phones.append(device)
    if not phones:
        raise SetupError("Connect your iPhone by USB, unlock it, tap Trust and pair it in Xcode.")
    if len(phones) > 1:
        raise SetupError("Several iPhones are available. Choose one with --device and its UDID from Xcode.")
    phone = phones[0]
    state = phone.get("deviceProperties", {}).get("developerModeStatus")
    if state != "enabled":
        raise SetupError("Check Settings → Privacy & Security → Developer Mode on this iPhone. "
                         "Finish pairing in Xcode first if the option is missing.")
    return phone["hardwareProperties"]["udid"]


def check_build(info):
    modes = info.get("UIBackgroundModes", [])
    protocols = info.get("UISupportedExternalAccessoryProtocols", [])
    if not {"bluetooth-central", "external-accessory"}.issubset(modes) or "com.meta.ar.wearable" not in protocols:
        raise SetupError("This build lacks the Meta Bluetooth Classic configuration.")
    if info.get("CFBundleSupportedPlatforms") != ["iPhoneOS"] or info.get("CFBundleName") != "StarkVision":
        raise SetupError("Expected a physical iPhone build of Stark Vision.")
    if not info.get("CFBundleIdentifier") or not info.get("MWDAT", {}).get("TeamID"):
        raise SetupError("Choose a signing team for StarkVision in Xcode.")
    return info["CFBundleIdentifier"]


def run(*args, **kwargs):
    return subprocess.run(list(map(str, args)), check=True, cwd=IOS, **kwargs)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--device", help="UDID if more than one paired iPhone is connected")
    install = parser.add_mutually_exclusive_group()
    install.add_argument("--install", action="store_true", help="build, check, install and launch on the paired iPhone")
    install.add_argument("--confirm-install", action="store_true", help="ask before building for this exact iPhone")
    args = parser.parse_args()
    if "DEVELOPER_DIR" not in os.environ and DEVELOPER.is_dir():
        os.environ["DEVELOPER_DIR"] = str(DEVELOPER)
    if xcode_unavailable():
        raise SetupError("Finish installing Xcode from the Mac App Store. Open it once, set up iOS support "
                         "and add your Apple Account in Xcode → Settings → Apple Accounts.")
    with tempfile.TemporaryDirectory() as work:
        path = Path(work) / "devices.json"
        run("xcrun", "devicectl", "list", "devices", "--json-output", path, stdout=subprocess.DEVNULL)
        udid = target(json.loads(path.read_text())["result"]["devices"], args.device)
    print("Paired iPhone detected with Apple Developer Mode on.", flush=True)
    # Xcode resolves the team from Signing & Capabilities or the user's local xcconfig.
    base = ["xcodebuild", "-project", PROJECT, "-scheme", "StarkVision", "-configuration", "Debug",
            "-destination", "platform=iOS,id=" + udid, "-derivedDataPath", IOS / "DerivedData"]
    settings = json.loads(run(*base, "-showBuildSettings", "-json", stdout=subprocess.PIPE).stdout)
    product = next((row["buildSettings"] for row in settings if row["target"] == "StarkVision"), {})
    if not re.fullmatch(r"[A-Z0-9]{10}", product.get("DEVELOPMENT_TEAM", "")):
        raise SetupError("Open ios/StarkVision.xcodeproj, choose the StarkVision target, "
                         "then Signing & Capabilities → Team → Personal Team. Run once from Xcode to provision.")
    if product.get("CODE_SIGN_ENTITLEMENTS"):
        raise SetupError("Personal builds must use Bluetooth Classic. Remove local Wi-Fi entitlement overrides.")
    print("Bluetooth Classic Debug configuration selected.", flush=True)
    if args.confirm_install:
        try:
            choice = input("Build and install Stark Vision on this iPhone now? [y/N] ")
        except EOFError:
            choice = ""
        if choice.strip().lower() not in ("y", "yes"):
            print("No installation requested.")
            return
    elif not args.install:
        print("Check complete. Use --install to build and install. Meta AI permissions are checked in the app.")
        return
    # Provision through Xcode's UI. Never register devices or change the Apple account here.
    run(*base, "build")
    app = Path(product["TARGET_BUILD_DIR"]) / product["FULL_PRODUCT_NAME"]
    run("codesign", "--verify", "--strict", app)
    with (app / "Info.plist").open("rb") as stream:
        bundle = check_build(plistlib.load(stream))
    run("xcrun", "devicectl", "device", "install", "app", "--device", udid, app)
    run("xcrun", "devicectl", "device", "process", "launch", "--device", udid, bundle)
    print("Stark Vision launched. Choose Connect in Meta AI, then Choose provider → Direct → OpenAI.")


def xcode_unavailable():
    if sys.platform != "darwin":
        return True
    return subprocess.run(["xcrun", "--sdk", "iphoneos", "--show-sdk-path"],
                          stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL).returncode != 0


if __name__ == "__main__":
    try:
        main()
    except SetupError as error:
        sys.exit(str(error))
    except subprocess.CalledProcessError:
        sys.exit("The Apple tools stopped. Check Xcode's device, signing and build messages before retrying.")
