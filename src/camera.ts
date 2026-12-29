import type { Link, Message } from './link';
import type { Player } from './player';

export const settings = [
  ['Photos', '2 s', '3 s', '5 s', '8 s', '10 s', '15 s', '30 s'],
  ['Transition', 'Fade', 'Slide', 'Cut'],
  ['Order', 'Name', 'Oldest first', 'Newest first', 'Shuffle'],
  ['Repeat', 'Off', 'On'],
  ['Video sound', 'On', 'Off'],
  ['Sort', 'Name A–Z', 'Name Z–A', 'Newest first', 'Oldest first', 'Photos first', 'Videos first']
];
export const gridSort = settings.length - 1;
export const choices = [3, 1, 1, 1, 1, 1];
try {
  const saved = JSON.parse(localStorage.getItem('camera-slides') || '[]');
  settings.forEach((options, i) => {
    if (Number.isInteger(saved[i]) && saved[i] > 0 && saved[i] < options.length) choices[i] = saved[i];
  });
} catch {}
export function chooseOption(i: number, value: number) {
  choices[i] = value;
  try {
    localStorage.setItem('camera-slides', JSON.stringify(choices));
  } catch {}
}
export function gridFolders(entries: Message[], sort: number) {
  const folders = entries.filter((e) => e.level === 'folder');
  return sort === 2 ? folders.reverse() : folders;
}

// The PC supplies a name-ordered snapshot. Keep it intact for slideshow
// order, and use the same sorted view for both the grid and manual steps.
export function gridItems(entries: Message[], sort: number) {
  if (sort === 1) return entries;
  const folders = gridFolders(entries, sort);
  const files = entries.filter((e) => e.level !== 'folder');
  if (sort === 2) {
    files.reverse();
  } else if (sort === 3 || sort === 4) {
    files.sort((a, b) => (a.modified - b.modified) * (sort === 3 ? -1 : 1));
  } else {
    const first = sort === 5 ? 'photo' : 'video';
    files.sort((a, b) => Number(b.level === first) - Number(a.level === first));
  }
  return folders.concat(files);
}

// Keep compressed thumbnails only for this PC connection. The PC includes
// the modification time in each ID, so refreshed items get fresh pictures.
const thumbnails = new WeakMap<Link, Map<string, ArrayBuffer>>();
export async function cameraThumbnail(owner: Link, key: string, signal: AbortSignal) {
  let cache = thumbnails.get(owner);
  if (!cache) thumbnails.set(owner, (cache = new Map()));
  const hit = cache.get(key);
  const bytes = hit || (await owner.media.get(key, signal));
  if (!signal.aborted && bytes.byteLength <= 256 * 1024) {
    cache.delete(key);
    cache.set(key, bytes);
    if (cache.size > 100) cache.delete(cache.keys().next().value!);
  }
  return bytes;
}

// All tiles share the PC's four thumbnail workers. Keep the next two
// screens decoded, with a smaller buffer on the other side for reversals.
export function watchCameraGrid(owner: Link, grid: HTMLElement, items: Message[]) {
  const main = grid.closest('main')!;
  const columns = 5;
  const tiles = new Map<
    number,
    { request: AbortController; failed?: boolean; url?: string; image?: HTMLImageElement }
  >();
  let pending: number[] = [];
  let first = 0,
    end = 0,
    up = false,
    reading = 0;

  // The PC keeps the full album on disk. Request one preview at a time
  // and receive only a status byte, even beyond the last Show more row.
  let nextFile = 0,
    warmTimer = 0,
    closed = false;
  let warming: AbortController | undefined;
  function pauseWarmup() {
    clearTimeout(warmTimer);
    warmTimer = 0;
    warming?.abort();
    warming = undefined;
  }
  function scheduleWarmup(delay = 1200) {
    if (
      !owner.cameraWarm ||
      closed ||
      reading ||
      pending.length ||
      warmTimer ||
      warming ||
      nextFile >= items.length
    )
      return;
    warmTimer = window.setTimeout(async () => {
      warmTimer = 0;
      while (nextFile < items.length && (items[nextFile].level === 'folder' || tiles.has(nextFile))) nextFile++;
      if (nextFile === items.length) return;
      const request = (warming = new AbortController());
      const key = 'camera/' + items[nextFile].id + '/warm';
      let status = 0;
      try {
        status = new Uint8Array(await owner.media.get(key, request.signal))[0];
      } catch {
        // Leave unavailable hosts alone until the next visit.
      }
      if (request.signal.aborted) return;
      warming = undefined;
      if (status === 1) nextFile++;
      else if (status !== 2) nextFile = items.length;
      scheduleWarmup(status === 2 ? 100 : 15);
    }, delay);
  }

  function release(i: number) {
    const tile = tiles.get(i)!;
    tiles.delete(i);
    tile.request.abort();
    if (tile.url) {
      tile.image?.removeAttribute('src');
      URL.revokeObjectURL(tile.url);
    }
  }
  function pump() {
    while (pending.length) {
      const i = pending[0];
      const visible = i >= first && i < end;
      // Send a screenful immediately so the host needn't wait a network
      // round trip per group of four. Only two background reads at a time.
      if (reading >= (visible ? 20 : 2)) break;
      pending.shift();
      const request = new AbortController();
      tiles.set(i, { request });
      reading++;
      cameraThumbnail(owner, 'camera/' + items[i].id + '/thumb', request.signal)
        .then((data) => {
          if (request.signal.aborted) return;
          const tile = tiles.get(i)!;
          tile.url = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
          attach(i);
        })
        .catch(() => {
          if (request.signal.aborted) return;
          if (!visible && i >= first && i < end) {
            // The tile became visible during its speculative read.
            tiles.delete(i);
            pending.unshift(i);
          } else {
            // Remember failures so small scrolls don't hammer a bad file.
            tiles.get(i)!.failed = true;
          }
        })
        .finally(() => {
          reading--;
          pump();
        });
    }
    scheduleWarmup();
  }
  function attach(i: number) {
    const tile = tiles.get(i);
    // The first rows beyond Show more can already be in the cache.
    if (!tile?.url || tile.image) return;
    const image = grid.children[i]?.querySelector('img');
    if (image) {
      tile.image = image;
      image.src = tile.url;
    }
  }
  function update() {
    pauseWarmup();
    const top = grid.firstElementChild as HTMLElement;
    const bottom = grid.lastElementChild as HTMLElement;
    const rows = Math.ceil(grid.childElementCount / columns);
    if (!top || !main.clientHeight) return;
    // Use the full span to avoid accumulating rounded row heights in long albums.
    const step = rows > 1 ? (bottom.offsetTop - top.offsetTop) / (rows - 1) : top.offsetHeight;
    if (!step) return;
    const y = main.scrollTop - grid.offsetTop - top.offsetTop;
    const start = Math.min(grid.childElementCount, Math.max(0, Math.floor(y / step)) * columns);
    const oldFirst = first,
      oldEnd = end;
    if (first !== start) up = start < first;
    first = start;
    end = Math.max(first, Math.min(grid.childElementCount, Math.ceil((y + main.clientHeight) / step) * columns));
    const screen = Math.min(25, Math.ceil(main.clientHeight / step) * columns);
    const low = Math.max(0, first - screen * (up ? 2 : 1));
    const high = Math.min(items.length, end + screen * (up ? 1 : 2));
    for (const i of tiles.keys()) if (i < low || i >= high) release(i);
    pending = [];
    const queue = (i: number) => {
      if (items[i].level === 'folder') return;
      // Retry once on entering the viewport, including a previous
      // visible failure that never left the wider prefetch region.
      if (tiles.get(i)?.failed && i >= first && i < end && (i < oldFirst || i >= oldEnd)) release(i);
      if (tiles.has(i)) attach(i);
      else pending.push(i);
    };
    for (let i = first; i < end; i++) queue(i);
    const above = () => {
      for (let i = first - 1; i >= low; i--) queue(i);
    };
    const below = () => {
      for (let i = end; i < high; i++) queue(i);
    };
    if (up) {
      above();
      below();
    } else {
      below();
      above();
    }
    pump();
  }
  // Restore the saved scroll position before scheduling the first reads.
  const initial = requestAnimationFrame(update);
  main.addEventListener('scroll', update);
  const resize = window.ResizeObserver && new ResizeObserver(update);
  resize?.observe(grid);
  resize?.observe(main);
  return () => {
    closed = true;
    pauseWarmup();
    cancelAnimationFrame(initial);
    resize?.disconnect();
    main.removeEventListener('scroll', update);
    pending = [];
    for (const i of tiles.keys()) release(i);
  };
}

// Read the host snapshot in full so shuffle and date order span all batches.
export async function cameraFiles(owner: Link, selection: Message, current: () => boolean) {
  const items: Message[] = [];
  while (current()) {
    const m = await owner.ask('camera', { ...selection, offset: items.length });
    if (!current()) return;
    items.push(...m.entries);
    if (items.length >= m.total) return items;
    if (!m.entries.length) throw Error('Folder changed. Open it again.');
  }
}
export function sequence(entries: Message[], order: number) {
  const files = entries.filter((e) => e.level === 'photo' || e.level === 'video');
  if (order === 2 || order === 3) files.sort((a, b) => (a.modified - b.modified) * (order === 2 ? 1 : -1));
  if (order === 4) {
    for (let i = files.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [files[i], files[j]] = [files[j], files[i]];
    }
  }
  return files;
}

const lastFrameMs = 2000;

// Keep the decoded image alive alongside the blob URL. A manual request can
// use the same promise as a prefetch or jump ahead of the background queue.
class PhotoBuffer {
  private entries = new Map<
    string,
    { cancel: AbortController; image: HTMLImageElement; url: string; ready: Promise<string> }
  >();
  private batch = 0;
  constructor(private link: Link) {}
  read(item: Message) {
    const cached = this.entries.get(item.id);
    if (cached) return cached.ready;
    const entry = { cancel: new AbortController(), image: new Image(), url: '', ready: Promise.resolve('') };
    const { signal } = entry.cancel;
    this.entries.set(item.id, entry);
    entry.ready = (async () => {
      try {
        const bytes = await this.link.media.get('camera/' + item.id + '/photo', signal);
        if (signal.aborted) return '';
        entry.url = URL.createObjectURL(new Blob([bytes], { type: 'image/jpeg' }));
        const image = entry.image;
        if (image.decode) {
          image.src = entry.url;
          await image.decode();
        } else {
          await new Promise<void>((resolve, reject) => {
            image.onload = () => resolve();
            image.onerror = () => reject();
            image.src = entry.url;
          });
        }
        return signal.aborted ? '' : entry.url;
      } catch {
        // A speculative read can fail transiently. Allow a fresh foreground read.
        if (!signal.aborted) this.remove(item.id);
        return '';
      }
    })();
    return entry.ready;
  }
  private remove(id: string) {
    const entry = this.entries.get(id);
    if (!entry) return;
    this.entries.delete(id);
    entry.cancel.abort();
    if (entry.url) {
      // A quick skip can cancel decode before the browser has even started
      // reading the blob. Detach the request before revoking its URL.
      entry.image.removeAttribute('src');
      URL.revokeObjectURL(entry.url);
    }
  }
  image(id: string) {
    return this.entries.get(id)?.image;
  }
  retain(items: Message[], displayed: string, outgoing?: HTMLElement) {
    this.batch++;
    for (const [id, entry] of this.entries) {
      if (
        entry.image !== outgoing &&
        (!displayed || entry.url !== displayed) &&
        !items.some((item) => item.id === id)
      )
        this.remove(id);
    }
  }
  preload(items: Message[]) {
    // A single slow photo shouldn't stall the rest of the window. Limit
    // speculative transfers so the current video and remote still get turns.
    const batch = ++this.batch;
    const queue = items.filter((item) => item.level === 'photo');
    const fill = async () => {
      while (batch === this.batch && queue.length) await this.read(queue.shift()!);
    };
    void fill();
    void fill();
  }
}

// Start the slide timer after a photo decodes or a video reaches its last frame.
// Changing selection invalidates pending reads, decodes and video starts.
export class CameraShow {
  files: Message[];
  index: number;
  auto: boolean;
  url = '';
  imageTitle = '';
  paused = false;
  error = '';
  ready = false;
  visible = true;
  preparing = false;
  feedback = '';
  private flash = 0;
  private pendingToggle = false;
  private hide = 0;
  private timer = 0;
  private refresh = 0;
  private deadline = 0;
  // No countdown while a video is still playing or a slide is loading.
  private remaining?: number;
  private request?: AbortController;
  private initialMute: boolean;
  private photos: PhotoBuffer;
  private held?: HTMLCanvasElement | HTMLImageElement;
  private advancing?: number;
  private resume?: () => void;
  transition = '';
  constructor(
    entries: Message[],
    selected: Message | undefined,
    private link: Link,
    private player: Player,
    private video: HTMLVideoElement,
    private draw: () => void,
    private finish: () => void,
    private suppress: (active: boolean) => void,
    private folders?: string[],
    private originalItems?: Message[]
  ) {
    this.photos = new PhotoBuffer(link);
    this.auto = !selected;
    this.files = sequence(entries, selected ? 1 : choices[2]);
    this.index = selected ? this.files.indexOf(selected) : 0;
    this.initialMute = video.muted;
    video.muted = choices[4] === 2;
    player.cameraEnded = () => {
      if (
        !this.ready ||
        this.request?.signal.aborted ||
        this.current.level !== 'video' ||
        this.remaining !== undefined
      )
        return;
      if (!this.auto) return this.finish();
      this.remaining = lastFrameMs;
      this.schedule();
    };
    player.cameraFailed = () => {
      if (this.request?.signal.aborted) return;
      this.error = 'Playback stopped.';
      this.ready = true;
      this.remaining = 2000;
      this.schedule();
      this.reveal();
    };
  }
  get current() {
    return this.files[this.index];
  }
  get playing() {
    return !this.paused && (this.auto || this.current.level === 'video');
  }
  private indicate(key: string) {
    clearTimeout(this.flash);
    this.feedback = key;
    this.flash = window.setTimeout(() => {
      this.feedback = '';
      this.draw();
    }, 460);
    this.reveal();
  }
  reveal() {
    this.visible = true;
    clearTimeout(this.hide);
    this.hide = window.setTimeout(() => {
      if (!this.paused) {
        this.visible = false;
        this.draw();
      }
    }, 3000);
    this.draw();
  }
  get holdingFrame() {
    return this.advancing !== undefined || !!this.held || !!this.video.videoWidth;
  }
  private neighbors(index: number) {
    const n = this.files.length;
    const ahead = [1, 2, 3].filter((i) => i < n).map((i) => this.files[(index + i) % n]);
    if (n > 4) ahead.push(this.files[(index + n - 1) % n]);
    return ahead;
  }
  private preload() {
    const nearby = this.neighbors(this.index);
    this.photos.retain([this.current, ...nearby], this.url, this.held);
    this.photos.preload(nearby);
    this.prepareVideo();
  }
  private prepareVideo() {
    const next = this.neighbors(this.index)
      .slice(0, 3)
      .find((item) => item.level === 'video');
    this.player.prepare?.(next);
  }
  // A TV can have just one decoder. Cover it with the last rendered frame
  // during video-to-video replacement, without keeping two players alive.
  private holdVideo() {
    if (this.url || this.held || !this.video.videoWidth || this.video.readyState < 2) return;
    const held = document.createElement('canvas');
    const scale = Math.min(1, 1920 / this.video.videoWidth, 1080 / this.video.videoHeight);
    held.width = Math.round(this.video.videoWidth * scale);
    held.height = Math.round(this.video.videoHeight * scale);
    held.className = 'camera-held-frame';
    const context = held.getContext('2d');
    if (!context) return;
    try {
      context.drawImage(this.video, 0, 0, held.width, held.height);
      this.video.after(held);
      this.held = held;
    } catch {
      /* Some hardware decoders do not expose frame pixels. */
    }
  }
  private startTransition(photo: string) {
    const effect = settings[1][choices[1]];
    if (
      this.advancing === undefined ||
      effect === 'Cut' ||
      (photo && photo === this.url) ||
      !window.matchMedia?.('(prefers-reduced-motion: no-preference)').matches
    ) {
      this.finishTransition();
      return;
    }
    // Put the outgoing frame behind the new surface. Images are drawn by
    // the app above the video. The TV only has one video surface, so use
    // its captured last frame when replacing one clip with another.
    if (this.url) this.held = this.photos.image(this.current.id);
    else this.holdVideo();
    if (!this.held) return;
    this.held.className = effect === 'Slide' ? 'camera-held-frame camera-slide-out' : 'camera-held-frame';
    this.transition = 'camera-' + effect;
    if (photo) this.video.after(this.held);
    else {
      this.video.before(this.held);
      this.video.onanimationend = () => this.finishTransition();
      this.video.className = this.transition;
    }
  }
  finishTransition() {
    this.held?.remove();
    this.held = undefined;
    this.transition = '';
    this.video.onanimationend = null;
    this.video.className = '';
  }
  private cancel() {
    if (this.transition) this.finishTransition();
    clearTimeout(this.timer);
    clearTimeout(this.refresh);
    this.request?.abort();
    this.resume?.();
    this.resume = undefined;
    this.advancing = undefined;
    this.preparing = false;
    this.pendingToggle = false;
  }
  close() {
    clearTimeout(this.flash);
    clearTimeout(this.hide);
    this.player.cameraEnded = undefined;
    this.player.cameraFailed = undefined;
    this.cancel();
    this.player.prepare?.();
    if (this.player.active) this.player.stop(false);
    this.finishTransition();
    this.photos.retain([], '');
    this.url = '';
    this.video.muted = this.initialMute;
    this.suppress(false);
  }
  private schedule() {
    clearTimeout(this.timer);
    clearTimeout(this.refresh);
    this.suppress(this.auto && !this.paused);
    if (this.auto && !this.paused && this.remaining !== undefined) {
      // Prepared video streams have a short lease. Check it again near
      // the handoff after a long photo, a long clip or a pause.
      this.refresh = window.setTimeout(() => this.prepareVideo(), Math.max(0, this.remaining - 4000));
      this.deadline = Date.now() + this.remaining;
      this.timer = window.setTimeout(() => {
        if (this.index + 1 === this.files.length && choices[3] === 1) return this.finish();
        this.step(1, false);
      }, this.remaining);
    }
  }
  async show(target = this.index, automatic = false) {
    const first = !this.request;
    this.cancel();
    const request = (this.request = new AbortController());
    this.advancing = automatic ? target : undefined;
    this.ready = false;
    this.paused = false;
    this.remaining = undefined;
    this.error = '';
    if (!automatic) this.index = target;
    if (first) this.reveal();
    else this.draw();
    const files = this.files;
    // Until a candidate succeeds, automatic navigation leaves index, label
    // and pixels on the previous item. A newer request cancels this one.
    for (let tried = 0; tried < files.length; tried++) {
      const item = files[target];
      this.photos.retain([item, ...this.neighbors(target)], this.url);
      let photo = '';
      try {
        if (item.level === 'video') {
          this.holdVideo();
          this.video.className = '';
          await this.player.open(item, 0, {}, false, automatic);
        } else {
          if (this.player.loading) this.player.stop(false);
          else if (this.player.active && this.video.paused === false) this.video.pause();
          photo = await this.photos.read(item);
          if (!photo) throw Error('Photo unavailable');
        }
        if (request.signal.aborted) return;
        if (automatic && this.paused)
          await new Promise<void>((resolve) => {
            this.resume = resolve;
          });
        if (request.signal.aborted) return;
        if (!photo && automatic && this.player.paused) await this.player.toggle();
        if (request.signal.aborted) return;
        this.startTransition(photo);
        if (photo) {
          if (this.player.active) this.player.stop(false);
          this.remaining = parseInt(settings[0][choices[0]], 10) * 1000;
        }
        this.index = target;
        this.url = photo;
        this.imageTitle = photo ? item.title : '';
        break;
      } catch {
        if (request.signal.aborted) return;
        if (this.advancing !== undefined) {
          if (tried + 1 === files.length || (target + 1 === files.length && choices[3] === 1))
            return this.finish();
          this.advancing = target = (target + 1) % files.length;
          continue;
        }
        if (this.player.active) this.player.stop(false);
        this.url = '';
        this.error = 'Could not open this file.';
        this.remaining = 2000;
        break;
      }
    }
    this.advancing = undefined;
    if (this.error) this.finishTransition();
    this.ready = true;
    this.schedule();
    this.draw();
    this.preload();
    if (this.pendingToggle) {
      this.pendingToggle = false;
      try {
        await this.toggle();
      } catch {
        if (request.signal.aborted) return;
        this.error = 'Could not start playback.';
        this.reveal();
      }
    }
  }
  async seek(offset: number) {
    if (!this.ready || !this.player.stream || this.error) return;
    this.reveal();
    const target = this.player.position + offset;
    if (this.remaining === undefined) return this.player.seek(target);
    // Seeking away from the final frame cancels the countdown. The media
    // element pauses itself at the end, independently of the slideshow.
    this.remaining = undefined;
    this.schedule();
    const request = this.request;
    try {
      await this.player.seekTo(target);
      if (!request?.signal.aborted && this.player.paused !== this.paused) await this.player.toggle();
    } catch (e) {
      if (request?.signal.aborted) return;
      this.player.cameraFailed?.();
      throw e;
    }
  }
  step(direction: number, manual = true) {
    if (manual) this.indicate(direction < 0 ? 'Left' : 'Right');
    const next = (this.index + direction + this.files.length) % this.files.length;
    if (manual && next === this.advancing) {
      // Promote an automatic handoff in place. Restarting watch here would
      // throw away the buffered clip just as the viewer asks to see it.
      this.advancing = undefined;
      this.index = next;
      this.paused = false;
      this.resume?.();
      this.resume = undefined;
      this.draw();
      return;
    }
    void this.show(next, !manual && this.ready);
  }
  async toggle() {
    if (this.preparing) return;
    this.indicate('Down');
    if (this.advancing !== undefined) {
      this.paused = !this.paused;
      this.suppress(!this.paused);
      if (!this.paused) {
        this.resume?.();
        this.resume = undefined;
      }
      this.reveal();
      return;
    }
    if (!this.ready) {
      this.pendingToggle = !this.pendingToggle;
      return;
    }
    const request = this.request;
    if (this.current.level === 'video' && this.remaining === undefined) {
      await this.player.toggle();
      if (request?.signal.aborted) return;
      this.paused = this.player.paused;
    } else if (!this.auto) {
      const selected = this.current;
      // Starting on a photo keeps that photo first, then wraps around the
      // ordered folder tree so a non-repeating slideshow still plays it all.
      let entries = this.originalItems || this.files;
      if (this.folders) {
        this.preparing = true;
        this.reveal();
        try {
          const slides = await cameraFiles(this.link, { folders: this.folders }, () => !request?.signal.aborted);
          if (!slides) return;
          entries = slides;
        } finally {
          if (!request?.signal.aborted) {
            this.preparing = false;
            this.draw();
          }
        }
      }
      const files = sequence(entries, choices[2]);
      const start = files.findIndex((e) => e.id === selected.id);
      this.files = start < 0 ? [selected, ...files] : [...files.slice(start), ...files.slice(0, start)];
      this.index = 0;
      this.auto = true;
      this.preload();
    } else {
      if (!this.paused) this.remaining = Math.max(0, this.deadline - Date.now());
      this.paused = !this.paused;
    }
    if (request?.signal.aborted) return;
    this.schedule();
    this.reveal();
  }
}
