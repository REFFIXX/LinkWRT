# Feed package patches

## Preparing the feeds

Run these commands from the repository root before building the firmware.

```sh
./scripts/feeds update -a
./milkflint/patch-burrow.sh
./scripts/feeds install -a
```

The release build runs the same script after selecting a board. It
patches Burrow, Log Viewer and mwan3, installs the package patches
selected by the board and checks the log viewer index. Run it again
after updating feeds. Use a fresh checkout when switching boards.

## Build prerequisites on Alpine

On Alpine Linux, install the build tools from the main and community repositories.

```sh
apk add --no-cache build-base bash bc bison flex clang llvm lld ccache \
  autoconf automake libtool pkgconf bsd-compat-headers linux-headers \
  argp-standalone musl-fts-dev musl-obstack-dev musl-libintl gettext \
  ncurses-dev openssl openssl-dev zlib-dev git curl wget ca-certificates \
  rsync file patch diffutils coreutils findutils gawk grep sed tar gzip \
  bzip2 xz zstd unzip zip cpio util-linux perl python3 py3-setuptools nodejs npm
```

`bsd-compat-headers` provides `sys/queue.h` for libtirpc. The build uses the tools from `gettext` and the header `libintl.h` from `musl-libintl`. Alpine's `gettext-dev` conflicts with `musl-libintl`.

## Resuming a build

From the repository root, run the commands for the error in your log.

### Tailscale cannot find GOROOT

If Tailscale stopped with `'go' binary is trimmed and GOROOT is not set`,
rerun the patch script and retry the package. The script updates the Go
build rules to use OpenWrt's compiler and standard library. You can leave
your shell's `GOROOT` setting alone.

```sh
./milkflint/patch-burrow.sh &&
make -j1 package/feeds/packages/tailscale/compile V=s &&
make -j"$(nproc)" world
```

### NFS on Alpine Linux

The NFS build runs `rpcgen` on your computer. The patch changes its file
checks to use `stat()`, which Alpine's C library provides by default.

If the build stopped at `stat64` in `rpc_main.c`, rebuild the NFS host
tool before resuming the firmware build.

```sh
./milkflint/patch-burrow.sh &&
make package/feeds/packages/nfs-kernel-server/host/clean &&
make -j1 package/feeds/packages/nfs-kernel-server/host/compile V=s &&
make -j"$(nproc)" world
```

### Incomplete Go installation

Use the version in the diagnostic in place of `1.27` if it changes.

```sh
make package/feeds/packages/golang1.27/host/clean &&
make -j1 package/feeds/packages/golang1.27/host/compile V=s &&
make -j"$(nproc)" world
```
