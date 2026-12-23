"""Publishing must reject mixed versions and altered installer payloads before SSH."""
import base64
import gzip
import hashlib
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import yaml


class PublicationContract(unittest.TestCase):
    def test_valid_pair_and_rejected_manifests(self):
        for channel, mutation in [(c, m) for c in ['dev', 'prod'] for m in ['none', 'version', 'checksum', 'size', 'url', 'arch-version', 'arch-checksum', 'missing-map', 'bad-size', 'bad-digest', 'short-map']]:
            with self.subTest(channel=channel, mutation=mutation), tempfile.TemporaryDirectory() as temporary:
                root = Path(temporary)
                for platform, manifest, suffix in [('ubuntu', 'latest-linux.yml', '-linux-amd64.deb'), ('windows', 'latest.yml', '-win-x64.exe'), ('arch', 'latest-linux.yml', '-linux-x64.pacman')]:
                    folder = root / platform
                    folder.mkdir()
                    version = '2.0.24-ohmycode.4' if (mutation == 'version' and platform == 'windows') or (mutation == 'arch-version' and platform == 'arch') else '2.0.24-ohmycode.5'
                    name = f'ohmycode-{channel}-{version}{suffix}'
                    payload = b'test installer payload'
                    (folder / name).write_bytes(payload)
                    entry = {'url': name, 'size': len(payload), 'sha512': base64.b64encode(hashlib.sha512(payload).digest()).decode()}
                    if platform == 'arch' and mutation == 'arch-checksum': entry['sha512'] = 'tampered'
                    if platform == 'windows':
                        chunks = [payload[:5], payload[5:]]
                        sizes = [len(chunk) for chunk in chunks]
                        checksums = [base64.b64encode(hashlib.blake2b(chunk, digest_size=18).digest()).decode() for chunk in chunks]
                        if mutation == 'bad-size': sizes[0] += 1
                        if mutation == 'bad-digest': checksums.reverse()
                        if mutation == 'short-map': checksums.pop()
                        if mutation != 'missing-map':
                            blockmap = {'version': '2', 'files': [{'name': 'file', 'offset': 0, 'sizes': sizes, 'checksums': checksums}]}
                            (folder / (name + '.blockmap')).write_bytes(gzip.compress(json.dumps(blockmap).encode()))
                        if mutation == 'checksum': entry['sha512'] = 'tampered'
                        if mutation == 'size': entry['size'] += 1
                        if mutation == 'url': entry['url'] = '../installer.exe'
                    (folder / manifest).write_text(yaml.safe_dump({'version': version, 'files': [entry]}))
                result = subprocess.run([sys.executable, str(Path(__file__).with_name('publish-ohmycode-updates.py')), '--channel', channel, '--ubuntu', str(root / 'ubuntu'), '--windows', str(root / 'windows'), '--arch', str(root / 'arch'), '--notes', 'Test release', '--check-only'], capture_output=True, text=True)
                self.assertEqual(result.returncode == 0, mutation == 'none', result.stderr)
                if mutation != 'none':
                    continue
                self.assertIn('Verified Windows and Ubuntu', result.stdout)
                if channel == 'prod':
                    for stage in (0, 10, 25, 50, 100):
                        staged = subprocess.run([*result.args, '--rollout', str(stage)], capture_output=True, text=True)
                        self.assertEqual(staged.returncode, 0, staged.stderr)
                        self.assertIn(f'latest.yml: {stage}% (1 packages)', staged.stdout)
                        self.assertIn(f'latest-linux.yml: {stage}% (2 packages)', staged.stdout)
                    for stage in ('-1', '101', 'bogus'):
                        invalid = subprocess.run([*result.args, '--rollout', stage], capture_output=True, text=True)
                        self.assertNotEqual(invalid.returncode, 0)
                    for source in root.glob('*/latest*.yml'):
                        self.assertNotIn('stagingPercentage', yaml.safe_load(source.read_text()))


if __name__ == '__main__':
    unittest.main()
