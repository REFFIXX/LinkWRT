#!/usr/bin/env python3
"""Exercise the UCI write path with a private build and directories.

On a Linux host with GCC, GNU ld and patch, pass a clean checkout of the
revision in package/system/uci/Makefile. Nothing in that checkout is edited.

    python3 scripts/test-uci-commit.py /path/to/uci
"""

import argparse
import json
import os
from pathlib import Path
import re
import shutil
import stat
import subprocess
import tempfile

PATCH = Path(__file__).resolve().parents[1] / "package/system/uci/patches/100-commit-full-disk.patch"
SOURCES = ("cli.c", "libuci.c", "file.c", "parse.c", "util.c", "delta.c")

# The commit opens its temporary stream with fdopen(..., "w+"). Leave the
# original configuration and delta file streams alone. Fail close *after*
# the real call, as a file system reporting a delayed error might do.
FAULTS = r"""
#include <errno.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

static FILE *pending;
static int inject(const char *op, FILE *s)
{
    const char *fault = getenv("FAULT");
    if (!s || s != pending || !fault || strcmp(fault, op))
        return 0;
    fprintf(stderr, "Injected %s\n", op);
    errno = ENOSPC;
    return 1;
}

extern FILE *__real_fdopen(int, const char *);
FILE *__wrap_fdopen(int fd, const char *mode)
{
    FILE *s = __real_fdopen(fd, mode);
    if (!strcmp(mode, "w+"))
        pending = s;
    return s;
}

extern int __real_fclose(FILE *);
int __wrap_fclose(FILE *s)
{
    int fails = inject("close", s);
    if (s == pending)
        pending = NULL;
    int actual = __real_fclose(s);
    return fails ? EOF : actual;
}

extern int __real_ferror(FILE *);
int __wrap_ferror(FILE *s) { return inject("write", s) ? 1 : __real_ferror(s); }

extern int __real_fflush(FILE *);
int __wrap_fflush(FILE *s) { return inject("flush", s) ? EOF : __real_fflush(s); }

extern int __real_fsync(int);
int __wrap_fsync(int fd)
{
    if (pending && fd == fileno(pending) && inject("sync", pending))
        return -1;
    return __real_fsync(fd);
}

int fail_export(FILE *s) { return inject("export", s); }
"""


def build(source, work):
    for name in (*SOURCES, "list.c", "uci.h", "uci_internal.h"):
        shutil.copyfile(source / name, work / name)
    for header in source.glob("*.h"):
        if not (work / header.name).exists():
            shutil.copyfile(header, work / header.name)
    (work / "uci_config.h").write_text("")
    subprocess.run(["patch", "--batch", "--fuzz=0", "-p1", "-i", str(PATCH)], cwd=work, check=True)

    # Redirect even the library defaults so that the test cannot see host UCI files.
    path = work / "uci.h"
    text = path.read_text()
    for name in ("UCI_CONFDIR", "UCI_CONF2DIR", "UCI_SAVEDIR"):
        directory = work / name
        directory.mkdir()
        text, changes = re.subn(
            rf"^#define\s+{name}\b.*", lambda _: f"#define {name} {json.dumps(str(directory))}",
            text, flags=re.MULTILINE,
        )
        if changes != 1:
            raise RuntimeError(f"Unknown UCI source layout for {name}")
    path.write_text(text)

    # uci_export is defined in this same translation unit, so a linker wrap
    # cannot intercept it. Change only the call in the private source copy.
    path = work / "file.c"
    text = path.read_text()
    call = "uci_export(ctx, f2, p, false)"
    if text.count(call) != 1:
        raise RuntimeError("Unknown UCI export call")
    text = text.replace('#include "uci_internal.h"', '#include "uci_internal.h"\nextern int fail_export(FILE *);')
    path.write_text(text.replace(call, f"(fail_export(f2) ? UCI_ERR_IO : {call})"))
    (work / "fault.c").write_text(FAULTS)
    subprocess.run(
        ["gcc", "-O0", "-I.", "-o", "uci", *SOURCES, "fault.c",
         "-Wl,--wrap=fdopen,--wrap=fclose,--wrap=ferror,--wrap=fflush,--wrap=fsync"],
        cwd=work, check=True,
    )


def exercise(work):
    def uci(*args, fault="none"):
        return subprocess.run(
            [str(work / "uci"), *args], cwd=work, text=True, capture_output=True,
            env={**os.environ, "FAULT": fault}, timeout=5, check=fault == "none",
        )

    config = work / "UCI_CONFDIR" / "probe"
    original = b"config x 'y'\n\toption z 'original'\n"
    for fault in ("none", "write", "flush", "sync", "export", "close"):
        config.write_bytes(original)
        config.chmod(0o640)
        uci("set", "probe.y.z=updated")
        result = uci("commit", "probe", fault=fault)
        if fault == "none":
            assert uci("get", "probe.y.z").stdout.strip() == "updated"
        else:
            assert f"Injected {fault}" in result.stderr, result.stderr
            assert result.returncode > 0, f"commit succeeded after {fault} failed"
            assert config.read_bytes() == original, fault
        assert not list(config.parent.glob(".probe.uci-*")), fault
        assert stat.S_IMODE(config.stat().st_mode) == 0o640, fault
        uci("set", "probe.y.z=recovered")
        uci("commit", "probe")
        assert uci("get", "probe.y.z").stdout.strip() == "recovered"
        print(f"UCI commit: {fault} passed")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory(prefix="uci-commit-") as folder:
        root = Path(folder).resolve()
        build(args.source.resolve(), root)
        exercise(root)
