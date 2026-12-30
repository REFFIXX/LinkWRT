#!/usr/bin/env python3
"""Make the LinkUI package from the source of LinkWRT.

    python3 milkflint/milkui/build.py [--apk PATH-OF-APK] [--out FOLDER] [--review]
        [--key PRIVATE-KEY [--source ADDRESS]]

There is one source: the interface (milkflint/ui) and its router side
(package/milkflint/milkflint-ui). This copies both, leaves out what is only for
the firmware or a Flint, gives everything the name LinkUI, builds it, and packs
an apk that fits every processor. LinkUI was MilkUI: the package, its folders and its
settings are still called milkui, so that a router that has MilkUI just updates. Nothing in the tree changes. --review writes
the checksums in reviewed.txt again, after you looked at what changed.

With --key the folder is a whole source: the signed package, the signed list, and
install.sh. A router trusts it by the public half of the key, which is in both.

It stops when something of the firmware or the Flint is left in the result.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
UI = ROOT / "milkflint/ui"
SOURCE = ROOT / "package/milkflint/milkflint-ui/files"
VERSION = (HERE / "version").read_text().strip()

ALPINE = "alpine:3.23"
# where routers get LinkUI, and the key they know it by
ADDRESS = "https://raw.githubusercontent.com/REFFIXX/LinkUI/apk"
PUBLIC_KEY = HERE / "milkui.pem"
# In this order. The files that describe each router keep its real name.
WORDS = [
    # the address of the pages in the browser
    ("/linkwrt/", "/milkui/"),
    # what people read, and then what a router with MilkUI has in its settings already
    ("LinkWRT", "LinkUI"), ("flint4-home", "router-home"), ("Milkflint", "Milkui"),
    ("MilkFlint4", "MilkUI"), ("milkflint4", "milkui"), ("MILKFLINT4", "MILKUI"),
    ("MilkFlint", "MilkUI"), ("milkflint", "milkui"), ("MILKFLINT", "MILKUI"),
    ("Flint 4", "Router"), ("GL-BE14000", "this router"), ("MT7988A", "a router"),
]
# Only for the firmware, or only for the display of the Flint 4.
WITHOUT = {("features", "lcd-setup"), ("features", "apk-pins"), ("features", "startup", "init")}
# A rule for the firewall that no page switches: it stays out of a router that is not ours.
NO_RULE = {"10-linkwrt-mdns.nft"}
# Files of a feature that act by themselves: each is looked at before it goes on someone's router.
ACTS = ("init", "uci-defaults", "uci-defaults-migrate", "uci-defaults-upgrade", "preinit", "upgrade.sh", "apk-hook")
DEPENDS = """luci-base rpcd rpcd-mod-file rpcd-mod-iwinfo rpcd-mod-luci rpcd-mod-rpcsys rpcd-mod-ucode cgi-io
    uhttpd uhttpd-mod-ubus uhttpd-mod-ucode ucode ucode-mod-fs ucode-mod-uci ucode-mod-ubus ucode-mod-uloop
    ucode-mod-io ucode-mod-resolv ucode-mod-nl80211 ucode-mod-socket ucode-mod-rtnl ucode-mod-digest""".split()
# What must not be in the result: a name, an image or a link of the firmware.
LEFTOVERS = re.compile(rb"milk-?flint|linkwrt|flint ?4|be14000|MT7988", re.I)
# How the pages and the updater tell an image of LinkWRT from others: they need its name.
ITS_FILES = (rb"wanted = `linkwrt-${", rb"PROJECT = 'REFFIXX/LinkWRT'", rb"/^(?:linkwrt|milk(?:flint|beryl|brume))/i", rb"/linkwrt|milk(?:flint|beryl|brume)/")
MODULES = {"fs", "uci", "ubus", "uloop", "io", "resolv", "nl80211", "socket", "rtnl", "digest"}


def fail(message: str) -> None:
    raise SystemExit(f"milkui: {message}")


def rename(text: bytes) -> bytes:
    for old, new in WORDS:
        text = text.replace(old.encode(), new.encode())
    return text


def reviewed(write: bool) -> None:
    """Every script that acts by itself has a line, for the file as it is now."""
    record = HERE / "reviewed.txt"
    lines = record.read_text().splitlines()
    notes = {}
    for line in lines:
        if line and not line.startswith("#"):
            name, digest, note = line.split(None, 2)
            notes[name] = (digest, note)
    found = {}
    for folder in sorted(SOURCE.glob("features/*/")):
        for name in ACTS:
            if (folder / name).is_file():
                found[f"{folder.name}/{name}"] = hashlib.sha256((folder / name).read_bytes()).hexdigest()[:12]
        for file in sorted([*folder.glob("hotplug.d/*/*"), *folder.glob("nftables.d/**/*.nft")]):
            found[file.relative_to(SOURCE / "features").as_posix()] = hashlib.sha256(file.read_bytes()).hexdigest()[:12]
    if write:
        head = [line for line in lines if line.startswith("#")]
        rows = [f"{name:<62} {digest}  {notes.get(name, ('', 'NOT LOOKED AT'))[1]}" for name, digest in found.items()]
        record.write_text("\n".join([*head, *rows]) + "\n")
        return
    problems = [f"{name}: {'changed' if name in notes else 'new'}" for name, digest in found.items() if notes.get(name, ("",))[0] != digest]
    problems += [f"{name}: is gone" for name in notes if name not in found]
    problems += [f"{name}: nobody looked at it" for name, (_, note) in notes.items() if "NOT LOOKED AT" in note]
    if problems:
        fail("these act by themselves on someone's router. Look at each, then run build.py --review and write in reviewed.txt what it means:\n  " + "\n  ".join(problems))


def copy_renamed(source: Path, target: Path, skip=lambda path: False, keep_names=lambda path: False) -> None:
    for path in sorted(source.rglob("*")):
        inside = path.relative_to(source)
        if path.is_dir() or skip(inside):
            continue
        out = target / rename(str(inside).encode()).decode()
        out.parent.mkdir(parents=True, exist_ok=True)
        data = path.read_bytes()
        out.write_bytes(data if b"\0" in data or keep_names(inside) else rename(data))
        shutil.copymode(path, out)


def build_ui(work: Path) -> Path:
    ui = work / "ui"
    copy_renamed(UI, ui, skip=lambda p: p.parts[0] in {"node_modules", "dist", "tests", ".vite"})
    (ui / "node_modules").symlink_to(UI / "node_modules")
    subprocess.run(["npx", "vite", "build"], cwd=ui, check=True, env={**os.environ, "VITE_ADDON": "1"}, stdout=subprocess.DEVNULL)
    return ui / "dist"


def put(source: Path, target: Path, mode: int = 0o644) -> None:
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(source, target)
    target.chmod(mode)


def for_older_ucode(folders: list[Path], where: str) -> int:
    """Every script gets match, replace and split of older-ucode.uc: see there."""
    count = 0
    for path in sorted(p for folder in folders for p in folder.rglob("*") if p.is_file() and p.name != "older-ucode.uc"):
        data = path.read_bytes()
        script = data.startswith((b"#!/usr/bin/ucode", b"#!/usr/bin/env ucode"))
        if b"\0" in data or data.startswith(b"{%") or not (script or path.suffix == ".uc" or "rpcd/ucode" in path.as_posix() or path.parent.name == "plugins"):
            continue
        text = data.decode()
        names = [n for n in ("match", "replace", "split") if re.search(rf"(?<![\w.]){n}\(", text)]
        if not names:
            continue
        for name in names:
            if re.search(rf"\b(?:function|let|const|import \{{[^}}]*)\s+{name}\b", text):
                fail(f"{path.name}: it has a {name} of its own, which older-ucode.uc would hide")
        line = f"import {{ {', '.join(names)} }} from '{where}/older-ucode.uc';\n"
        first = text.index("\n") + 1 if script else 0
        if strict := re.compile(r"^'use strict';\n", re.M).search(text):
            first = strict.end()
        path.write_text(text[:first] + line + text[first:])
        count += 1
    return count


def lay_out(work: Path, dist: Path, address: str, public_key: str) -> Path:
    """The files where the package puts them (as the Makefile of milkflint-ui does)."""
    files, own, root = work / "files", work / "own", work / "root"
    copy_renamed(SOURCE, files, skip=lambda p: p.parts[:2] in WITHOUT or p.parts[:3] in WITHOUT, keep_names=lambda p: p.parts[0] == "boards")
    copy_renamed(HERE / "files", own)
    shutil.copytree(dist, root / "www/milkui")
    put(files / "milkui.html", root / "www/milkui.html")
    put(files / "rpcd.uc", root / "usr/share/rpcd/ucode/milkui")
    put(files / "acl.json", root / "usr/share/rpcd/acl.d/milkui.json")
    put(files / "keep.d/milkui", root / "lib/upgrade/keep.d/milkui")
    for board in (files / "boards").glob("*.json"):
        data = json.loads(board.read_text())
        # the display needs a package that only the firmware has
        data.pop("display", None)
        target = root / "usr/share/milkui/boards" / board.name
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(data, ensure_ascii=False) + "\n")
    for folder in sorted((files / "features").iterdir()):
        name = folder.name
        for file, target, mode in (
            ("rpcd.uc", f"usr/share/rpcd/ucode/milkui-{name}", 0o644),
            ("acl.json", f"usr/share/rpcd/acl.d/milkui-{name}.json", 0o644),
            ("init", f"etc/init.d/milkui-{name}", 0o755),
            ("upgrade.sh", f"lib/upgrade/milkui-{name}.sh", 0o644),
            ("cgi", f"www/cgi-bin/milkui-{name}", 0o755),
            ("apk-hook", f"lib/apk/commit_hooks.d/milkui-{name}", 0o755),
        ):
            if (folder / file).is_file():
                put(folder / file, root / target, mode)
        for file in (folder / "bin").glob("*"):
            put(file, root / "usr/libexec/milkui" / file.name, 0o755)
        for file in (folder / "licenses").glob("*"):
            put(file, root / f"www/licenses/{name}" / file.name)
        for kind, target in (("nftables.d", "usr/share/nftables.d"), ("hotplug.d", "etc/hotplug.d"), ("rc.button", "etc/rc.button")):
            for file in (folder / kind).rglob("*"):
                if file.is_file() and file.name not in NO_RULE:
                    put(file, root / target / file.relative_to(folder / kind))
    put(own / "start-page", root / "usr/libexec/milkui/start-page", 0o755)
    put(own / "older-ucode.uc", root / "usr/libexec/milkui/older-ucode.uc", 0o755)
    put(own / "linkui", root / "usr/bin/linkui", 0o755)
    for_older_ucode([root / "usr", root / "www/cgi-bin"], "/usr/libexec/milkui")
    put(own / "line-again", root / "etc/hotplug.d/iface/17-milkui-mwan3")
    put(own / "luci-closed.uc", root / "usr/share/milkui/luci-closed.uc")
    put(own / "first-start", root / "etc/uci-defaults/90-milkui", 0o755)
    # the source, and what gets LinkUI again after an upgrade of OpenWrt took the package away
    put(own / "back", root / "etc/init.d/milkui-back", 0o755)
    for name, text in (("etc/apk/keys/milkui.pem", public_key), ("etc/apk/repositories.d/milkui.list", f"{address}/packages.adb\n")):
        (root / name).parent.mkdir(parents=True, exist_ok=True)
        (root / name).write_text(text)
    with open(root / "lib/upgrade/keep.d/milkui", "a") as keep:
        keep.write("# So that LinkUI comes back after an upgrade of OpenWrt.\n/etc/init.d/milkui-back\n/etc/rc.d/S99milkui-back\n/etc/apk/keys/milkui.pem\n/etc/apk/repositories.d/milkui.list\n")
    return root


def problems(root: Path) -> list[str]:
    """What is of the Flint in the result, and what this package has no right to."""
    out = []
    for path in sorted(root.rglob("*")):
        name = path.relative_to(root).as_posix()
        if LEFTOVERS.search(name.encode()) and "/boards/" not in name:
            out.append(f"{name}: its name")
        if not path.is_file() or "/boards/" in name:
            continue
        data = path.read_bytes()
        for found in LEFTOVERS.finditer(data):
            around = data[max(0, found.start() - 30) : found.end() + 30].decode("utf8", "replace").replace("\n", " ")
            # the program of another package, and how an image of GL.iNet is told from one of OpenWrt
            if data[found.start() : found.end() + 6] == b"flint4-geoip" or b"(?:gl-)?be14000-" in data[found.start() - 9 : found.end() + 1]:
                continue
            if any(its in data[max(0, found.start() - 12) : found.end() + 32] for its in ITS_FILES):
                continue
            out.append(f"{name}: …{around}…")
        for module in re.findall(rb"^import .* from '([a-z0-9]+)';", data, re.M):
            if module.decode() not in MODULES:
                out.append(f"{name}: needs ucode-mod-{module.decode()}, which is not in DEPENDS")
        # busybox's ip, of a plain OpenWrt, takes away every route when it does not know the filter after "flush"
        if re.search(rb"^[^#\n]*\bip\b[^\n#]*\bflush\b", data, re.M) and not name.startswith("www/"):
            out.append(f"{name}: ip … flush can take away every route")
        if name.startswith("etc/uci-defaults/") and name != "etc/uci-defaults/90-milkui":
            out.append(f"{name}: only first-start may act at the first start")
        # the switch on the side: no router of OpenWrt has a BTN_0 there, and it acts only when the page gave it a job
        if data[:2] == b"#!" and name not in ("etc/rc.button/BTN_0", "usr/bin/linkui") and not name.startswith(("etc/uci-defaults/", "etc/hotplug.d/", "usr/libexec/", "etc/init.d/", "www/cgi-bin/", "lib/apk/commit_hooks.d/")):
            out.append(f"{name}: a script in an unusual place")
    for name in ("www/index.html", "www/cgi-bin/luci"):
        if (root / name).exists():
            out.append(f"{name}: belongs to LuCI")
    for handler in root.glob("usr/share/milkui/*.uc"):
        # without this, uhttpd does not start at all
        if not handler.read_text().startswith("{%"):
            out.append(f"{handler.name}: the web server reads it as a template, so it starts with {{%")
    return out


def inspect(root: Path) -> None:
    if found := problems(root):
        fail(f"{len(found)} things that LinkUI must not have:\n  " + "\n  ".join(found[:40]))


def apk_command(apk: str, command: list[str], folders: dict[Path, str]) -> None:
    """apk that makes something: a program of this computer, or Alpine's in Docker."""
    if apk == "docker":
        mounts = [part for folder, mode in folders.items() for part in ("-v", f"{folder}:{folder}:{mode}")]
        command = ["docker", "run", "--rm", "--network", "none", "--user", f"{os.getuid()}:{os.getgid()}", "-e", "SOURCE_DATE_EPOCH=0", *mounts, ALPINE, "apk", *command]
    else:
        command = [apk, *command]
    subprocess.run(command, check=True, env={**os.environ, "SOURCE_DATE_EPOCH": "0"}, stdout=subprocess.DEVNULL)


def make_source(out: Path, apk: str, key: Path, address: str, public_key: str) -> None:
    """The signed list of the packages, and the installer."""
    packages = sorted(out.glob("milkui-*.apk"))
    for package in packages:
        apk_command(apk, ["adbsign", "--allow-untrusted", "--reset-signatures", "--sign-key", str(key), str(package)], {out: "rw", key.parent: "ro"})
    # with --next: before the update there was only the first one
    for name, there in (("packages.adb", packages), ("packages-first.adb", packages[:1])):
        if name == "packages.adb" or len(packages) > 1:
            apk_command(apk, ["mkndx", "--allow-untrusted", "--sign-key", str(key), "--output", str(out / name), *map(str, there)], {out: "rw", key.parent: "ro"})
    text = (HERE / "files/install.sh").read_text()
    room = max(p.stat().st_size for p in packages) // 1024 * 2
    same_extras(text)
    # What it takes where nothing is compressed, with the packages that come with it: 6.7 MB on the ext4 of a PC
    # for a package of 1.5 MB. The case "full" of tests/edge.py installs with just this much.
    plain = room * 5 // 2
    for name, value in {"SOURCE": address, "NEED_PLAIN": str(plain), "NEED": str(room), "KEY": public_key.strip()}.items():
        text = text.replace(f"@{name}@", value.replace("\n", "\n\t") if name == "KEY" else value)
    if left := re.search(r"@[A-Z]+@", text):
        fail(f"install.sh still has {left[0]}")
    (out / "install.sh").write_text(text)


def same_extras(installer: str) -> None:
    """The extras of the installer are the pages with an Install button, with the same room.
    Not zram: it has no switch, so its Install button turns it on."""
    plugin = (HERE.parents[1] / "package/milkflint/milkflint-ui/files/features/packages/rpcd.uc").read_text()
    table = re.search(r"^const NEED = \{(.*?)^\};", plugin, re.M | re.S)
    pages = {(page, mb, first) for page, first, mb in re.findall(r"'([\w-]+)': \{ packages: \[ '([\w-]+)'.*?mb: (\d+)", table[1]) if page != "zram"} if table else set()
    here = re.search(r"^EXTRAS='(.*?)'$", installer, re.M | re.S)
    extras = {tuple(line.split("|")[:3]) for line in here[1].splitlines()} if here else set()
    if not pages or pages != extras:
        fail(f"the extras of install.sh are not the Install buttons of the pages: {sorted(pages ^ extras)}")


def pack(work: Path, root: Path, apk: str, out: Path, version: str) -> Path:
    (root / "usr/share/milkui/addon").write_text(f"{version}\n")
    about = root / "lib/apk/packages"
    about.mkdir(parents=True, exist_ok=True)
    (about / "milkui.rusers").write_text("adguardvpn=854:adguardvpn=854\n")
    (about / "milkui.conffiles").write_text("/etc/config/milkui\n/etc/milkui/\n")
    listed = sorted("/" + p.relative_to(root).as_posix() for p in root.rglob("*") if p.is_file())
    (about / "milkui.list").write_text("\n".join(listed) + "\n")
    start = '#!/bin/sh\n[ -s "${IPKG_INSTROOT}/lib/functions.sh" ] || exit 0\n. "${IPKG_INSTROOT}/lib/functions.sh"\nexport root="${IPKG_INSTROOT}" pkgname=milkui\n'
    # later, so that an install from a web page gets its answer first
    again = '[ -n "$root" ] || (sleep 2; /etc/init.d/uhttpd restart; killall -HUP rpcd) >/dev/null 2>&1 &\n'
    # A power cut in the middle of an install or an update leaves files that apk takes for changes of the
    # owner: it then puts the good ones next to them, as .apk-new, and LinkUI's services never start. These
    # are LinkUI's own files. The settings, the key and the source stay as they are.
    mend = "grep '^/etc/' /lib/apk/packages/milkui.list | grep -vE '^/etc/(config|apk|milkui)/' | while read -r file; do [ -f \"$file.apk-new\" ] && mv -f \"$file.apk-new\" \"$file\"; done\n"
    # and once it is installed, the plug can go
    again = "sync\n" + again
    scripts = {
        "post-install": start + mend + "add_group_and_user\ndefault_postinst\n" + again,
        "post-upgrade": start.replace("#!/bin/sh\n", "#!/bin/sh\nexport PKG_UPGRADE=1\n") + mend + "add_group_and_user\ndefault_postinst\n" + again,
        "pre-deinstall": start + "/usr/libexec/milkui/start-page remove\n/usr/libexec/milkui/firewall-log-rules remove\nrm -f /etc/sysctl.d/99-milkui-tuning.conf\ndefault_prerm\n",
        "post-deinstall": "#!/bin/sh\nrm -rf /tmp/milkui /root/milkui-* /usr/share/milkui/geoip\nrmdir /usr/share/milkui 2>/dev/null\n"
        # the timer of LuCI Access, and the two lines that fw4 took in from /usr/share/nftables.d
        "kill $(pgrep -f 'milkui[.]luci[.]until') 2>/dev/null\nnft list ruleset 2>/dev/null | grep -qE 'LinkUI|MilkUI' && /etc/init.d/firewall reload >/dev/null 2>&1\n"
        "(sleep 2; /etc/init.d/uhttpd restart; killall -HUP rpcd) >/dev/null 2>&1 &\n",
    }
    out.mkdir(parents=True, exist_ok=True)
    package = out / f"milkui-{version}.apk"
    command = [apk, "mkpkg", "--files", str(root), "--output", str(package)]
    for key, value in {
        "name": "milkui", "version": version, "arch": "noarch", "license": "MIT", "origin": "milkui",
        "description": "LinkUI: a web interface for OpenWrt", "url": "https://github.com/REFFIXX/LinkUI",
        "depends": " ".join(DEPENDS),
    }.items():
        command += ["--info", f"{key}:{value}"]
    for name, text in scripts.items():
        (work / name).write_text(text)
        command += ["--script", f"{name}:{work / name}"]
    if apk == "docker":
        # Alpine's own apk, which can make packages: OpenWrt's cannot. Root owns the files.
        inner = ["apk", *command[1:]]
        inner[inner.index("--files") + 1] = "/root/files"
        copy = f"cp -r {shlex.quote(str(root))} /root/files && chown -R 0:0 /root/files && {shlex.join(inner)} && chown {os.getuid()}:{os.getgid()} {shlex.quote(str(package))}"
        command = ["docker", "run", "--rm", "--network", "none", "-e", "SOURCE_DATE_EPOCH=0", "-v", f"{work}:{work}:ro", "-v", f"{out}:{out}", ALPINE, "sh", "-c", copy]
    elif os.geteuid() != 0:
        command.insert(0, "fakeroot")
    subprocess.run(command, check=True, env={**os.environ, "SOURCE_DATE_EPOCH": "0"})
    return package


def signals(text: str) -> bool:
    """A script that ignores TERM hands that to `lock`, which is told to let go with TERM. On a slow
    router the install then waits for ever, now and then."""
    return not re.search(r"^\s*trap\s+(''|\"\")\s.*\b(TERM|15)\b", text, re.M)


def age(package: str) -> tuple[int, ...]:
    """To sort milkui-0.1.0_beta3-r1.apk and others, oldest first. Not by a date: each release signs them all again."""
    found = re.fullmatch(r"milkui-(\d+)\.(\d+)\.(\d+)(?:_(alpha|beta|rc)(\d+))?-r(\d+)\.apk", package)
    if not found:
        fail(f"{package} is no version of LinkUI")
    major, minor, patch, stage, number, build = found.groups()
    return (int(major), int(minor), int(patch), ["alpha", "beta", "rc", None].index(stage), int(number or 0), int(build))


def self_test() -> None:
    """Each guard has to catch what it is for."""
    ages = [f"milkui-{v}.apk" for v in ("0.1.0_alpha9-r1", "0.1.0_beta2-r1", "0.1.0_beta2-r2", "0.1.0_beta10-r1", "0.1.0_rc1-r1", "0.1.0-r1", "0.1.1_beta1-r1", "0.10.0-r1", "1.0.0_beta1-r1", "1.0.0-r1")]
    if sorted(reversed(ages), key=age) != ages:
        fail("self-test: the order of versions")
    if signals("trap '' HUP TERM\n") or not signals("trap '' HUP\ntrap - TERM\n"):
        fail("self-test: ignoring TERM")
    for script in sorted((HERE / "files").iterdir()):
        if not signals(script.read_text()):
            fail(f"{script.name} ignores TERM")
    with tempfile.TemporaryDirectory() as folder:
        for name, text, bad in (
            ("www/x.js", "see github.com/REFFIXX/MilkFlint4", True), ("www/x.js", "LinkWRT restarts", True), ("www/x.js", "x=/linkwrt|milk(?:flint|beryl|brume)/.test(n)", False), ("www/x.js", "get linkwrt-4.0.0", True), ("www/x.js", "The Flint 4 has", True), ("www/x.js", "LinkUI", False),
            ("usr/libexec/milkui/x", "import { connect } from 'uclient';", True), ("usr/libexec/milkui/x", "import { open } from 'fs';", False),
            ("etc/hotplug.d/iface/10-x", "ip -4 route flush proto 99", True), ("etc/hotplug.d/iface/10-x", "# never ip route flush", False),
            ("etc/uci-defaults/91-x", "exit 0", True), ("www/cgi-bin/luci", "", True), ("etc/profile.d/x", "#!/bin/sh", True),
            ("usr/share/milkui/luci-closed.uc", "global.handle_request = 1;", True), ("usr/share/milkui/luci-closed.uc", "{%\nglobal.handle_request = 1;", False),
        ):
            root = Path(tempfile.mkdtemp(dir=folder))
            (root / name).parent.mkdir(parents=True)
            (root / name).write_text(text)
            if bool(problems(root)) != bad:
                fail(f"self-test: {name} with {text!r}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--apk", default="apk", help="an apk-tools 3 that has mkpkg, or \"docker\" for the one of Alpine")
    parser.add_argument("--out", type=Path, default=ROOT / "milkflint/milkui/out")
    parser.add_argument("--check", action="store_true", help="only see that reviewed.txt is up to date, and that the guards work")
    parser.add_argument("--review", action="store_true")
    parser.add_argument("--older-ucode", type=Path, nargs="+", metavar="FOLDER", help="only do that step in these folders, for run-plugins.sh")
    parser.add_argument("--next", action="store_true", help="also pack it as a later version, to test an update")
    parser.add_argument("--key", type=Path, help="the private key: also make the source that routers install from")
    parser.add_argument("--source", default=ADDRESS, help="the address of that source")
    options = parser.parse_args()
    if options.older_ucode:
        print(f"milkui: {for_older_ucode(options.older_ucode, '/usr/libexec/milkflint')} scripts made ready for the older ucode")
        return
    reviewed(options.review)
    if options.review:
        return
    if options.check:
        self_test()
        print("milkui: ok")
        return
    with tempfile.TemporaryDirectory(prefix="milkui-") as folder:
        work = Path(folder)
        public_key = PUBLIC_KEY.read_text()
        if options.key:
            public_key = subprocess.run(["openssl", "ec", "-in", options.key, "-pubout"], check=True, capture_output=True, text=True).stdout
            if options.source == ADDRESS and public_key != PUBLIC_KEY.read_text():
                fail("this is not the key that routers know LinkUI by")
        root = lay_out(work, build_ui(work), options.source, public_key)
        inspect(root)
        size = sum(p.stat().st_size for p in root.rglob("*") if p.is_file())
        package = pack(work, root, options.apk, options.out.resolve(), VERSION)
        if options.next:
            pack(work, root, options.apk, options.out.resolve(), re.sub(r"-r\d+$", "-r99", VERSION))
        if options.key:
            make_source(options.out.resolve(), options.apk, options.key.resolve(), options.source, public_key)
    print(f"{package} ({package.stat().st_size // 1024} KB, {size // 1024} KB unpacked)")


if __name__ == "__main__":
    sys.exit(main())
