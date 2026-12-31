"""Offline release checks with synthetic directory names and a tiny WASM module."""

from pathlib import Path
import subprocess
import sys
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from transport_paths import DATA, WASM, WORKER, check_paths, neutral_wasm, relative_worker, validate


ROOT = b'/' + b'Users/fixture/'
PORTS = ROOT + b'sdk/.kinoger-ports/'
SOURCE = b'crypto/openssl-1.1.1d/crypto/example.c'
HEADER = b'\0asm\1\0\0\0'
MEMORY = b'\x05\x03\x01\x00\x01'


def worker(path):
    name = path + DATA
    return (b'var PACKAGE_NAME="' + name + b'";'
            b'Module["addRunDependency"]("datafile_' + name + b'");'
            b'Module["removeRunDependency"]("datafile_' + name + b'");')


def module(payload):
    # The fixture stays below 128 bytes so all sizes fit in one LEB128 byte.
    data = b'\x01\x00\x41\x00\x0b' + bytes([len(payload)]) + payload
    return HEADER + MEMORY + b'\x0b' + bytes([len(data)]) + data


class TransportPaths(unittest.TestCase):
    def test_only_the_directory_changes_even_when_the_terminator_is_implicit(self):
        for end in (b'', b'\0extra'):
            original = module(b'start\0' + PORTS + SOURCE + end)
            result = neutral_wasm(original)
            self.assertEqual(len(result), len(original))
            self.assertNotIn(ROOT, result)
            self.assertEqual(original[:original.index(PORTS)], result[:original.index(PORTS)])
            self.assertEqual(original[original.index(SOURCE):], result[original.index(SOURCE):])
            self.assertEqual(neutral_wasm(result), result)
            validate({WASM: result, WORKER: worker(b'')})

    def test_unrecognized_paths_outside_a_source_filename_fail_closed(self):
        for data in (module(PORTS + b'other/file.c'), module(PORTS + SOURCE + b'.exe'),
                     HEADER + b'\0' + bytes([len(ROOT) + 1, len(ROOT)]) + ROOT):
            with self.assertRaises(ValueError):
                neutral_wasm(data)

    def test_all_three_worker_keys_must_agree(self):
        self.assertEqual(relative_worker(worker(ROOT)), worker(b''))
        with self.assertRaises(ValueError):
            relative_worker(worker(ROOT).replace(b'addRunDependency', b'other'))
        with self.assertRaises(ValueError):
            relative_worker(worker(ROOT).replace(ROOT, b'other/', 1))

    def test_packager_rejects_leaks_from_any_payload_entry(self):
        for path in (ROOT, b'C:\\' + b'Users\\fixture\\', b'/home/fixture/', b'/Volumes/project/'):
            with self.assertRaises(ValueError):
                validate({WASM: module(b'example'), WORKER: worker(b''), 'cover.bin': b'\0' + path})
        check_paths(WORKER, b'FS.mkdir("/home/web_user")')

    def test_invalid_module_cannot_be_packaged(self):
        with self.assertRaises(ValueError):
            neutral_wasm(module(b'data')[:-1])
        # Two memory sections are structurally parseable but invalid in WebAssembly.
        with self.assertRaises(subprocess.CalledProcessError):
            validate({WASM: HEADER + MEMORY + MEMORY, WORKER: worker(b'')})

    def test_test_fixtures_and_private_credentials_are_rejected(self):
        samples = [b'catalog.example.org', b'sb_' + b'secret_' + b'x' * 40,
                   b'"refresh_token":"' + b'x' * 50 + b'"', b'-----BEGIN ' + b'PRIVATE KEY-----']
        for value in samples:
            with self.assertRaisesRegex(ValueError, 'Private configuration'):
                validate({WASM: module(b'example'), WORKER: worker(b''), 'config': value})


if __name__ == '__main__':
    unittest.main()
