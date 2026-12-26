# BlackPearl for Samsung TV

Browse a [BlackPearl](https://github.com/Svovoniks/BlackPearl) library on a Samsung TV and stream video from a Windows PC over your home network. Use the TV remote or control playback with [BlackPearl Mobile](https://github.com/Svovoniks/BlackPearlMobile) on Android. Playback continues if the phone disconnects.

**Development build 0.1.0** targets Tizen 6.0 or later on a local IPv4 network. Installation uses Samsung Developer Mode and your own TV signing profile. Playback has been tested in Chrome with a local PC host. Installation, playback and in-place updates on Samsung hardware still need verification.

## Install on your TV

Use **one** command below on the computer you want to authorize. The installer asks for the TV's IPv4 address and your signing profile name. It connects to that exact TV, builds the current TV source in a temporary folder, signs it locally, installs the widget, and clears its temporary files. It never asks for your Samsung password. The commands run the public installer from this repository's main branch. You can inspect [the PowerShell script](install.ps1) or [the Bash script](install.sh) before running it.

### PowerShell on Windows

```powershell
& ([scriptblock]::Create((irm 'https://raw.githubusercontent.com/Svovoniks/BlackPearlTizen/main/install.ps1')))
```

### Bash on Linux or macOS

```bash
tv=$(curl -fsSL https://raw.githubusercontent.com/Svovoniks/BlackPearlTizen/main/install.sh) && bash -c "$tv" --
```

### First-time Samsung setup

1. Install [Node.js](https://nodejs.org/) 22 or later with npm and [Tizen Studio](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/installing-tv-sdk.html) with the Web CLI package, Samsung TV Extension and Samsung Certificate Extension. Bash also needs `curl`, `tar` and `unzip`. The installer looks for `sdb` and `tizen` on PATH and in common SDK directories. You can set `TIZEN_STUDIO` to the installation directory.
2. Put the computer and TV on the same private network. In the TV's Apps panel, open App Settings and enter **12345**. Enable Developer Mode, enter the **computer's IP**, and restart the TV. Menus vary by model. Follow [Samsung's device guide](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html) if yours looks different. Give the installer the **TV's IP** from Network Status.
3. Before answering the profile prompt, use Tizen Studio's Certificate Manager to create a [Samsung TV signing profile](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) that includes your TV's DUID. Permit installation on the TV in Device Manager. Back up the author certificate and keep it private. Reuse that identity for updates.
4. After the [Samsung CLI](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html) confirms installation, open **BlackPearl** in Apps on the TV.

### Agent and unattended installation

The same commands accept arguments. Replace the example TV address and profile. Omit `-NonInteractive` or `--non-interactive` to prompt for missing inputs.

```powershell
& ([scriptblock]::Create((irm 'https://raw.githubusercontent.com/Svovoniks/BlackPearlTizen/main/install.ps1'))) -Address 192.168.1.50 -Profile 'My Samsung TV' -NonInteractive
```

```bash
tv=$(curl -fsSL https://raw.githubusercontent.com/Svovoniks/BlackPearlTizen/main/install.sh) && bash -c "$tv" -- --address 192.168.1.50 --profile 'My Samsung TV' --non-interactive
```

| PowerShell | Bash | Purpose |
| --- | --- | --- |
| `-Address` | `--address` | TV private IPv4 address. The SDK uses port 26101. |
| `-Profile` | `--profile` | Name of your existing Samsung TV signing profile |
| `-Widget` | `--widget` | Path to a trusted, signed BlackPearl `.wgt` in place of a profile. Skips the source download, Node.js, build and signing steps. |
| `-Sdb`, `-Tizen` | `--sdb`, `--tizen` | Explicit SDK executable paths |
| `-NonInteractive` | `--non-interactive` | Fail on missing inputs. Use a preconfigured signing profile or signed widget. |
| `-Help` | `--help` | Show command usage |

From a checkout, run `./install.ps1` or `bash install.sh` with the same options to install local sources. Noninteractive runs signal errors with a failing process exit code when invoked via `pwsh -File` or Bash. The SDK and television validate the certificates. A ZIP renamed to `.wgt` is insufficient.

## Connect your library

Use [BlackPearl for Windows 0.3.195](https://github.com/Svovoniks/BlackPearl/releases/tag/v0.3.195) or later to host your library. You can pair the TV directly on the PC and use the Samsung remote. To use your phone as a remote, install [BlackPearl Mobile 0.12.46](https://github.com/Svovoniks/BlackPearlMobile/releases/tag/v0.12.46) or later on Android.

Allow the PC app through Windows Firewall on the private network. Open **Settings → Profile → Phone remote**, enable the remote and find **Samsung TV**. Keep the PC app or its optional background phone host running. The address and port shown there belong to the **PC**, which the TV needs for playback.

### Pair and browse

1. Open BlackPearl on the TV. Enter the **PC address and port** from the Samsung TV card. Give the display a recognizable name.
2. Select **Show pairing code**. Enter the groups of hex characters on the PC and choose **Pair TV**, or use the phone instructions below. The one-use code expires after two minutes.
3. Browse Home, Films, Shows, Anime, saved queues and Search. Use the arrows and OK to navigate. Back closes overlays, returns to the previous screen or leaves playback. The remote's supported media keys also work. Left and right skip ten seconds when controls are hidden.
4. The PC saves viewing progress. To allow manual watched marks and edits to Continue watching, enable the separate permission under the paired TV. Remove the TV from the PC's list to revoke its access.

The app uses [Samsung WidgetData](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/widgetdata-api.html) for its pairing credential. With that API unavailable, pairing lasts for the session. The TV needs WebRTC data channels, Web Crypto and Media Source Extensions with H.264/AAC playback. A firmware update by itself does not confirm all of these capabilities. The TV settings screen displays the browser version.

### Use the phone as a remote

Pair the updated phone app with this PC as usual. Under **Paired phones and TVs** on the PC, enable **Allow pairing and controlling TVs at home** for the phone. Keep all three devices on the same home network.

- Choose **Play on → Pair a TV** to scan the TV code or enter it manually. If you already paired on the PC, just choose the named TV under **Play on**.
- Choose a title or queue on your phone, or use the Remote tab to search and navigate. Transport controls include pause, seek, previous, next, loop, audio and subtitles. The TV streams directly from the PC, so the phone may disconnect.
- With a video playing on the phone, minimize its player, choose the TV and tap **Continue on TV**. The phone pauses and waits for playback confirmation. If the transfer fails, resume the paused phone video.
- Choose **This phone** or the PC under **Play on** to switch back. TV power and system volume stay on the Samsung remote. While a TV is selected, use the in-app remote. Android notification and lock-screen controls for PC playback return after you switch back.

## Private updates from the PC

Enrollment is optional and local to each TV. The PC needs its SDK tools and permission to deploy to that TV. The feed can be a local folder on the PC or a private HTTPS directory. No TV code is downloaded into the running web app.

### Set up the release key and feed once

Start in a checkout with PowerShell 7 and a TV signing profile. Make a persistent signed widget for the feed. The one-command installer removes its temporary copy.

```powershell
git clone https://github.com/Svovoniks/BlackPearlTizen.git
Set-Location BlackPearlTizen
npm ci
./tools/package.ps1 -Profile MySamsungTV
```

Keep the signing key outside the project and the feed. The release key signs the update metadata. The separate Samsung profile signs the widget. For a first home test, use the Windows PC itself as the staging machine.

```powershell
$keys = Join-Path $HOME 'BlackPearlTV-keys'
$feed = Join-Path $HOME 'BlackPearlTV-feed'
node tools/create-keys.mjs $keys
node tools/release.mjs ./artifacts/BlackPearl-0.1.0.wgt "$keys/release-key.pem" $feed
```

On the PC, choose **Copy TV update ID** on the paired TV. Use that ID and the TV's IPv4 address. Reserving the TV address in the router avoids re-enrollment after DHCP changes. Run these commands under the same Windows account as BlackPearl.

```powershell
$tv = '192.168.1.50'  # Replace with your TV address
$tvId = (Get-Clipboard).Trim()
$manifest = [uri]::new((Resolve-Path "$feed/manifest.json").Path)
./tools/enroll-updates.ps1 -TvId $tvId -Address $tv -Feed $manifest -PublicKey "$keys/release-public.pem"
```

Choose **Check for TV update** on the PC and leave the TV app on its library screen for 90 seconds. The PC checks only after the TV reports that it is open and idle. With the current version already installed, the PC should show it as confirmed and up to date. Use the same process for a second enrolled display, with its own ID, IP and DUID authorization.

### Ship the next private build

Set a higher three-part version, rebuild with the same author profile, then stage the newer widget. For example, after changing the TV app, run these commands in the same PowerShell session.

```powershell
npm version 0.1.1 --no-git-tag-version
./tools/package.ps1 -Profile MySamsungTV
node tools/release.mjs ./artifacts/BlackPearl-0.1.1.wgt "$keys/release-key.pem" $feed
```

The local feed is ready immediately. For a group, copy the versioned widget and then `manifest.json` to the same HTTPS directory and enroll each PC with the direct manifest URL. Redirects and login pages are unsupported. Only distribute the public key to enrolled PCs. The optional final arguments to `release.mjs` are the channel name and minimum PC version, defaulting to `private` and `0.3.195`. Match the channel with `-Channel` during enrollment. The manifest expires after 30 days. Re-stage the exact same file to renew its metadata. Never ship different bytes under an existing version.

- The PC checks at most every ten minutes while the TV app is idle, or on the next idle report after a manual check. It verifies the release signature, channel, expiry, versions, package digest, widget identity and presence of Samsung signatures. Samsung validates the widget signatures during installation.
- The TV must be idle again immediately before installation. Paused video, playback, an open title or menu, loading, a hidden app or a lost connection defers the update. The PC never silently uninstalls a working app. SDK success and confirmation from the newly opened version are separate states.
- Open BlackPearl again after deployment if the TV closes it. If the PC reports an address change, update the enrollment. If the TV refuses installation, check Developer Mode, the PC address, DUID, SDK access and certificate validity. A TV reset or a lost authorization can require manual setup again. Test pairing, icon retention and an in-place upgrade on your actual TV before relying on unattended updates.
- To disable checks, remove the TV's JSON enrollment under `%LOCALAPPDATA%\BlackPearlTV`. For recovery, package the last working code under a higher version. A future public build would use Samsung's store update process.

## How it works and how to check it

The packaged UI uses TypeScript, Preact and Vite, targeting Chromium 76. The .NET host signs LAN signaling and uses the existing WebRTC control and media channels. The PC prepares H.264/AAC streams using FFmpeg. A custom hls.js loader reads pieces over the authenticated connection, up to 1080p. This first version does not promise direct 4K HDR or surround passthrough. Track availability depends on PC conversion. The TV saves progress every ten seconds and on pause and stop. See the [host protocol](https://github.com/Svovoniks/BlackPearl/blob/master/PHONE-REMOTE.md) for the PC side.

### Development

Run `npm ci` and `npm test` in a TV checkout. The build writes `dist` and an unsigned ZIP for inspection and targets `BPearlTV01.BlackPearl`. The installer tests use temporary SDK stubs on a POSIX host. Install Bash and PowerShell to exercise both. They build the real TV source and test the CLI arguments, prompts, packaging, target selection and failure handling without contacting a TV.

The optional end-to-end suite uses an external [desktop source checkout](https://github.com/Svovoniks/BlackPearl) with TV support, .NET 10, Google Chrome, FFmpeg and a working local WebRTC stack. By default it looks for a sibling directory named `BlackPearl`. Set `BLACKPEARL_DESKTOP_SOURCE` to an absolute path to use another checkout. Set `BLACKPEARL_FFMPEG` to the executable path outside a standard Linux installation.

```bash
BLACKPEARL_DESKTOP_SOURCE=/path/to/BlackPearl npm run test:integration
```

The integration tests use a generated 40-second clip, a disposable library and two browser contexts. They check pairing, permission denial, reconnect, search, series, queues, video conversion, phone controls, continued playback, resume, revocation and private updates. SDK calls are simulated. Release validation uses temporary keys and deliberately invalid cases.
