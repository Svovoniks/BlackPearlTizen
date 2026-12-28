# Design for a four-arrow TV remote

Assume the user has only Up, Down, Left and Right. Design a complete way to reach, activate and leave each new control using those four keys. Keep OK, Back, media keys, the phone and pointer as additional ways to interact. Keep the global hold shortcuts opt-in.

- Give focus a clear visible state, move predictably between rows and return to the originating control when a menu or viewer closes. Check sparse rows, scrolling, dropdowns and hidden overlays. Avoid trapping focus or requiring repeated presses to cycle through a long list of values.
- Label direct arrow actions and holds on the TV screen. Make them legible from the couch and give immediate feedback. A hold must not also perform a tap, and a repeating key must not repeatedly toggle an action. In My Camera, tap arrows to move, hold Right to select and hold Left to go back. During camera playback, Left and Right step, Down pauses or plays, and Up returns to the gallery.
- Before handing over a UI change, drive its entire flow using only those four keys with default settings. Test taps, holds, cancel, re-entry and focus restoration. Check the optional shortcuts as well. Add a regression test for new remote interactions.

# Showing TV interface changes

By default, give the user a full-screen interactive HTML preview of every TV UI change. Build it from the current TV source with `npm run preview -- --name <unique-name> --screen "<screen>"` after installing dependencies. Choose the affected screen from the preview's jump menu, or extend the sample browser in [tools/preview/bridge.js](tools/preview/bridge.js) when the change introduces a new screen or state.

- Keep the 1920 × 1080 app, screen jumps, remote buttons, keyboard navigation and fullscreen. Center the TV above its controls. Omit the notes sidebar, pin and export controls, and About section. Use sample media only. Keep the preview offline and out of the TV package.
- Test the affected controls with the remote and pointer. Look at the rendered screens. Check the preview with `npm run test:preview` and verify the version you give the user. Identify simulated playback and anything that still needs Samsung hardware.
- Save a distinct self-contained copy on the user's Desktop when available, preserving earlier previews. Link that full-size file in the reply. In a chat supporting inline HTML, also preview and render the matching `-inline.html` file in the thread. Keep the remote and screen picker usable in both versions.
