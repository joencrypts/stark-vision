import json
import tempfile
import sys
import unittest
from pathlib import Path
from unittest.mock import patch, Mock

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))
from iphone import SetupError, target, check_build, main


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

    def test_multiple_phones_require_the_selected_identifier(self):
        second = dict(self.phone, identifier='second-core-id',
                      hardwareProperties=dict(self.phone['hardwareProperties'], udid='second-udid'))
        self.assertEqual(target([self.phone, second], 'second-core-id'), 'second-udid')
        self.assertEqual(target([second, self.phone], 'example'), 'example')
        with self.assertRaises(SetupError):
            target([second], 'example')

    def test_missing_developer_mode_is_not_ready(self):
        del self.phone['deviceProperties']['developerModeStatus']
        with self.assertRaisesRegex(SetupError, 'Developer Mode'):
            target([self.phone])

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

    @patch('sys.argv', ['iphone.py', '--confirm-install'])
    @patch('iphone.xcode_unavailable', return_value=False)
    def test_install_confirmation_stays_with_one_device(self, _):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        bundle = Path(tmp.name) / 'StarkVision.app'
        bundle.mkdir()
        (bundle / 'Info.plist').touch()

        def simulate(*args, **kwargs):
            if 'devices' in args:
                args[-1].write_text(json.dumps({'result': {'devices': [self.phone]}}))
            elif '-showBuildSettings' in args:
                return Mock(stdout=json.dumps([{'target': 'StarkVision', 'buildSettings': {
                    'DEVELOPMENT_TEAM': 'TESTING123', 'TARGET_BUILD_DIR': tmp.name,
                    'FULL_PRODUCT_NAME': 'StarkVision.app',
                }}]))

        for answer in ('', 'yes'):
            with self.subTest(answer=answer), patch('iphone.run', side_effect=simulate) as commands, \
                    patch('builtins.input', return_value=answer), patch('builtins.print'), \
                    patch('iphone.plistlib.load', return_value={}), \
                    patch('iphone.check_build', return_value='test.app'):
                main()
            calls = [c.args for c in commands.call_args_list]
            self.assertEqual(len([c for c in calls if 'devices' in c]), 1)
            device_calls = [c for c in calls if '--device' in c]
            if not answer:
                self.assertEqual(len(calls), 2)
                self.assertFalse(device_calls)
            else:
                self.assertEqual(len(device_calls), 2)
                self.assertTrue(all(c[c.index('--device') + 1] == 'example' for c in device_calls))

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
