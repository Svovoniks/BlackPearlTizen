# BlackPearl for Samsung TV

Browse a [BlackPearl](https://github.com/Svovoniks/BlackPearl) library on a Samsung TV and stream video from a Windows PC over your home network. Use the TV remote or control playback with [BlackPearl Mobile](https://github.com/Svovoniks/BlackPearlMobile) on Android. Playback continues if the phone disconnects.

BlackPearl for Samsung TV targets Tizen 6.0 or later on a local IPv4 network. Installation uses Samsung Developer Mode and your own TV signing profile. Playback has been tested in Chrome with a local PC host. Installation, playback and in-place updates on Samsung hardware still need verification.

## Install on your TV

For an SDK-free Windows host, see [local signing](#local-signing-on-windows). To install from a development laptop instead, use **one** command below on your development laptop. [Ongoing updates](#updates) can run from a separate Windows PC without installing the SDK there. The installer asks for the TV's IPv4 address and your signing profile name. It connects to that exact TV, builds the current TV source in a temporary folder, signs it locally, installs the widget, and clears its temporary files. It never asks for your Samsung password. The commands run the public installer from this repository's main branch. You can inspect [the PowerShell script](install.ps1) or [the Bash script](install.sh) before running it.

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
3. Tap the arrows to move, **OK** to select and **Back** to go back. Move left from the first tile of a row to open the sidebar. Press **Right** to enter a category or return to your place in the current one. More titles load as you scroll.
4. The PC saves viewing progress. The permission under the paired TV allows manual watched marks, changes to Continue watching and online subtitle downloads. Remove the TV from the PC's list to revoke its access.

On Home, Up and Down move one row at a time. Moving back to Continue watching reveals the full banner. Choose **Mystery pick** in the sidebar to redraw with watch history, type and length filters. Your last completed draw and filters stay in memory when switching sections during the same session. Long night includes films over two hours and shows with at least six episodes when the PC supplies that information.

On a film or show, press **Down** from the title controls to reach more films or the season selector. Press **Up** from the first row of films or the season selector to return. Episodes show their watch status separately from the selected title.

Films and episodes show **Mark watched** when unwatched or in progress and **Mark unwatched** when watched. Films change immediately. For a show, the selected episode sets the action for all three choices. Choose **This episode**, the season or **Entire show**. Season and show changes ask for confirmation. Use **OK** to select and **Back** to cancel. With only arrows, hold **Right** to select and use **Cancel** or the close button to leave.

**Search** updates while you type. Press **Down** to browse results and **Up** from the first row to edit your search.

Under **Settings → Controls**, press **OK** to enable either shortcut. Both start off. If your remote only has arrows, you can use **OK** on the [phone remote](#use-the-phone-as-a-remote). The TV remembers your choices and the colors you choose under **Settings → Themes**.

- **Back and Select** lets you hold **Left** to go back or **Right** to select. Release when prompted.
- **Jump to top** lets you hold **Up** until the confirmation bar fills. The prompt appears after half a second when scrolled down. Release before 750 ms to move up one row.

In **Settings → Change address**, choose **Back to Settings** to discard your edits and stay connected. **Reconnect** tries the new address. The TV keeps the previous address until the new connection succeeds.

During playback, press **Up** to focus the timeline, even when the controls are hidden. Tap **Left** or **Right** for ten seconds, or hold to scan faster and release at the time you want. You can also drag the bar with a pointer. **Down** returns to the controls. With the controls hidden, Left and Right still skip ten seconds.

When autoplay is on and another episode or queue item is available, **Up next** appears at the end. Choose **Play now**, **Cancel** to return to the library, or wait 15 seconds to continue automatically.

The speaker and subtitle buttons show the selected languages and track details such as **5.1** or **SDH**. **Off** means subtitles are available but disabled. Audio, subtitles and quality open above the player controls. The repeat icon cycles through off, repeat all and repeat one.

With BlackPearl desktop **0.3.217 or later**, open **Subtitles → Search online** during playback or select the subtitle icon on a film or episode page. Enable **Allow watch history edits and subtitle downloads** for that TV under **Settings → Profile** on the PC. If you already allowed watch history edits, downloads are enabled too. Older hosts keep their existing track menus.

The PC searches OpenSubtitles.com using the selected video and your desktop language preferences. You can edit the title or choose a language. Select a release to download it using the PC’s configured account and daily allowance. The PC saves subtitles beside the video, matching its name and adding the language (for example, `Movie.en.srt` for `Movie.mkv`). If the video folder is read-only, the PC saves them in BlackPearl’s data folder instead. The TV checks both locations for SRT, ASS and SSA text files each time you play the video. During playback the player briefly reloads at the same position with the new track selected. From a title page, the selection applies when you play that video.

Change autoplay and subtitle size under **Settings**. The size applies to text subtitles. Subtitles already embedded in video frames keep their original size.

The app uses [Samsung WidgetData](https://developer.samsung.com/smarttv/develop/api-references/samsung-product-api-references/widgetdata-api.html) for its pairing credential. With that API unavailable, pairing lasts for the session. The TV needs WebRTC data channels, Web Crypto and Media Source Extensions with H.264/AAC playback. A firmware update by itself does not confirm all of these capabilities. **Settings → About this TV** displays the browser version.

### Use the phone as a remote

Pair the updated phone app with this PC as usual. Under **Paired phones and TVs** on the PC, enable **Allow pairing and controlling TVs at home** for the phone. Keep all three devices on the same home network.

- Choose **Play on → Pair a TV** to scan the TV code or enter it manually. If you already paired on the PC, just choose the named TV under **Play on**.
- Choose a title or queue on your phone, or use the Remote tab to search and navigate. Transport controls include pause, seek, previous, next, loop, audio and subtitles. The TV streams directly from the PC, so the phone may disconnect.
- With a video playing on the phone, minimize its player, choose the TV and tap **Continue on TV**. The phone pauses and waits for playback confirmation. If the transfer fails, resume the paused phone video.
- Choose **This phone** or the PC under **Play on** to switch back. TV power and system volume stay on the Samsung remote. While a TV is selected, use the in-app remote. Android notification and lock-screen controls for PC playback return after you switch back.

## My Camera

Choose **Settings → Folders → Add camera folder** on a PC running [BlackPearl 0.3.205](https://github.com/Svovoniks/BlackPearl/releases/tag/v0.3.205) or later. You can also mark an existing folder **My Camera**. Paired TVs on the home network can browse those folders. Open **My Camera** on the TV, then choose a folder to see photo and video thumbnails. Tap the arrows to move, hold **Right** to select, and hold **Left** to go back. These controls work throughout the gallery and its dropdowns even when the global shortcuts are off. Use **Sort** above the grid to choose filename (A–Z or Z–A), modification time (newest or oldest first), or photos or videos first. Folders stay at the top. The TV remembers the choice. Left and Right follow the grid order when you open a file. Slideshow order is independent.

The grid loads visible thumbnails first and prepares nearby rows as you scroll. With a pointer, drag the scrollbar on the right or click the track to move a page. The arrows continue from the new position. **Show more** adds the next 60 items.

When nearby rows are ready and the grid stays still for 1.2 seconds, compatible PCs start saving thumbnails for the rest of the open folder, including photos beyond **Show more**. The TV requests one file at a time and receives only a status byte. The previews stay in the PC’s shared disk cache until needed. Scrolling or opening a photo pauses this work. Leaving the folder stops it. This pass skips subfolders and stops when the cache is full. Older PCs still serve visible and nearby rows.

Select a file to view it, or choose **Slideshow** to include all photos and videos in the open folder and its subfolders. At the top level it includes every camera folder. To combine albums, choose **Select folders** and check the folders you want. **Add this folder** includes the open folder. Choose **Done** to keep browsing and select more folders elsewhere. **Slideshow** combines the selected folders and all their subfolders. Overlapping selections include each file once. **Clear all** returns to the open folder.

During playback, tap **Left** or **Right** for the previous or next file, **Down** to pause or resume, and **Up** to return to the gallery. These keys work even when the bar is hidden. Down on a single photo starts a slideshow from that photo. OK and Back also work. In **Slideshow settings**, hold Right to open a dropdown, choose with Up or Down and hold Right to save. Tap Left or Right to switch dropdowns. Hold Left to cancel. This TV remembers photo duration, fade, slide or cut transition, filename, modification time or shuffle order, repeat and video sound. The TV looks up to three items ahead, decoding photos and buffering one upcoming video. Automatic changes wait until the next slide is ready. Left and Right skip the transition. Slideshows hold the last frame of each video for two seconds before moving on. You can pause or skip during that time. Camera playback does not update watched status or Continue watching.

## Updates

**Experimental and off by default.** The [Releases page](https://github.com/Svovoniks/BlackPearlTizen/releases) lists the changelog, publisher-signed metadata and checksums. The desktop client ignores pre-releases. A TV cannot install the public ZIP directly.

### Local signing on Windows

1. In BlackPearl for Windows **0.3.198 or later**, enable Phone remote in Settings → Profile. Under Samsung TV choose **Add Samsung TV**. Follow the on-screen Developer Mode instructions, enter the **Windows PC's address** on the TV and restart it. Find the TV or enter its address.
2. Use [Samsung Certificate Manager](https://developer.samsung.com/smarttv/develop/getting-started/setting-up-sdk/creating-certificates.html) on a development machine to obtain an author and distributor certificate for the TV device ID. Keep the same author on every upgrade and back it up securely. If Samsung requires installation permission, use Device Manager on the development machine and switch the TV's host back to the Windows PC afterwards.
3. Import the two password-protected .p12 files into BlackPearl. Keep the files and passwords private. The host saves the profile under the Windows user account. It needs no separate SDK, additional service or command line tools. Sign in only in Samsung's tools.
4. Install the TV app and [pair it](#pair-and-browse). For an already paired TV, open BlackPearl on the TV, then choose **Settings → Profile → Paired phones and TVs → Manage TV** on Windows and save the signing profile. Enable automatic updates only after trying a manual installation on the hardware. To update manually, open the TV library and select **Check for TV update** under **Paired phones and TVs** on Windows. With automatic updates off, choose **Install** for the offered version. With them on, **Check for TV update** can install a newer version immediately. To skip the 90-second idle wait, use BlackPearl for Windows **0.3.215 or later** and TV app **0.1.10 or later**. When upgrading an older TV app, leave its library open without using the remote for 90 seconds once.

Pairing and playback work independently of the update profile. BlackPearl for Windows uses the existing profile saved through **Manage TV** or **Save for updates**. If you have only paired the TV, save the profile once to enable installation.

Windows checks the [latest signed release metadata](https://github.com/Svovoniks/BlackPearlTizen/releases/latest/download/portable.json) against the pinned publisher key, then downloads the archive from that exact version. It verifies the hash, contents and app identity and applies both Samsung signatures locally. The public package contains no per-TV IDs or Samsung signing keys.

### Configure publishing

The publisher key in `tools/release-public.pem` must match the Windows pin. Coordinate any key change with a desktop release. The `tv-signing` environment must restrict deployment to the `main` branch.

To configure the publisher secret from a trusted checkout, sign in with the GitHub CLI and run `bash tools/configure-ci.sh`. The script checks that `~/BlackPearlTV-keys/release-key.pem` matches the pinned key and sets only `TV_RELEASE_PEM`. Use `--keys DIR` to select another directory. Back up the private key securely. Keep Samsung certificates on the Windows PC.

### Publish a version

1. Increase the three-part version with `npm version patch --no-git-tag-version`. Add a matching section such as `## 0.1.5` to [CHANGELOG.md](CHANGELOG.md). Run the checks, review and push the change to main. This builds and tests with a disposable publisher key.
2. On **main**, select [Run workflow](https://github.com/Svovoniks/BlackPearlTizen/actions/workflows/tv.yml) and check **Publish a portable TV release**. You can also use `gh workflow run tv.yml --ref main -f publish=true`. Only a manual release uses the protected signing environment.
3. The workflow signs the portable release metadata. A separate job verifies the signature and archive, creates a draft for the exact commit, checks GitHub's SHA-256 digests against all uploads, publishes it as the latest release and verifies it again. If a draft fails verification, inspect it before retrying. Publish a higher version before the metadata expires after one year. Never overwrite a published version.

### Check the first upgrade on a real TV

- Install a lower build with the same author first. Publish a higher version. Open the TV library and select **Check for TV update** in Windows. With a compatible PC and TV, try the manual update immediately after using the remote. Older versions, including TV 0.1.9 and earlier, still require 90 seconds without input for installation. Automatic checks always wait for 90 seconds of inactivity and run at most once every ten minutes.
- Confirm that playback, a paused video or an open title defers the update. Return to the library. The host verifies the release, stages the widget and asks the paired TV for fresh permission. Samsung validates the signatures and device eligibility. The PC never tries to uninstall the app.
- If the TV closes BlackPearl, reopen it. Check the version in Windows and confirm the icon, pairing and watch progress survived. The host reports installation and version confirmation separately. A TV reset, new address or expired permission can require manual setup. Keep automatic delivery opt-in pending physical testing.

## How it works and how to check it

The packaged UI uses TypeScript, Preact and Vite, targeting Chromium 76. The PC signs LAN signaling and uses the existing WebRTC control and media channels. With a PC advertising `tv-stream-v1`, the TV prepares one selection for up to 25 seconds. Opening playable details starts immediately. On Home and Mystery pick, Play or Resume must stay focused for 350 ms. Moving away cancels the preparation. Playback and watch history wait for Play.

During the last seven seconds of playback, the TV can prepare the opening of the next autoplay or queue item once the current video has enough buffered data. It leaves the decoder on the current video. The PC confirms the selection and tracks before the TV uses the prepared data. The 15-second Up next countdown is unchanged.

When you seek beyond the direct playback buffer, the TV uses the open file index to find a keyframe and refill the existing player. A dropped audio or video track can still require reopening the stream. Decoding failures can still switch to PC conversion.

The TV checks Media Source Extensions support and uses [Mediabunny](https://github.com/Vanilagy/mediabunny) to repackage compatible MP4 or MKV tracks into fragmented MP4. The HTML video element still uses the TV's decoders. The PC uses FFprobe for track information. Supported SDR H.264 and HEVC video can keep the original compressed picture. Incompatible audio is converted to stereo AAC on the PC. Older hosts, unsupported video, burn-in subtitles, HDR tone mapping, lower quality requests and a failed direct decode use the existing FFmpeg and hls.js path up to 1080p. Hardware codec support varies by model.

The TV saves progress every ten seconds and on pause and stop. See the [host protocol](https://github.com/Svovoniks/BlackPearl/blob/master/PHONE-REMOTE.md) for the PC side.

### Interactive UI previews

The default way to review TV interface changes is a full-screen, self-contained HTML preview. After `npm ci`, run `npm run preview -- --name Camera --screen "Camera roll"`. Omit `--screen` to start on Home. Use a fresh name for each review or omit `--name` for a timestamp.

Open the printed HTML file locally. The second file, ending in `-inline.html`, fits an inline viewer. Both use the checked-out app at 1920 × 1080 and include a sample library, screen picker, remote and full-screen control. The preview simulates pairing, movies and TV episodes. The preview needs no TV, account, server or personal media. Review files stay under `artifacts` and outside the TV package.

Use `npm run preview -- --name Camera-Video --screen Slideshow` to open on a paused flower time-lapse. Press **Down** to play or pause, **Left** or **Right** to step, and **Up** to return to the gallery. My Camera plays two silent videos embedded in the HTML. Each clip holds its last frame for two seconds before the next slide. The samples are [MDN’s flower time-lapse](https://developer.mozilla.org/shared-assets/videos/flower.webm) and [garden footage from Pexels via MDN](https://github.com/mdn/shared-assets/pull/59).

Run `npm run test:preview` with Playwright Chromium installed, or set `CHROME_CHANNEL=chrome` to use installed Chrome. The walkthrough checks the remote, folder picker, settings, slideshow and navigation without network requests.

### Development

Run `npm ci` and `npm test` in a TV checkout. The build writes `dist` and an unsigned ZIP for inspection and targets `BPearlTV01.BlackPearl`. The installer tests use temporary SDK stubs on a POSIX host. Install Bash and PowerShell to exercise both. They build the real TV source and test the CLI arguments, prompts, packaging, target selection and failure handling without contacting a TV.

The optional end-to-end suite uses an external [desktop source checkout](https://github.com/Svovoniks/BlackPearl) with manual TV update support, .NET 10, Google Chrome, FFmpeg and a working local WebRTC stack. By default it looks for a sibling directory named `BlackPearl`. Set `BLACKPEARL_DESKTOP_SOURCE` to an absolute path to use another checkout. Set `BLACKPEARL_FFMPEG` to the executable path outside a standard Linux installation.

```bash
BLACKPEARL_DESKTOP_SOURCE=/path/to/BlackPearl npm run test:integration
```

The integration tests use generated clips, a disposable library and two browser contexts. They check pairing, permission denial, reconnect, search, series, queues, video conversion, subtitle placement, phone controls, continued playback, resume, revocation, the update prompt for a paired TV without a signing profile, and manual and automatic update readiness. The direct playback test exercises MP4 and MKV preparation, seeking, cancellation and decoder fallback in Chrome with a simulated transport. Release validation uses temporary keys and deliberately invalid cases. Testing installation requires a Samsung TV.

To exercise CI signing locally after building the TV app, use .NET 10 and run the following commands.

```bash
dotnet restore tools/Signing --locked-mode
dotnet build tools/Signing -c Release --no-restore
node --test test/signing.test.mjs test/publish.test.mjs test/configure.test.mjs
```

The tests use a disposable publisher key and a simulated GitHub CLI. With the integration host built and `BLACKPEARL_DESKTOP_SOURCE` set, they also verify the signed portable archive with the desktop code.
