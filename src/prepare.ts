import { Direct } from './direct';
import type { Link, Message } from './link';

export function capabilities(link: Link) {
  if (!link.streamV1 || typeof MediaSource === 'undefined') return {};
  return {
    directAvc: MediaSource.isTypeSupported('video/mp4; codecs="avc1.42E01E"'),
    directHevc: MediaSource.isTypeSupported('video/mp4; codecs="hvc1.1.6.L120.B0"')
  };
}

export function startTime(s: Message, from?: number) {
  return Math.max(0, Math.min(from ?? s.positionMs, s.durationMs - 500)) / 1000;
}

// One selection, one short lease. Never start playback or create a viewing
// until a separate watch has confirmed the item, tracks and file revision.
export class Preparation {
  private delay: number;
  private expiry = 0;
  private cancel = new AbortController();
  private pending = false;
  private segment?: { index: number; bytes: Promise<ArrayBuffer> };
  direct?: Direct;
  token?: string;
  constructor(
    private link: Link,
    private video: HTMLVideoElement,
    readonly id: string
  ) {
    this.delay = window.setTimeout(() => void this.begin(), 120);
  }
  private async begin() {
    this.pending = true;
    this.expiry = window.setTimeout(() => this.close(), 25000);
    const { signal } = this.cancel;
    try {
      const s = await this.link.ask('prepare-stream', {
        id: this.id,
        quality: 'auto',
        network: 'home',
        ...capabilities(this.link)
      });
      if (signal.aborted) return;
      this.token = s.streamId;
      if (s.kind === 'direct') {
        this.direct = new Direct(this.link.media, this.video, s, startTime(s));
        await this.direct.warm();
      } else if (s.kind === 'hls') {
        const index = Math.floor((startTime(s) * 1000) / s.segmentMs);
        const bytes = this.link.media.get('stream/' + s.streamId + '/' + index, signal);
        this.segment = { index, bytes };
        await bytes;
      }
    } catch {
      // An interrupted or unsuccessful warmup must never prevent normal Play.
      if (this.pending) this.close();
    }
  }
  take() {
    clearTimeout(this.delay);
    clearTimeout(this.expiry);
    this.pending = false;
    if (!this.token) this.close();
    return this.token;
  }
  piece(index: number) {
    if (this.segment?.index !== index) return;
    const { bytes } = this.segment;
    this.segment = undefined;
    return bytes;
  }
  close() {
    clearTimeout(this.delay);
    clearTimeout(this.expiry);
    this.cancel.abort();
    this.direct?.close();
    this.direct = undefined;
    this.token = undefined;
    this.segment = undefined;
    if (this.pending) this.link.send({ type: 'discard-stream' });
    this.pending = false;
  }
}
