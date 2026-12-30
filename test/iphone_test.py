import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from iphone import SetupError, target, check_build


class PhoneTest(unittest.TestCase):
    def setUp(self):
        self.phone = {
            'hardwareProperties': {'udid': 'example', 'platform': 'iOS', 'deviceType': 'iPhone'},
            'connectionProperties': {'pairingState': 'paired', 'transportType': 'wired'},
            'deviceProperties': {'developerModeStatus': 'enabled'}
        }

    def test_select_one_paired_phone(self):
        self.assertEqual(target([self.phone]), 'example')
        for devices in ([], [self.phone, self.phone], [{}]):
            with self.assertRaises(SetupError):
                target(devices)
        with self.assertRaises(SetupError):
            target([self.phone], 'unrelated')

    def test_reject_inactive_and_untrusted(self):
        self.phone['connectionProperties']['transportType'] = 'localNetwork'
        with self.assertRaises(SetupError):
            target([self.phone])
        self.phone['connectionProperties']['tunnelState'] = 'connected'
        self.assertEqual(target([self.phone]), 'example')
        self.phone['deviceProperties']['developerModeStatus'] = 'disabled'
        with self.assertRaises(SetupError):
            target([self.phone])
        self.phone['deviceProperties']['developerModeStatus'] = 'enabled'
        self.phone['connectionProperties']['pairingState'] = 'unpaired'
        with self.assertRaises(SetupError):
            target([self.phone])

    def test_reject_simulator_and_missing_bluetooth(self):
        info = {
            'CFBundleIdentifier': 'test.app', 'CFBundleName': 'StarkVision',
            'CFBundleSupportedPlatforms': ['iPhoneOS'], 'MWDAT': {'TeamID': 'TEST'},
            'UIBackgroundModes': ['bluetooth-central', 'external-accessory'],
            'UISupportedExternalAccessoryProtocols': ['com.meta.ar.wearable']
        }
        self.assertEqual(check_build(info), 'test.app')
        for key in info:
            with self.assertRaises(SetupError):
                check_build({k: v for k, v in info.items() if k != key})
        info['CFBundleSupportedPlatforms'] = ['iPhoneSimulator']
        with self.assertRaises(SetupError):
            check_build(info)


if __name__ == '__main__':
    unittest.main()
