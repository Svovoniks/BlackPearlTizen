# BlackPearl for Samsung TV

## 0.1.14

- Mystery pick shows every matching title once before repeating. Changing a filter starts a fresh round. Switching sections keeps your place for the rest of the session.
- Removed the Download subtitles button from film and episode details. You can still download subtitles during playback under **Subtitles → Search online**.

## 0.1.13

- Move between Home rows, seasons, episodes and related movies with shorter transitions. Focus lands immediately, even when you change direction.
- Download subtitles from a movie or episode page, or choose **Subtitles → Search online** during playback. Pick a language and a release. The PC saves the file for later and the TV resumes at the same position with the new track selected.
- Subtitle downloads use BlackPearl desktop **0.3.217 or later** and its OpenSubtitles.com allowance. Under **Settings → Profile** on the PC, enable **Allow watch history edits and subtitle downloads** for the paired TV. TVs with watch history edits already enabled have access.

## 0.1.12

- The player now shows the selected audio and subtitle languages alongside details such as 5.1 and SDH. The subtitle button shows Off when subtitles are available but disabled.
- Repeat uses a fixed-size icon for off, repeat all and repeat one. Switching modes keeps the other controls in place, and the icon updates when you change repeat from your phone while playback is paused.

## 0.1.11

- Mark an episode, a season or an entire show as watched or unwatched. The selected episode determines the action. Season and show changes ask for confirmation.
- On compatible PCs, the TV starts preparing video when you open a title or pause on Play or Resume. It can also prepare the next episode or queue item during the last seven seconds of playback.
- Seeking in direct playback now reuses the open video and its index to reduce trips back to the preparing screen.
- Lighter transitions reduce work on slower TVs. Title artwork appears in its final layout, and tapping Up no longer flashes the Jump to top prompt.
- Mystery pick remembers your draw and filters when you switch sections during the same session.

## 0.1.10

- Start an update from BlackPearl for Windows 0.3.215 or later while the TV library is open, even if you just used the remote. Automatic updates still wait for 90 seconds of inactivity. Installing this version from an older TV app still needs that wait once.
- Windows now signs updates using the Samsung profile saved through **Manage TV**. Existing pairings and saved profiles stay in place. If you used only the old PowerShell setup, save a profile in **Manage TV** to receive updates.

## 0.1.9

- Fixed a bug that could turn portrait phone videos sideways during direct playback, including in My Camera and slideshows. The TV now keeps the original rotation without re-encoding the video.

## 0.1.8

- My Camera loads the photos on screen first and prepares nearby rows as you scroll. Use the new scrollbar to drag or page through the grid with a pointer, then keep browsing with the remote.
- When the grid is idle, compatible PCs prepare thumbnails for the rest of the open folder, including items beyond Show more. The TV leaves those previews on the PC until you get near them. Scrolling or opening a photo pauses the work.

## 0.1.7

- Sort My Camera by filename or modification date, or put photos or videos first. The TV remembers your choice. Left and Right follow that order in the viewer, and slideshows keep their own order.
- Return to the grid faster with recent thumbnails kept in memory during the connection. The updated desktop host also shares saved previews across app restarts.

## 0.1.6

- Browse photo and personal video folders from your paired PC in My Camera. On BlackPearl desktop 0.3.205 or later, add or mark a camera folder in Settings.
- Start a slideshow from the current folder, or choose several folders. Subfolders are included. Set photo duration, transitions, playback order, repeat and video sound in dropdowns.
- The TV prepares upcoming items, holds the last video frame for two seconds and waits for the next picture before changing slides. Slide fades the previous picture to black as the next one moves into place.
- In the gallery, hold Right to select and Left to go back. During playback, use Left and Right to skip, Down to pause or play and Up to return.

## 0.1.5

- Resume your latest title from the Home banner. Switch categories from the sidebar, browse without page buttons, and see search results as you type.
- Browse seasons and episodes below a full-screen title view. Watch status stays visible, and marking a title watched keeps you on that title. Mystery pick now has filters and a redraw button.
- Choose a theme in Settings. Optional hold shortcuts for Back, Select and Jump to top start off. Hold Up until the bar fills to glide back through Home without reloading its artwork.
- Seek with the remote or drag the timeline. Audio, subtitles and quality open beside the player controls. The next episode offer includes a countdown, Play now and Cancel.
- With the new desktop update, opening a title prepares playback without changing your watch history. Supported MP4 and MKV files can play without re-encoding video. The PC can convert just the audio, and older hosts keep using the existing conversion path.

## 0.1.4

- The TV now follows subtitle alignment tags such as `{\an8}` and hides formatting codes in SubRip text. A sign at the top and dialogue at the bottom can appear at the same time.

## 0.1.3

- Windows can verify the common TV build and sign it with your own Samsung profile. No Samsung certificate or device ID is required in GitHub for local signing.
- The private encrypted widget remains available when the maintainer also configures a CI signing profile.

## 0.1.2

- Get encrypted TV updates through GitHub Releases. BlackPearl for Windows checks the signed manifest, pins the package to that release and requests installation when the TV app is idle.
- See the version, release notes and SHA-256 checksums for each update on GitHub.
- Prepare the Windows enrollment bundle before adding a Samsung certificate. Earlier enrollment bundles keep their keys.

## 0.1.1

- Browse your library on a Samsung TV and play media over your home network.
- Control playback with the Samsung remote or BlackPearl Mobile on Android.
- Install from a laptop using a guided Bash or PowerShell script and your own Samsung TV certificate.
