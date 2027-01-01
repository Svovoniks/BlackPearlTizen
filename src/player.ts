import Hls, { LoadStats, type LoaderContext, type LoaderConfiguration, type LoaderCallbacks } from 'hls.js';
import { Direct } from './direct';
import { Preparation, capabilities, startTime } from './prepare';
import type { Link, Message } from './link';

export function playlist(stream: Message) {
  const { segmentMs, segments, durationMs } = stream;
  const lines = [
    '#EXTM3U',
    '#EXT-X-VERSION:3',
    '#EXT-X-PLAYLIST-TYPE:VOD',
    '#EXT-X-TARGETDURATION:' + Math.ceil(segmentMs / 1000),
    '#EXT-X-MEDIA-SEQUENCE:0'
  ];
  for (let i = 0; i < segments; i++) {
    const length = Math.min(segmentMs, durationMs - i * segmentMs);
    lines.push('#EXTINF:' + (length / 1000).toFixed(3) + ',', i + '.ts');
  }
  return lines.concat('#EXT-X-ENDLIST', '').join('\n');
}

// Synthetic URLs give hls.js a base for resolving pieces. No HTTP requests leave the TV.
function loader(link: Link, stream: Message, prepared?: Preparation) {
  return class {
    context: LoaderContext | null = null;
    stats = new LoadStats();
    cancel = new AbortController();
    destroy() {
      this.abort();
    }
    abort() {
      this.stats.aborted = true;
      this.cancel.abort();
    }
    async load(ctx: LoaderContext, _config: LoaderConfiguration, cb: LoaderCallbacks<LoaderContext>) {
      this.context = ctx;
      const stats = this.stats;
      stats.loading.start = performance.now();
      await Promise.resolve();
      try {
        const match = ctx.url.match(/\/(\d+)\.ts$/);
        const data = match
          ? await (prepared?.piece(+match[1]) ??
              link.media.get('stream/' + stream.streamId + '/' + match[1], this.cancel.signal))
          : playlist(stream);
        if (this.stats.aborted) return;
        stats.loading.first = stats.loading.end = performance.now();
        stats.loaded = stats.total = typeof data === 'string' ? data.length : data.byteLength;
        stats.chunkCount = 1;
        cb.onSuccess({ url: ctx.url, data, code: 200 }, stats, ctx, null);
      } catch (e) {
        if (!stats.aborted) cb.onError({ code: 0, text: (e as Error).message }, ctx, null, stats);
      }
    }
  };
}

export function time(ms: number) {
  const n = Math.floor(Math.max(0, ms) / 1000),
    h = Math.floor(n / 3600);
  return (
    (h ? h + ':' : '') + String(Math.floor(n / 60) % 60).padStart(2, '0') + ':' + String(n % 60).padStart(2, '0')
  );
}
function asSeconds(t: string) {
  return t.split(':').reduce((v, d) => v * 60 + Number(d.replace(',', '.')), 0);
}
export function cues(text: string) {
  const tracks: { start: number; end: number; text: string; alignment: number }[] = [];
  function add(start: string, end: string, body: string, ass: boolean) {
    // SubRip can carry the same override blocks as ASS. Only ASS treats ordinary braces as comments.
    let alignment = 2;
    const strip = (tag: string) => {
      const position = tag.match(/\\an([1-9])(?!\d)/i);
      if (position) alignment = Number(position[1]);
      return '';
    };
    let text = body.replace(ass ? /\{[^{}\r\n]*\}/g : /\{\s*\\[^{}\r\n]*\}/g, strip);
    if (ass) text = text.replace(/\\[Nn]/g, '\n').replace(/\\h/g, '\u00a0');
    else text = text.replace(/<[^>]*>/g, '');
    // Some exports omit the braces. Only accept these at the start of a line.
    text = text.replace(/^[ \t]*\\an[1-9](?!\d)[ \t]*/gim, strip).trim();
    const from = asSeconds(start),
      until = asSeconds(end);
    if (text && from < until) tracks.push({ start: from, end: until, text, alignment });
  }
  for (const match of text
    .replace(/\r/g, '')
    .matchAll(/(\d+:\d+:\d+[.,]\d+)\s+-->\s+(\d+:\d+:\d+[.,]\d+)[^\n]*\n([\s\S]*?)(?=\n\n|$)/g))
    add(match[1], match[2], match[3], false);
  for (const match of text.matchAll(/^Dialogue:\s*[^,]*,([^,]+),([^,]+),(?:[^,]*,){6}(.*)$/gm))
    add(match[1], match[2], match[3], true);
  return tracks.sort((a, b) => a.start - b.start);
}
export function trackName(track: Message) {
  return (
    [track.language?.toUpperCase(), track.title, track.layout].filter(Boolean).join(' · ') ||
    'Track ' + (track.index + 1)
  );
}

export const nextDelaySeconds = 15;
const prepareNextMs = 7000;
export const playbackReplaced = 'Playback replaced';
export class Player {
  stream: Message | null = null;
  loading = false;
  countdown = 0;
  loop = 0;
  autoplay = true;
  private generation = 0;
  private hls?: Hls;
  private direct?: Direct;
  private warm?: Preparation;
  private claimed?: Preparation;
  private subtitles?: AbortController;
  private lastSave = 0;
  private nextTimer = 0;
  private failure?: (err: Error) => void;
  private showing: ReturnType<typeof cues> = [];
  cameraEnded?: () => void;
  cameraFailed?: () => void;
  private hasFrame = false;
  private audioHint: Message = {};
  private subtitleHint: Message = {};
  private quality = '1080p';
  constructor(
    private video: HTMLVideoElement,
    private link: Link,
    private changed: () => void,
    private notify: (message: string) => void
  ) {
    video.onpause = () => {
      if (this.hasFrame && !video.ended) this.progress();
      this.changed();
    };
    video.onplaying = () => this.changed();
    video.ontimeupdate = () => {
      if (!this.hasFrame) return;
      if (!video.paused && !video.seeking) this.prepareNext();
      if (Date.now() - this.lastSave >= 10000 && !video.paused) this.progress();
      this.changed();
    };
    video.onended = () => {
      if (!this.hasFrame) return;
      if (this.cameraEnded) return this.cameraEnded();
      this.progress(true, true);
      if (this.loop === 2) {
        this.seek(0);
        if (!this.loading) void this.video.play();
        return;
      }
      if (!this.next || (!this.autoplay && !this.loop)) {
        this.stop(false);
        return;
      }
      this.countdown = nextDelaySeconds;
      this.prepareNext(true);
      this.changed();
      this.nextTimer = window.setInterval(() => {
        if (--this.countdown <= 0) {
          this.cancelNext();
          void this.step(false).catch((e) => this.notify(e.message));
        }
        this.changed();
      }, 1000);
    };
  }
  prepare(item?: Message, delay?: number) {
    const camera = item?.level === 'video';
    if (!this.link.streamV1 || (this.warm?.id === item?.id && !(camera && this.warm?.expiresWithin(5000)))) return;
    this.warm?.close();
    this.warm =
      item && (camera || (item.playable && !this.active))
        ? new Preparation(this.link, this.video, item.id, { dataOnly: camera, delay })
        : undefined;
  }
  private prepareNext(ended = false) {
    if (!this.link.streamV1 || this.cameraEnded || !this.stream) return;
    const next = this.next;
    // Leave room in the 25s lease for the full Up next countdown. A pause
    // near the credits can use up that margin, so check once more at end.
    if (
      !next ||
      this.loop === 2 ||
      (!this.autoplay && !this.loop) ||
      (!ended && this.stream.durationMs - this.position > prepareNextMs)
    ) {
      this.prepare();
      return;
    }
    if (
      this.warm &&
      this.warm.id === next.id &&
      !(ended && this.warm.expiresWithin((nextDelaySeconds + 1) * 1000))
    )
      return;
    // Keep the media channel available to the current video until it has
    // at least two seconds in hand, or the last frames have arrived.
    if (!ended) {
      const { buffered, currentTime } = this.video;
      const until = Math.min(currentTime + 2, this.stream.durationMs / 1000 - 0.1);
      let ready = false;
      for (let i = 0; i < buffered.length; i++)
        if (buffered.start(i) <= currentTime && buffered.end(i) >= until) ready = true;
      if (!ready) return;
    }
    this.warm?.close();
    this.warm = new Preparation(this.link, this.video, next.id, {
      dataOnly: true,
      from: 0,
      delay: 0,
      fields: { quality: this.quality, ...this.audioHint, ...this.subtitleHint }
    });
  }
  get active() {
    return !!this.stream || this.loading;
  }
  get paused() {
    return this.video.paused;
  }
  get requestedQuality() {
    return this.link.streamV1 ? this.quality : undefined;
  }
  get position() {
    return Math.round(this.video.currentTime * 1000) || 0;
  }
  get next() {
    return this.stream?.next || (this.loop === 1 && this.stream?.first);
  }
  get captions() {
    const t = this.video.currentTime;
    const active = new Map<string, { side: string; text: string }[]>();
    for (const cue of this.showing) {
      if (cue.start > t) break;
      if (cue.end <= t) continue;
      // ASS positions follow the numeric keypad. Stack lines in each row so
      // a long left-aligned sign cannot cover centered dialogue.
      const index = cue.alignment - 1;
      const row = ['bottom', 'middle', 'top'][Math.floor(index / 3)];
      const side = ['left', 'center', 'right'][index % 3];
      const lines = active.get(row) ?? [];
      lines.push({ side, text: cue.text });
      active.set(row, lines);
    }
    return active;
  }
  status() {
    const s = this.stream;
    const tracks = (list: Message[] = []) =>
      list.slice(0, 32).map((t) => ({ id: t.index, name: trackName(t).slice(0, 64) }));
    return {
      title: s?.title || '',
      id: s?.id,
      position: s ? this.position : 0,
      duration: s?.durationMs || 0,
      playing: !this.paused,
      loading: this.loading,
      loop: this.loop,
      next: !!this.next,
      previous: !!s?.previous,
      audio: tracks(s?.audioTracks),
      subtitle: tracks(s?.subtitleTracks),
      audioId: s?.audioTrack,
      subtitleId: s?.subtitleTrack ?? -1
    };
  }
  progress(ended = false, final = false) {
    if (this.cameraEnded || !this.stream || !this.hasFrame) return;
    this.lastSave = Date.now();
    this.link.send({
      type: 'progress',
      id: this.stream.id,
      streamId: this.stream.streamId,
      positionMs: this.position,
      durationMs: this.stream.durationMs,
      ended,
      final
    });
  }
  cancelNext() {
    clearInterval(this.nextTimer);
    this.countdown = 0;
  }
  private detach() {
    this.hasFrame = false;
    this.cancelNext();
    this.subtitles?.abort();
    this.showing = [];
    this.failure?.(Error(playbackReplaced));
    this.failure = undefined;
    this.video.onerror = null;
    this.claimed?.close();
    this.claimed = undefined;
    this.direct?.close();
    this.direct = undefined;
    this.hls?.destroy();
    this.hls = undefined;
    this.video.pause();
    this.video.removeAttribute('src');
    this.video.load();
    this.stream = null;
  }
  stop(save = true) {
    this.prepare();
    if (save) this.progress(false, true);
    this.generation++;
    this.detach();
    this.loading = false;
    this.link.send({ type: 'stream-stop' });
    this.changed();
  }
  async open(
    item: Message,
    from?: number,
    options: Message = {},
    continuing = false,
    paused = false,
    fallback = false
  ): Promise<void> {
    if (!Hls.isSupported()) throw Error('This TV does not support the required H.264 media player.');
    if (!continuing) {
      this.audioHint = {};
      this.subtitleHint = {};
      this.quality = this.link.streamV1 ? 'auto' : '1080p';
    }
    const g = ++this.generation;
    if (this.warm?.id !== item.id || fallback) this.prepare();
    const prepared = this.warm;
    this.warm = undefined;
    const token = prepared?.take();
    this.progress(false, this.stream?.id !== item.id);
    // Only a full direct preparation already owns the paused element.
    if (!prepared?.direct || prepared.dataOnly) this.detach();
    this.claimed = prepared;
    this.loading = true;
    this.changed();
    try {
      const s = await this.link.ask('watch', {
        id: item.id,
        ...(!fallback && capabilities(this.link)),
        prepared: token,
        quality: this.quality,
        convertAnyway: true,
        network: 'home',
        queue: item.queue?.id,
        queueIndex: item.queue?.index,
        ...this.audioHint,
        ...this.subtitleHint,
        ...options
      });
      if (g !== this.generation) throw Error(playbackReplaced);
      if (s.kind !== 'hls' && (fallback || s.kind !== 'direct'))
        throw Error(s.note || 'The PC needs FFmpeg to play this video on TV.');
      this.stream = s;
      if (options.subtitleKey) {
        const selected = s.subtitleTracks?.[s.subtitleTrack];
        if (selected) this.subtitleHint = { subtitleLanguage: selected.language, subtitleTitle: selected.title };
        else this.notify('Saved on the PC, but this subtitle cannot be played on TV.');
      }
      if (options.quality) this.quality = options.quality;
      const start = startTime(s, from);
      if (s.streamId !== token || (prepared?.direct && prepared.direct.start !== start)) {
        prepared?.close();
        this.claimed = undefined;
      }
      this.changed();
      if (s.subtitleTrack != null) void this.textTrack(s.subtitleTrack);
      const retry = () => {
        const position = this.hasFrame ? this.position : start * 1000;
        return this.open(
          s,
          position,
          { audio: s.audioTrack, subtitle: s.subtitleTrack ?? -1 },
          true,
          this.hasFrame ? this.paused : paused,
          true
        );
      };
      await new Promise<void>((resolve, reject) => {
        const cleanup = () => {
          clearTimeout(timer);
          this.video.removeEventListener(paused ? 'canplay' : 'playing', first);
          this.failure = undefined;
        };
        const first = () => {
          cleanup();
          resolve();
        };
        this.failure = (e) => {
          cleanup();
          reject(e);
        };
        const timer = setTimeout(
          () => this.failure?.(Error('Video startup took too long. Check PC conversion.')),
          s.kind === 'direct' ? 8000 : 50000
        );
        this.video.addEventListener(paused ? 'canplay' : 'playing', first);
        if (s.kind === 'direct') {
          const direct = (this.direct = this.claimed?.direct ?? new Direct(this.link.media, this.video, s, start));
          const failed = () => {
            if (g !== this.generation) return;
            if (this.failure) this.failure(Error('Direct playback failed'));
            else if (this.hasFrame)
              void retry().catch((e) => {
                if (e.message !== playbackReplaced && this.cameraFailed) this.cameraFailed();
                else this.notify(e.message);
              });
          };
          this.video.onerror = failed;
          void direct.play(paused, failed).catch(failed);
          return;
        }
        const hls = (this.hls = new Hls({
          enableInterstitialPlayback: false,
          loader: loader(this.link, s, this.claimed),
          enableWorker: false,
          startFragPrefetch: true,
          startPosition: start,
          backBufferLength: 12,
          maxBufferLength: 14,
          maxMaxBufferLength: 24,
          maxBufferSize: 10 * 1024 * 1024
        }));
        hls.on(Hls.Events.ERROR, (_, data) => {
          if (!data.fatal || g !== this.generation) return;
          const msg = 'Playback stopped · ' + data.details;
          if (this.failure) this.failure(Error(msg));
          else {
            this.progress();
            this.stop(false);
            if (this.cameraFailed) this.cameraFailed();
            else this.notify(msg);
          }
        });
        hls.on(Hls.Events.MANIFEST_PARSED, () => {
          if (!paused)
            this.video.play().catch((e) => {
              if (g === this.generation) this.failure?.(e);
            });
        });
        hls.attachMedia(this.video);
        hls.loadSource('https://media.invalid/' + s.streamId + '/index.m3u8');
      }).catch((e) => {
        if (g === this.generation && s.kind === 'direct') return retry();
        throw e;
      });
      if (g === this.generation) {
        this.loading = false;
        this.hasFrame = true;
        this.lastSave = Date.now();
        this.changed();
      }
    } catch (e) {
      if (g === this.generation) this.stop(false);
      throw e;
    }
  }
  async step(back: boolean) {
    const s = this.stream,
      item = back ? s?.previous : this.next;
    if (back && (this.position > 3000 || !item)) {
      await this.seekTo(0);
      return;
    }
    if (!item || !s) return;
    await this.open(
      { ...item, queue: s.queue && { id: s.queue.id, index: item.queueIndex ?? s.queue.index + (back ? -1 : 1) } },
      0,
      {},
      true
    );
  }
  async toggle() {
    if (!this.stream || this.loading) return;
    this.cancelNext();
    if (this.paused) await this.video.play();
    else this.video.pause();
  }
  cycleLoop() {
    this.loop = (this.loop + 1) % 3;
    this.changed();
  }
  seek(ms: number) {
    void this.seekTo(ms).catch((e) => this.notify(e.message));
  }
  async seekTo(ms: number) {
    if (!this.stream || !Number.isFinite(ms) || this.loading) return;
    this.cancelNext();
    const target = Math.max(0, Math.min(this.stream.durationMs - 100, ms)) / 1000;
    if (this.direct?.droppedTrack) {
      // A track that ended early may have been removed from MediaSource.
      // Reopening restores both tracks in this exceptional case.
      const s = this.stream;
      await this.open(
        s,
        target * 1000,
        { audio: s.audioTrack, subtitle: s.subtitleTrack ?? -1 },
        true,
        this.paused && !this.video.ended
      );
      return;
    }
    if (!this.cameraEnded && this.stream.durationMs - target * 1000 > prepareNextMs) this.prepare();
    this.direct?.seek(target);
    this.video.currentTime = target;
    this.changed();
  }
  async change(kind: string, id: number | string) {
    const s = this.stream;
    if (!s || this.loading) return;
    const track = s[kind + 'Tracks']?.find((t: Message) => t.index === id);
    if (kind === 'audio') this.audioHint = { audioLanguage: track?.language, audioTitle: track?.title };
    if (kind === 'subtitle') {
      this.subtitleHint =
        id === -1 ? { subtitle: -1 } : { subtitleLanguage: track?.language, subtitleTitle: track?.title };
      if (!track?.burn && !s.subtitleTracks?.[s.subtitleTrack]?.burn) {
        s.subtitleTrack = id;
        await this.textTrack(+id);
        return;
      }
    }
    const fields = { audio: s.audioTrack, subtitle: s.subtitleTrack ?? -1, [kind]: id };
    await this.open(s, this.position, fields, true, this.paused);
  }
  private async textTrack(index: number) {
    this.subtitles?.abort();
    this.showing = [];
    // Paused playback has no timeupdate to clear the previous track for us.
    this.changed();
    const s = this.stream;
    if (!s || index < 0 || s.subtitleTracks?.[index]?.burn) return;
    const ctrl = (this.subtitles = new AbortController());
    try {
      const bytes = await this.link.media.get('subtitle/' + s.streamId + '/' + index, ctrl.signal);
      if (!ctrl.signal.aborted) {
        this.showing = cues(new TextDecoder().decode(bytes));
        this.changed();
      }
    } catch {
      if (!ctrl.signal.aborted) this.notify('Could not load subtitles.');
    }
  }
}
