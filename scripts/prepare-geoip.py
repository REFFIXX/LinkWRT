#!/usr/bin/env python3
"""Add the offline DB-IP Lite databases to the OpenWrt image overlay."""

import gzip
import hashlib
from pathlib import Path
import subprocess
import sys
import tempfile
import zlib

# Pin the decompressed MMDB files. DB-IP may recompress a release.
# https://db-ip.com/db/download/ip-to-country-lite
# https://db-ip.com/db/download/ip-to-asn-lite
RELEASE = "2026-12"
DATABASES = {
    "Country": "83d74f5ddede7aa8a842e4025318f5428e06db969593a9210b92c80b17c09c1d",
    "ASN": "c9d3c3f57a9dc394e754094f5ff8d596857066efd4a5a862afe817bc97b98f66",
}
LIMIT = 24 * 1024 * 1024


def unpack(path, checksum):
    with gzip.open(path) as archive:
        data = archive.read(LIMIT + 1)
    if len(data) > LIMIT or hashlib.sha256(data).hexdigest() != checksum:
        raise ValueError(f"{path.name} has an unexpected size or checksum")
    return data


def database(cache, kind, checksum):
    name = f"dbip-{kind.lower()}-lite-{RELEASE}.mmdb.gz"
    archive = cache / name
    if archive.is_file():
        try:
            return unpack(archive, checksum)
        except (OSError, EOFError, ValueError, zlib.error):
            print(f"Downloading a new copy of {name}", file=sys.stderr)
    with tempfile.TemporaryDirectory(dir=cache) as work:
        download = Path(work) / name
        subprocess.run(
            ["curl", "-fsSL", "--proto", "=https", "--proto-redir", "=https",
             "--retry", "2", "--max-time", "60", "--max-filesize", str(LIMIT),
             "-o", str(download), f"https://download.db-ip.com/free/{name}"],
            check=True,
        )
        data = unpack(download, checksum)
        download.replace(archive)
        return data


def prepare(root):
    cache = root / "dl"
    target = root / "files/usr/share/milkflint/geoip"
    if target.exists():
        print(f"Keeping the existing GeoIP overlay in {target}")
        return
    cache.mkdir(exist_ok=True)
    target.parent.mkdir(parents=True, exist_ok=True)
    # A failed download must never leave a partial database in the firmware.
    with tempfile.TemporaryDirectory(dir=target.parent) as work:
        staged = Path(work) / "geoip"
        staged.mkdir()
        staged.chmod(0o755)
        for kind, checksum in DATABASES.items():
            dest = staged / f"GeoLite2-{kind}.mmdb"
            dest.write_bytes(database(cache, kind, checksum))
            dest.chmod(0o644)
        (staged / "LICENSE").write_text(
            f"IP geolocation by DB-IP, https://db-ip.com/ (Lite, {RELEASE}).\n"
            "Creative Commons Attribution 4.0, https://creativecommons.org/licenses/by/4.0/\n",
            encoding="utf-8",
        )
        staged.rename(target)
    print(f"Included DB-IP Lite country and network data for {RELEASE}")


if __name__ == "__main__":
    try:
        prepare(Path(__file__).resolve().parents[1])
    except (OSError, subprocess.CalledProcessError, EOFError, ValueError, zlib.error) as error:
        print(f"Warning: offline GeoIP data unavailable ({error}). "
              "The router can download GeoLite2 after setup.", file=sys.stderr)
