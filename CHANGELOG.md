# BlackPearl for Samsung TV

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
