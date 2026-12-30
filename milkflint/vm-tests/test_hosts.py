import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import run


class Hosts(unittest.TestCase):
    def test_acceleration(self):
        with patch.object(run.os, "access", return_value=True):
            self.assertIn("kvm", run.accelerator())
        with patch.object(run.os, "access", return_value=False):
            with patch.object(run.sys, "platform", "win32"):
                self.assertIn("whpx,kernel-irqchip=off", run.accelerator())
                self.assertIn("tcg", run.accelerator())
            with patch.object(run.sys, "platform", "linux"):
                self.assertIn("tcg", run.accelerator())

    def test_close_only_removes_keys(self):
        with tempfile.TemporaryDirectory() as work:
            router = object.__new__(run.Router)
            router.key = Path(work) / "sample-key"
            router.process = None
            for suffix in ("", ".pub", ".log"):
                router.key.with_suffix(suffix).touch()
            router.close()
            router.close()
            self.assertEqual(list(Path(work).iterdir()), [router.key.with_suffix(".log")])


if __name__ == "__main__":
    unittest.main()
