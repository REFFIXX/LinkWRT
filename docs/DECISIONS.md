# Decisions

One row per decision, grouped by phase. Code and briefs point here instead of repeating the reasoning.

## Phase "MLO" (1.13): Multi-Link Operation in the UI

| No. | Question | Decision |
| --- | --- | --- |
| M1 | How does MLO appear in the UI? | As a separate MLO network (its own name and password) on **Networks & radios**, beside each band's own network. The per-band networks stay unchanged for devices without Wi-Fi 7. |
| M2 | Can the per-band networks still be turned off? | Yes. A band's own network can be off while the MLO network keeps that band's radio on: turning a band's network off then disables only its wifi-iface, not the radio. |
| M3 | Which bands does it link? | Selectable per band, at least two; a new MLO network starts with 5 + 6 GHz where present. |
| M4 | Security | WPA3 (SAE) only, with management frame protection. MLO requires it; no WPA2 or open option is offered. |
| M5 | Where is it stored? | One wifi-iface `milkflint_mlo` with `mlo '1'`, `device` as a list of radios, `mode 'ap'`, `network 'lan'`. An MLO wifi-iface set up by hand is shown and edited in place. Turning MLO off sets `disabled '1'` and keeps the section (name and password are kept). |
| M6 | Other pages | Every page that reads wifi-ifaces handles `device` as a list and an MLO iface without breaking it or rewriting it. Guest Wi-Fi, roaming (802.11r/k/v, usteer) and mesh leave the MLO network untouched. |
| M7 | Delivery | UI, tests, `docs/RELEASE-1.13.md` and `CONFIG_VERSION_NUMBER` 1.13 on `main`. No tag, so no firmware build. |
| M8 | Radios Multi-Link stops needing | When MLO is turned off or a band is unpicked and that band's own network is off, keep the radio on while Guest, IoT, Internet over Wi-Fi, or another enabled network uses it; turn the radio off (`disabled '1'`) only when nothing else uses it, matching turning off a band's own network. |
| M9 | Hand-made MLO setups | An untouched MLO network never blocks a save. Its security is kept; only WPA2-only (`psk*`) becomes `sae`, and only when a new password or turning it on needs it. `owe`, enterprise and `none` are never rewritten. The card states the security it really has. |
| M10 | Devices when every band's own network is off | The card warns that devices without WPA3 can't join, and that older devices join the Multi-Link network on one band only. |

## Phase "Cloudflare Tunnel" (3.2.5)

| No. | Question | Decision |
| --- | --- | --- |
| C1 | Is `cloudflared` in the image? | No. The page installs it. Version 2026.12.2 for `aarch64_cortex-a53` is a 26.0 MB binary, a 9.2 MB download, and 7.1 MB in a squashfs like the image's (xz, 256 KB blocks). The 3.2.3 sysupgrade image is 68.3 MB, so every router would get an image about 10% larger for a program that is off by default. It needs only `ca-bundle` and no kernel module, so the public package works on this kernel, unlike Tailscale's `kmod-tun`. |
| C2 | What does an upgrade do? | It removes the program, as it does every installed package. The token and the on/off choice are kept. `milkflint-cloudflared` then installs it again when the tunnel is on, every two minutes until that works, and the tunnel starts. Until then a router that is reached only through the tunnel cannot be reached. |
| C3 | Which init script runs it? | MilkFlint's own, `milkflint-cloudflared`. The package's script puts the token on the command line and in `/etc/config/cloudflared`. Ours passes `--token-file`. The package's script stays at `enabled 0`. |
| C4 | Where is the token? | `/etc/milkflint/cloudflared.token`, 0600 in a 0700 folder, listed in `keep.d/milkflint`, where `scripts/check-milkflint.py` guards the line. |
| C5 | Which tunnels? | Those managed in the Cloudflare dashboard, by token. Tunnels described in a local `config.yml` are not supported, and that file is not read. |
| C6 | Can Cloudflare Access replace the sign-in page? | Yes, off by default. The router checks the pass itself: signature (RS256), team, AUD tag, and time. The admin password keeps working everywhere. |
| C7 | Who gets in? | Only email addresses on a list on the router, on top of the policy in Cloudflare, so a policy that is too open gives nobody root. Service tokens have no address and are refused. Taking an address off the list, changing the team or the AUD tag, or turning this off ends the sessions it started. Otherwise a session lives like one of the password: until sign-out, or an hour without use, also when the pass ends earlier. Signing out in LinkWRT also sends the browser to `/cdn-cgi/access/logout`, because the pass would sign the person in again. Cloudflare then ends the session for all applications of the team; it offers no way to end just one. |
| C8 | What does the router ask Cloudflare for? | The public keys of the team, from `<team>.cloudflareaccess.com`, and only while this is on or being set up. They stay in RAM. |
| C9 | What about LuCI? | The button on **LuCI Access** signs in there too. A direct visit to `/cgi-bin/luci/` still shows LuCI's own sign-in page, and none of LuCI's files change. |
| C10 | Where does the pass come from? | The `CF_Authorization` cookie. Cloudflare prefers its request header, but uhttpd does not hand that header to a CGI, and a handler that can read it needs a change to the web server's settings and a restart. Both carry the same signed token. Without the cookie, the sign-in page asks for the password. |

## Phase "MilkUI" (package for someone's own OpenWrt)

| No. | Question | Decision |
| --- | --- | --- |
| U1 | Where is the source of MilkUI? | Here, and only here. `milkflint/milkui/build.py` makes the package from `milkflint/ui` and `package/milkflint/milkflint-ui/files`: it leaves out what is only for the firmware, changes the names, and packs a `noarch` apk. A second copy of the source would need each fix twice. |
| U2 | Which routers? | OpenWrt 25.12 and newer. |
| U3 | What does the install change? | `/etc/config/milkui`, and the start page in `/etc/config/uhttpd`. Nothing else, until a person saves a page. The first-start scripts of the firmware are not in the package. A package that was there first (banIP, AdGuard Home) is its owner's until its page is saved (`milkflint.theirs`). |
| U4 | What about LuCI? | It stays installed, and none of its files change. MilkUI is the start page and LuCI opens from **LuCI Access**, or LuCI is the start page and MilkUI is at `/milkui/`. The choice is on the page LuCI Access. The removal puts the web server back as it was. |
| U5 | What does an OpenWrt upgrade do? | It takes the package away and keeps the settings, the source with its key, and `/etc/init.d/milkui-back`, which installs MilkUI again as soon as there is internet. Until then LuCI is the start page by itself, because uhttpd skips a start page and a handler whose file is gone. |
| U6 | How does the shared code know? | The pages: `ADDON` in `src/lib/product.ts`. The router: the file `/usr/share/milkflint/addon`, which only the package has. `check-milkflint.py` fails when a firmware gets it. |
| U7 | Where do routers get it? | From the branch `apk` of REFFIXX/MilkUI: the packages, a list that is signed, and `install.sh`. `milkflint/milkui/release.py` publishes there, only a commit with a green MilkUI test. The private key is on the owner's PC (`~/.config/milkui/key.pem`) and nowhere else. |
