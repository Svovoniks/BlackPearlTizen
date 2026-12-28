interface WidgetData {
  read(ok: (value: string) => void, fail: () => void): void;
  write(value: string, ok: () => void, fail: () => void): void;
  remove(ok: () => void, fail: () => void): void;
}
declare global {
  const __VERSION__: string;
  interface Window {
    webapis?: {
      widgetdata?: WidgetData;
      appcommon?: {
        AppCommonScreenSaverState: { SCREEN_SAVER_ON: number; SCREEN_SAVER_OFF: number };
        setScreenSaver(state: number): void;
      };
    };
    tizen?: {
      tvinputdevice: { registerKey: (name: string) => void };
      application: { getCurrentApplication: () => { exit: () => void } };
    };
  }
}
export interface Pair {
  address: string;
  name: string;
  pcId: string;
  phoneId: string;
  secret: string;
}
export function readPair(): Promise<Pair | null> {
  return new Promise((resolve) => {
    const fallback = () => resolve(null);
    const store = window.webapis?.widgetdata;
    if (!store) return fallback();
    try {
      store.read((data) => {
        try {
          const p = JSON.parse(data);
          resolve(/^[0-9a-f]{64}$/i.test(p.secret) && p.address ? p : null);
        } catch {
          fallback();
        }
      }, fallback);
    } catch {
      fallback();
    }
    setTimeout(fallback, 2500);
  });
}
export function savePair(p: Pair | null): Promise<boolean> {
  return new Promise((resolve) => {
    const store = window.webapis?.widgetdata;
    if (!store) return resolve(false);
    try {
      if (p)
        store.write(
          JSON.stringify(p),
          () => resolve(true),
          () => resolve(false)
        );
      else
        store.remove(
          () => resolve(true),
          () => resolve(false)
        );
    } catch {
      resolve(false);
    }
    setTimeout(() => resolve(false), 3000);
  });
}
export function addressOf(value: string) {
  const [ip, port = '47830', ...extra] = value.trim().split(':');
  const parts = ip.split('.');
  const [a, b] = parts.map(Number);
  if (
    extra.length ||
    parts.length !== 4 ||
    !parts.every((p) => /^(0|[1-9]\d{0,2})$/.test(p) && +p <= 255) ||
    !(a === 10 || (a === 192 && b === 168) || (a === 172 && b >= 16 && b <= 31) || ip === '127.0.0.1') ||
    !/^4783[0-9]$/.test(port)
  )
    throw Error('Enter the local IPv4 address and port shown in PC Settings.');
  return ip + ':' + port;
}
export function newCode() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}
export function registerKeys() {
  for (const name of [
    'MediaPlayPause',
    'MediaPlay',
    'MediaPause',
    'MediaStop',
    'MediaRewind',
    'MediaFastForward',
    'MediaTrackPrevious',
    'MediaTrackNext'
  ]) {
    try {
      window.tizen?.tvinputdevice.registerKey(name);
    } catch {
      /* Optional keys vary by remote. */
    }
  }
}

// The TV should protect static screens, including a paused player and the
// countdown before the next episode. Listen once on the shared video element.
export function manageScreenSaver(video: HTMLVideoElement) {
  let suppressed = false;
  const setSuppressed = (playing: boolean) => {
    if (playing === suppressed) return;
    try {
      const api = window.webapis?.appcommon;
      if (!api) return;
      const states = api.AppCommonScreenSaverState;
      api.setScreenSaver(playing ? states.SCREEN_SAVER_OFF : states.SCREEN_SAVER_ON);
      suppressed = playing;
    } catch {
      // Unsupported on some devices and in the browser test player.
    }
  };
  let slideshow = false;
  const restore = () => setSuppressed(slideshow && !document.hidden);
  video.addEventListener('playing', () => setSuppressed(!document.hidden && !video.paused && !video.ended));
  for (const event of ['pause', 'ended', 'emptied', 'error']) video.addEventListener(event, restore);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) restore();
  });
  window.addEventListener('pagehide', () => setSuppressed(false));
  return (active: boolean) => {
    slideshow = active;
    setSuppressed(!document.hidden && (active || (!video.paused && !video.ended)));
  };
}
