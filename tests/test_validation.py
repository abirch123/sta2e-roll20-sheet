"""Exercise the release gate without recursively launching the browser suite."""
from contextlib import redirect_stdout
from hashlib import sha256
from io import StringIO
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import validate


class ReleaseValidation(unittest.TestCase):
    def setUp(self):
        directory = TemporaryDirectory()
        self.addCleanup(directory.cleanup)
        self.out = Path(directory.name)
        self.log = StringIO()
        capture = redirect_stdout(self.log)
        capture.__enter__()
        self.addCleanup(capture.__exit__, None, None, None)

    @patch("validate.check_play")
    def test_failed_checks_leave_no_release_or_pass_report(self, play):
        play.side_effect = subprocess.CalledProcessError(1, "browser check")
        with self.assertRaises(subprocess.CalledProcessError):
            validate.validate("rc1", out=self.out)
        self.assertEqual(list(self.out.iterdir()), [])
        self.assertNotIn("Local checks passed", self.log.getvalue())

    @patch("validate.check_play")
    def test_verify_rejects_missing_modified_and_mixed_editions_before_testing(self, play):
        pair = validate.package(self.out, "rc1")
        pro = pair["Pro-Elite"]
        pro.unlink()
        with self.assertRaisesRegex(ValueError, "Missing release file"):
            validate.validate("rc1", verify_dir=self.out)
        pro.write_bytes(b"damaged archive")
        with self.assertRaisesRegex(ValueError, "differs"):
            validate.validate("rc1", verify_dir=self.out)
        other = validate.package(self.out, "rc2")
        pro.write_bytes(other["Pro-Elite"].read_bytes())
        with self.assertRaisesRegex(ValueError, "differs"):
            validate.validate("rc1", verify_dir=self.out)
        play.assert_not_called()

    @patch("validate.check_play")
    def test_report_matches_saved_pair_and_verification_is_read_only(self, play):
        validate.validate("rc1", out=self.out)
        before = {f.name: f.read_bytes() for f in self.out.iterdir()}
        self.assertEqual(len(before), 3)
        summary = before["STA2e-Roll20-Validation-rc1.md"].decode()
        for name, data in before.items():
            if name.endswith(".zip"):
                self.assertIn(name, summary)
                self.assertIn(sha256(data).hexdigest(), summary)
        self.assertIn("Live Roll20 checks are pending", summary)
        validate.validate("rc1", verify_dir=self.out)
        self.assertEqual(play.call_count, 2)
        self.assertEqual(before, {f.name: f.read_bytes() for f in self.out.iterdir()})


if __name__ == "__main__":
    unittest.main()
