# BlackPearl for Samsung TV

Browse a [BlackPearl](https://github.com/Svovoniks/BlackPearl) library on a Samsung TV and stream video from a Windows PC over your home network. Use the TV remote or control playback with [BlackPearl Mobile](https://github.com/Svovoniks/BlackPearlMobile) on Android. Playback continues if the phone disconnects.

**Development build 0.1.0** targets Tizen 6.0 or later on a local IPv4 network. Installation uses Samsung Developer Mode and your own TV signing profile. Playback has been tested in Chrome with a local PC host. Installation, playback and in-place updates on Samsung hardware still need verification.

## What to open

| Folder | Contents |
| --- | --- |
| `src` and `public` | TV app source, icon, font and Tizen manifest |
| `companions/desktop` | BlackPearl Windows worktree on `tizen-host`, based on `8557279` |
| `companions/mobile` | BlackPearl Mobile worktree on `tv-remote`, based on `22eb937` |
| `patches` | Portable snapshots of the changes to those two repositories |
| `tools` | Build, sign, install and private update utilities |
| `test` | Chrome integration tests and a disposable .NET host using the desktop library and remote code |

## Get the source

Install Git, Node.js 22 and PowerShell 7. This repository includes the TV app and patches for both companion apps. The PC needs the desktop patch for TV support. The mobile patch adds phone control.

The restore script fetches the pinned commits from the public companion repositories, creates local worktrees under `companions` and applies the patches. It leaves existing checkouts alone. If you already have the source folder, start at the restore step inside it.

```powershell
git clone https://github.com/Svovoniks/BlackPearlTizen.git
Set-Location BlackPearlTizen
pwsh -File tools/restore-companions.ps1
npm ci
```

## One-time setup

### 1. Run the updated PC app

Use Windows, the .NET 10 SDK and the desktop project's normal native build prerequisites. Build the changed checkout. For the first test, use a separate library with home-network access enabled. Reuse the same data directory across launches to keep pairings and progress.

```powershell
Push-Location companions/desktop
dotnet build src/BlackPearl.Desktop/BlackPearl.Desktop.csproj -c Release
$testLibrary = Join-Path $env:LOCALAPPDATA 'BlackPearlTV-TestLibrary'
./scripts/dev-launch.ps1 -Data $testLibrary -PhoneLan
Pop-Location
```

Add a few sample videos to the test library. If you already use BlackPearl and want a copy of your existing library, launch once with `-Scratch -PhoneLan` instead. Each `-Scratch` launch creates a fresh copy. On later runs use `-Data` with the copy's path. Keep the desktop app open during testing. To test the optional background host, pass `-PhoneHost` as well and enable the option in Settings.

Use a private home network and allow the app through Windows Firewall for that network. Open **Settings → Profile → Phone remote**, enable the remote, and look for **Samsung TV**. Note the PC's IPv4 address and displayed port. The TV needs a running PC app or the optional background phone host. Scratch pairings and progress stay in the copy. Pair again when switching to the real library. Follow the desktop project's metadata-key safeguards before using a development build with your normal library.

### 2. Build and install the TV widget

Use Samsung's [TV setup guide](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/tv-device.html), [certificate instructions](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) and [CLI reference](https://developer.samsung.com/smarttv/develop/getting-started/using-sdk/command-line-interface.html). Install Tizen Studio with Samsung TV and certificate extensions. Enable TV Developer Mode for the PC, connect the TV in Device Manager, create a Samsung TV signing profile that includes its DUID and permit app installation. Back up the author certificate. Keep `tizen` and `sdb` on PATH or supply absolute tool paths.

Run the following in PowerShell 7. Replace the example private address with the **TV address** and use your actual signing profile name.

```powershell
$tv = '192.168.1.50'
./tools/package.ps1 -Profile MySamsungTV
./tools/install.ps1 -Address $tv -Widget ./artifacts/BlackPearl-0.1.0.wgt
```

`npm run build` alone produces `dist` and an **unsigned** ZIP for inspection. The signing script uses those web files to make a Samsung-signed `.wgt`. Renaming a ZIP does not sign it. The widget ID is `BPearlTV01.BlackPearl`. Keep the package ID and signing identity stable.

### 3. Pair and browse

1. Open BlackPearl on the TV. Enter the **PC address and port** from the Samsung TV card. Give the display a recognizable name.
2. Select **Show pairing code**. Enter the groups of hex characters on the PC and choose **Pair TV**, or use the phone instructions below. The one-use code expires after two minutes.
3. Browse Home, Films, Shows, Anime, saved queues and Search. Use the arrows and OK to navigate. Back closes overlays, returns to the previous screen or leaves playback. The remote's supported media keys also work. Left and right skip ten seconds when controls are hidden.
4. The PC saves viewing progress. To allow manual watched marks and edits to Continue watching, enable the separate permission under the paired TV. Remove the TV from the PC's list to revoke its access.

The app uses [Samsung WidgetData](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/widgetdata-api.html) for its pairing credential. With that API unavailable, pairing lasts for the session. The TV needs WebRTC data channels, Web Crypto and Media Source Extensions with H.264/AAC playback. A firmware update by itself does not confirm all of these capabilities. The TV settings screen displays the browser version.

### 4. Use the phone as a remote

Build the companion with Flutter 3.50.1 and the Android SDK. Follow the [mobile build guide](https://github.com/Svovoniks/BlackPearlMobile/blob/22eb93777ae488e0eb6b5c7b9eeaf0328c2aee94/README.md) for Android dependencies and signing. Use a test device for the debug build. An installed release signed with a different key cannot be upgraded by this debug APK.

```powershell
Push-Location companions/mobile
flutter pub get
flutter test
flutter build apk --debug
Pop-Location
```

Pair the updated phone app with this PC as usual. Under **Paired phones and TVs** on the PC, enable **Allow pairing and controlling TVs at home** for the phone. Keep all three devices on the same home network.

- Choose **Play on → Pair a TV** to scan the TV code or enter it manually. If you already paired on the PC, just choose the named TV under **Play on**.
- Choose a title or queue on your phone, or use the Remote tab to search and navigate. Transport controls include pause, seek, previous, next, loop, audio and subtitles. The TV streams directly from the PC, so the phone may disconnect.
- With a video playing on the phone, minimize its player, choose the TV and tap **Continue on TV**. The phone pauses and waits for playback confirmation. If the transfer fails, resume the paused phone video.
- Choose **This phone** or the PC under **Play on** to switch back. TV power and system volume stay on the Samsung remote.

## Private updates from the PC

Enrollment is optional and local to each TV. The PC needs its SDK tools and permission to deploy to that TV. The feed can be a local folder on the PC or a private HTTPS directory. No TV code is downloaded into the running web app.

### Set up the release key and feed once

Keep the signing key outside the project and the feed. The release key signs the update metadata. The separate Samsung profile signs the widget. For a first home test, use the Windows PC itself as the staging machine.

```powershell
$keys = Join-Path $HOME 'BlackPearlTV-keys'
$feed = Join-Path $HOME 'BlackPearlTV-feed'
node tools/create-keys.mjs $keys
node tools/release.mjs ./artifacts/BlackPearl-0.1.0.wgt "$keys/release-key.pem" $feed
```

On the PC, choose **Copy TV update ID** on the paired TV. Use that ID and the TV's IPv4 address. Reserving the TV address in the router avoids re-enrollment after DHCP changes. Run these commands under the same Windows account as BlackPearl.

```powershell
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

The local feed is ready immediately. For a group, copy the versioned widget and then `manifest.json` to the same HTTPS directory and enroll each PC with the direct manifest URL. Redirects and login pages are unsupported. Only distribute the public key to enrolled PCs. The optional final arguments to `release.mjs` are the channel name and minimum PC version, defaulting to `private` and `0.3.194`. Match the channel with `-Channel` during enrollment. The manifest expires after 30 days. Re-stage the exact same file to renew its metadata. Never ship different bytes under an existing version.

- The PC checks at most every ten minutes while the TV app is idle, or on the next idle report after a manual check. It verifies the release signature, channel, expiry, versions, package digest, widget identity and presence of Samsung signatures. Samsung validates the widget signatures during installation.
- The TV must be idle again immediately before installation. Paused video, playback, an open title or menu, loading, a hidden app or a lost connection defers the update. The PC never silently uninstalls a working app. SDK success and confirmation from the newly opened version are separate states.
- Open BlackPearl again after deployment if the TV closes it. If the PC reports an address change, update the enrollment. If the TV refuses installation, check Developer Mode, the PC address, DUID, SDK access and certificate validity. A TV reset or a lost authorization can require manual setup again. Test pairing, icon retention and an in-place upgrade on your actual TV before relying on unattended updates.
- To disable checks, remove the TV's JSON enrollment under `%LOCALAPPDATA%\BlackPearlTV`. For recovery, package the last working code under a higher version. A future public build would use Samsung's store update process.

## How it works and how to check it

The packaged UI uses TypeScript, Preact and Vite, targeting Chromium 76. The .NET host signs LAN signaling and uses the existing WebRTC control and media channels. The PC prepares H.264/AAC streams using FFmpeg. A custom hls.js loader reads pieces over the authenticated connection, up to 1080p. This first version does not promise direct 4K HDR or surround passthrough. Track availability depends on PC conversion. The TV saves progress every ten seconds and on pause and stop. The [desktop patch](patches/desktop.patch) includes the protocol extension. After restoring the companions, see the Samsung TV section in `companions/desktop/PHONE-REMOTE.md`.

Run `npm test` after restoring companions and installing dependencies. The integration test needs .NET 10, Google Chrome, FFmpeg on PATH and a working local WebRTC stack. Set `BLACKPEARL_FFMPEG` to the full executable path outside a standard Linux installation. The test uses a generated 40-second clip, a disposable library and two browser contexts. It checks enrollment, permission denial, reconnect, search, series, queues, video conversion, phone commands, continued playback, resume, revocation and update handling. SDK calls are simulated. Release validation uses temporary keys and deliberately invalid cases.

The PC and phone sources have their own tests. Windows WPF appearance, a real Android install, camera pairing, media on the physical TV and a Samsung-signed in-place upgrade still need device verification.
