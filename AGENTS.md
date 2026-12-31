# TV remote controls

Never add new controls, key bindings, shortcuts, hold actions or on-screen control hints unless the user explicitly requests them. A visual change should preserve the screen's existing controls. Use the arrows for navigation, OK to select and Back to cancel. Keep global hold shortcuts opt-in and preserve media key, phone and pointer support.

- Give focus a clear visible state, move predictably between rows and return to the originating control when a menu or viewer closes. Check sparse rows, scrolling, dropdowns and hidden overlays. Avoid trapping focus or requiring repeated presses to cycle through a long list of values.
- Preserve existing four-arrow flows where they already exist. In My Camera, tap arrows to move, hold Right to select and hold Left to go back. During camera playback, Left and Right step, Down pauses or plays, and Up returns to the gallery. A hold must not also perform a tap, and a repeating key must not repeatedly toggle an action.
- Before handing over a UI change, test the full flow with the screen's existing remote controls at default settings. Check cancel, re-entry, focus restoration and the optional shortcuts. Test arrow-only flows with just the four arrows where supported. Add a regression test for any requested interaction change.

# Showing TV interface changes

By default, give the user a full-screen interactive HTML preview of every TV UI change. Build it from the current TV source with `npm run preview -- --name <unique-name> --screen "<screen>"` after installing dependencies. Choose the affected screen from the preview's jump menu, or extend the sample browser in [tools/preview/bridge.js](tools/preview/bridge.js) when the change introduces a new screen or state.

- Keep the 1920 × 1080 app, screen jumps, remote buttons, keyboard navigation and fullscreen. Center the TV above its controls. Omit the notes sidebar, pin and export controls, and About section. Use sample media only. Keep the preview offline and out of the TV package.
- Test the affected controls with the remote and pointer. Look at the rendered screens. Check the preview with `npm run test:preview` and verify the version you give the user. Identify simulated playback and anything that still needs Samsung hardware.
- Save a distinct self-contained copy on the user's Desktop when available, preserving earlier previews. Link that full-size file in the reply. In a chat supporting inline HTML, also preview and render the matching `-inline.html` file in the thread. Keep the remote and screen picker usable in both versions.
