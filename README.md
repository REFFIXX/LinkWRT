<p align="center">
  <img src="media/banner.svg" width="100%" alt="LinkWRT. Upstream OpenWrt with LinkUI, Monokai edition.">
</p>

<p align="center">
  <b>OpenWrt firmware for GL.iNet routers, with LinkUI.</b><br>
  Manage your network locally, without a cloud account. LuCI is also available.
</p>

<p align="center">
  <a href="https://github.com/REFFIXX/LinkWRT/releases"><img src="https://img.shields.io/badge/release-4.0.4-ffd866?style=flat-square&labelColor=0b1013" alt="Release 4.0.4"></a>
  <img src="https://img.shields.io/badge/base-OpenWrt-66d9ef?style=flat-square&labelColor=0b1013" alt="Based on OpenWrt">
  <img src="https://img.shields.io/badge/kernel-6.18-ab9df2?style=flat-square&labelColor=0b1013" alt="Kernel 6.18">
  <img src="https://img.shields.io/badge/UI-LinkUI-a6e22e?style=flat-square&labelColor=0b1013" alt="With LinkUI">
</p>

<p align="center">
  <a href="https://reffix.dk/demo"><img src="media/try-it-now.svg" width="560" alt="▶ TRY IT NOW: the live demo at reffix.dk/demo"></a>
</p>

<p align="center">
  <a href="#routers">Routers</a> · <a href="#install">Install</a> · <a href="#whats-in-it">What's in it</a> · <a href="#from-milk-to-link">From Milk to Link</a>
</p>

**LinkWRT** brings the Milk firmware projects together in a single open-source distribution. It combines upstream **OpenWrt**, open Wi-Fi drivers and **LinkUI**, a web interface for configuring your router and monitoring your network.

<p align="center"><a href="https://reffix.dk/demo"><img src="media/traffic.png" width="100%" alt="Live Traffic shows connections on a globe and transfer rates for each device"></a></p>

<table>
  <tr>
    <td width="33%"><a href="media/home.png"><img src="media/home.png" alt="Home shows latency, internet status, Wi-Fi and connected devices"></a></td>
    <td width="33%"><a href="media/wifi.png"><img src="media/wifi.png" alt="Networks and Radios shows each band’s speed, connected devices and Wi-Fi QR code"></a></td>
    <td width="33%"><a href="media/vlans.png"><img src="media/vlans.png" alt="VLANs and Ports maps the router’s Ethernet ports to networks"></a></td>
  </tr>
</table>

<a id="routers"></a>

<h2><img src="https://img.shields.io/badge/%E2%97%8F-ff6188?style=flat-square" alt=""> Supported routers</h2>

| Router | Model | Hardware | Firmware image |
|---|---|---|---|
| **Flint 4** | `GL-BE14000` | Wi-Fi 7, two 10G ports, a touchscreen | `linkwrt-*-gl-be14000-squashfs-sysupgrade.bin` |
| **Flint 2** | `GL-MT6000` | Wi-Fi 6, two 2.5G ports | `linkwrt-*-gl-mt6000-squashfs-sysupgrade.bin` |
| **Beryl AX** | `GL-MT3000` | Wi-Fi 6 travel router | `linkwrt-*-gl-mt3000-squashfs-sysupgrade.bin` |
| **Beryl 7** | `GL-MT3600BE` | Wi-Fi 7 travel router | `linkwrt-*-gl-mt3600be-squashfs-sysupgrade.bin` |
| **Slate 7 Pro** (beta) | `GL-BE10000` | Wi-Fi 7 travel router with a touchscreen | `linkwrt-*-gl-be10000-squashfs-sysupgrade.bin` |
| **Brume 2** | `GL-MT2500`, `GL-MT2500A` | Wired gateway without Wi-Fi | [Identify your hardware revision](#which-brume-2) |

The `*` stands for the version number. **Use only the image for your exact router model and hardware revision.**

> [!NOTE]
> **LinkWRT 4.0.4** is available for five router models. Download the image for your [Flint 4](https://github.com/REFFIXX/LinkWRT/releases/tag/v4.0.4-gl-be14000), [Flint 2](https://github.com/REFFIXX/LinkWRT/releases/tag/v4.0.4-gl-mt6000), [Beryl AX](https://github.com/REFFIXX/LinkWRT/releases/tag/v4.0.4-gl-mt3000), [Beryl 7](https://github.com/REFFIXX/LinkWRT/releases/tag/v4.0.4-gl-mt3600be), or [Brume 2](https://github.com/REFFIXX/LinkWRT/releases/tag/v4.0.4-gl-mt2500). [What is new](docs/RELEASE-4.0.4.md) · [What came with 4.0.0](docs/RELEASE-4.0.0.md).
>
> **Slate 7 Pro** has a separate [beta release](https://github.com/REFFIXX/LinkWRT/releases/tag/v4.0.4-beta2-gl-be10000). Keep a copy of the GL.iNet firmware for recovery and [report any problems](https://github.com/REFFIXX/LinkWRT/issues).

To use the interface on an existing OpenWrt installation, see the standalone **[LinkUI](https://github.com/REFFIXX/LinkUI)** project.

<a id="install"></a>

<h2><img src="https://img.shields.io/badge/%E2%97%8F-fc9867?style=flat-square" alt=""> Install</h2>

**1. Download the firmware image.** Find the `sysupgrade.bin` file for your router in [Releases](https://github.com/REFFIXX/LinkWRT/releases). Do not replace the bootloader.

**2. Install the image.** Use the row for your current firmware and router model. Follow the model-specific instructions where listed.

| Current firmware | Installation page | Keep settings |
|---|---|---|
| **GL.iNet's firmware** | LuCI → **System → Backup / Flash Firmware** | **Off** |
| **GL.iNet's firmware on a Beryl 7** | [Recovery page](#recovery) | |
| **GL.iNet's firmware on a Brume 2** | **System → Upgrade → Local Upgrade** | **Off** |
| **Official OpenWrt** | **System → Backup / Flash Firmware** | **Off** |
| **LinkWRT** | **System → Upgrade** | **On** |
| **MilkFlint4, MilkFlint2, MilkBerylAX, MilkBeryl7, or MilkBrume2** | **System → Upgrade**, and choose the file | **On** |

**3. Wait for the router to restart.** Allow 3 to 5 minutes. Keep the router connected to power throughout the upgrade.

**4. Sign in to LinkUI.** Connect your computer to a LAN port with an Ethernet cable. On a fresh installation, open `http://192.168.1.1` and leave the password blank. Follow the setup checklist to set an administrator password and configure Wi-Fi if available. If you kept your settings, use your existing router address and password.

<a id="which-brume-2"></a>
<details>
<summary><b>Which Brume 2 do I have?</b></summary>

The two hardware revisions look identical but use different Ethernet chips. To identify yours, connect over SSH while running GL.iNet firmware or OpenWrt and run the following command.

```sh
dmesg | grep -iE 'en8811|airoha|gpy|maxlinear'
```

| Command output | Firmware image |
|---|---|
| `EN8811H` or `Airoha` | `linkwrt-*-gl-mt2500-airoha-squashfs-sysupgrade.bin` |
| `GPY211` or `Maxlinear` | `linkwrt-*-gl-mt2500-squashfs-sysupgrade.bin` |

If the command returns no output, restart the router and run it again immediately. The wrong image can leave the WAN port offline. If this happens, connect through a LAN port and install the image for the other revision.

</details>

<a id="recovery"></a>
<details>
<summary><b>Recover the router or restore GL.iNet firmware</b></summary>

1. Connect your computer to a **LAN** port. Set its IP address to `192.168.1.2` and its subnet mask to `255.255.255.0`.
2. Hold **Reset** while connecting power. Release it when the LED indicates recovery mode, as described in [GL.iNet's guide](https://docs.gl-inet.com/router/en/4/faq/debrick/).
3. Open `http://192.168.1.1` and upload the firmware image. To restore GL.iNet firmware, download the image for your model from [dl.gl-inet.com](https://dl.gl-inet.com/).

**On a Brume 2, check that you can open the recovery page before flashing.** Some early units reject file uploads on this page and require a serial cable for recovery.

</details>

<a id="whats-in-it"></a>

<h2><img src="https://img.shields.io/badge/%E2%97%8F-a6e22e?style=flat-square" alt=""> What's in it</h2>

<table>
  <tr>
    <td width="50%" valign="top">
      <p><b>🛟 Configuration recovery</b><br>
      If a network change interrupts access to the router, LinkUI can <b>restore the previous settings</b> automatically. Use History to review or undo earlier changes.</p>
    </td>
    <td width="50%" valign="top">
      <p><b>🌍 Live Traffic</b><br>
      Explore connections on a <b>3D globe</b> or a <b>flat map</b>. Filter by device, check transfer rates and replay recent traffic. The router processes this data locally.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <p><b>📱 Device controls</b><br>
      Select a device to review data usage, set a <b>speed limit</b>, pause internet access or change VPN routing.</p>
    </td>
    <td valign="top">
      <p><b>🔐 VPN and remote access</b><br>
      Use <b>WireGuard Client</b> to route devices or VLANs through a VPN and configure the kill switch. Use <b>WireGuard Server</b> to connect to your home network remotely. LinkUI also supports AmneziaWG, Burrow VPN and Tailscale.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <p><b>🚫 DNS filtering and firewall rules</b><br>
      Filter ads and trackers with <b>AdGuard Home</b>, block IP addresses with <b>banIP</b> and review blocked connections in the firewall log.</p>
    </td>
    <td valign="top">
      <p><b>🔔 Notifications and reports</b><br>
      Get alerts when a device joins, internet access drops or firmware becomes available. The <b>Weekly Report</b> summarizes network activity.</p>
    </td>
  </tr>
  <tr>
    <td valign="top">
      <p><b>⚡ Latency control</b><br>
      Use <b>Smart Queue</b> to reduce delays during calls and games when other devices are downloading or uploading large files.</p>
    </td>
    <td valign="top">
      <p><b>⌨️ Router administration</b><br>
      Manage settings in LinkUI, run commands in the browser-based <b>Terminal</b> or open LuCI for additional OpenWrt options.</p>
    </td>
  </tr>
</table>

Available settings depend on the hardware. For example, the Brume 2 has no Wi-Fi, so LinkUI omits the wireless settings.

<a id="from-milk-to-link"></a>

<h2><img src="https://img.shields.io/badge/%E2%97%8F-ab9df2?style=flat-square" alt=""> From Milk to Link</h2>

**LinkWRT** is the successor to MilkFlint4, MilkFlint2, MilkBerylAX, MilkBeryl7 and MilkBrume2. Starting with version 4.0.0, these models share one codebase and release cycle. Each model still needs its own firmware image.

| What changes | What stays |
|---|---|
| The project name, logo and default light and dark themes | The familiar page layout |
| A shared version number and release process | The option to keep settings when upgrading the same router |
| Shared fixes across supported models | Open-source firmware and local administration without a cloud account |

To use the previous color scheme, select **Monokai milk** under **Themes**.

<h2><img src="https://img.shields.io/badge/%E2%97%8F-66d9ef?style=flat-square" alt=""> Built on</h2>

LinkWRT is built on [OpenWrt](https://openwrt.org). We thank the OpenWrt contributors for their work. LinkWRT is an independent project with no affiliation to OpenWrt or GL.iNet.
