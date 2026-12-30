"""Exercise the image overlay without contacting DB-IP."""
import gzip
import hashlib
from pathlib import Path
import runpy
import tempfile
import unittest
from unittest.mock import patch

geo = runpy.run_path(str(Path(__file__).with_name("prepare-geoip.py")))


class GeoIP(unittest.TestCase):
    def test_build_can_extract_the_offline_step(self):
        helper = runpy.run_path(str(Path(__file__).with_name("workflow-step.py")))
        workflow = helper["WORKFLOWS"] / "build-firmware.yml"
        snippet = helper["step"](workflow.read_text(encoding="utf-8"),
                                 "Bundle offline GeoIP + ASN (DB-IP Lite, CC BY 4.0)")
        self.assertIn("python3 scripts/prepare-geoip.py", snippet)

    def test_bad_cache_does_not_publish_a_half_pair(self):
        with tempfile.TemporaryDirectory() as work:
            root = Path(work)
            (root / "dl").mkdir()
            target = root / "files/usr/share/milkflint/geoip"
            pins = {k: hashlib.sha256(k.encode()).hexdigest() for k in ("Country", "ASN")}
            for kind in pins:
                archive = root / "dl" / f"dbip-{kind.lower()}-lite-{geo['RELEASE']}.mmdb.gz"
                archive.write_bytes(gzip.compress(kind.encode() if kind == "Country" else b"old"))
            with patch.dict(geo["DATABASES"], pins, clear=True), patch("subprocess.run", side_effect=OSError):
                with self.assertRaises(OSError):
                    geo["prepare"](root)
                self.assertFalse(target.exists())
                archive.write_bytes(gzip.compress(b"ASN"))
                geo["prepare"](root)
                for kind in pins:
                    self.assertEqual((target / f"GeoLite2-{kind}.mmdb").read_bytes(), kind.encode())
                self.assertIn("DB-IP", (target / "LICENSE").read_text())


if __name__ == "__main__":
    unittest.main()
