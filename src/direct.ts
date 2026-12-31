import {
  ADTS,
  MATROSKA,
  MP4,
  BufferSource,
  CustomSource,
  EncodedAudioPacketSource,
  EncodedPacketSink,
  EncodedVideoPacketSource,
  Input,
  Mp4OutputFormat,
  NullTarget,
  Output,
  type EncodedPacket,
  type InputAudioTrack,
  type InputVideoTrack
} from 'mediabunny';
import type { Message } from './link';
import type { Media } from './media';

const blockSize = 262144;
const limit = 16 * 1024 * 1024;

// The PC exposes equal-sized resources so offsets remain safe for files over 4 GiB.
// Audio, video and the container index share both pending and completed reads.
function original(stream: Message, get: (name: string) => Promise<ArrayBuffer>) {
  const blocks = new Map<number, Promise<ArrayBuffer>>();
  function blockAt(index: number) {
    let pending = blocks.get(index);
    if (!pending) {
      if (blocks.size >= 32) blocks.delete(blocks.keys().next().value!);
      pending = get('b' + index);
      blocks.set(index, pending);
    }
    return pending;
  }
  let last = -2;
  return new Input({
    formats: [MP4, MATROSKA],
    source: new CustomSource({
      getSize: () => stream.length,
      maxCacheSize: 1024 * 1024,
      async read(start, end) {
        if (end - start > limit) throw Error('Oversized container read');
        const bytes = new Uint8Array(end - start);
        for (let at = start; at < end;) {
          const index = Math.floor(at / blockSize);
          const pending = blockAt(index);
          // Let the PC queue the next two blocks during sequential reads.
          // Index lookups and random seeks only request the block they need.
          if (index === last + 1) {
            for (let next = index + 1; next <= index + 2 && next * blockSize < stream.length; next++)
              void blockAt(next).catch(() => blocks.delete(next));
          }
          last = index;
          const block = await pending;
          const offset = at % blockSize;
          const count = Math.min(block.byteLength - offset, end - at);
          if (count <= 0) throw Error('Incomplete video');
          bytes.set(new Uint8Array(block, offset, count), at - start);
          at += count;
        }
        return bytes;
      }
    })
  });
}

// The PC cuts audio at whole AAC frames on a shared clock, including a
// single encoder priming frame at the start of the movie.
async function* converted(stream: Message, start: number, get: (name: string) => Promise<ArrayBuffer>) {
  for (let i = Math.floor((start * 1000) / stream.segmentMs); i < stream.segments; ++i) {
    const input = new Input({ formats: [ADTS], source: new BufferSource(await get(String(i))) });
    try {
      const track = (await input.getAudioTracks())[0];
      let frame = Math.ceil((i * stream.segmentMs * 48) / 1024) - Number(i === 0);
      for await (const packet of new EncodedPacketSink(track).packets()) {
        const timestamp = (frame++ * 1024) / 48000;
        if (timestamp >= 0 && timestamp + 1024 / 48000 > start)
          yield { track, packet: packet.clone({ timestamp, duration: 1024 / 48000 }) };
      }
    } finally {
      input.dispose();
    }
  }
}

type Track = InputVideoTrack | InputAudioTrack;
type Packets = AsyncGenerator<{ track: Track; packet: EncodedPacket }>;
async function* originalPackets(track: Track, start: number) {
  const sink = new EncodedPacketSink(track);
  const first = (start > 0 ? await sink.getKeyPacket(start) : null) ?? (await sink.getFirstKeyPacket());
  if (!first) throw Error('No keyframe');
  for await (const packet of sink.packets(first)) yield { track, packet };
}

// Repackage compressed samples without WebCodecs or software decoding.
// Separate buffers let an audio conversion run concurrently with video.
async function* fragments(packets: Packets, signal: AbortSignal) {
  const chunks: Uint8Array[] = [];
  let complete = false;
  const collect = (data: Uint8Array) => {
    chunks.push(data);
  };
  const output = new Output({
    target: new NullTarget(),
    format: new Mp4OutputFormat({
      fastStart: 'fragmented',
      minimumFragmentDuration: 1,
      onFtyp: collect,
      onMoov: collect,
      onMoof: collect,
      onMdat: (data) => {
        collect(data);
        complete = true;
      }
    })
  });
  let keyframe = -1;
  let mime = '',
    size = 0;
  let add: (p: EncodedPacket) => Promise<void>;
  function flush() {
    const data = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
    let at = 0;
    for (const c of chunks.splice(0)) {
      data.set(c, at);
      at += c.length;
    }
    size = 0;
    complete = false;
    return { mime, data: data.buffer, keyframe };
  }
  for await (const { track, packet } of packets) {
    if (signal.aborted) return;
    if (!mime) {
      if (track.isVideoTrack()) {
        const source = new EncodedVideoPacketSource((await track.getCodec())!);
        output.addVideoTrack(source, { rotation: await track.getRotation() });
        const decoderConfig = (await track.getDecoderConfig())!;
        mime = 'video/mp4; codecs="' + decoderConfig.codec + '"';
        add = (p) => source.add(p, { decoderConfig });
      } else {
        const source = new EncodedAudioPacketSource((await track.getCodec())!);
        output.addAudioTrack(source);
        const decoderConfig = (await track.getDecoderConfig())!;
        mime = 'audio/mp4; codecs="' + decoderConfig.codec + '"';
        add = (p) => source.add(p, { decoderConfig });
      }
      if (!MediaSource.isTypeSupported(mime)) throw Error('Unsupported ' + mime);
      await output.start();
    }
    if ((size += packet.byteLength) > limit) throw Error('Keyframes too far apart');
    await add!(packet);
    if (complete) yield flush();
    if (track.isVideoTrack() && packet.type === 'key') keyframe = packet.timestamp;
  }
  if (!mime) throw Error('Empty track');
  await output.finalize();
  if (chunks.length) yield flush();
}

function update(buffer: SourceBuffer, signal: AbortSignal, action?: () => void) {
  return new Promise<void>((resolve, reject) => {
    const done = () => {
      buffer.removeEventListener('updateend', done);
      buffer.removeEventListener('error', fail);
      signal.removeEventListener('abort', fail);
      resolve();
    };
    const fail = () => {
      reject(Error('Buffer stopped'));
      done();
    };
    signal.addEventListener('abort', fail);
    buffer.addEventListener('error', fail);
    buffer.addEventListener('updateend', done);
    try {
      action?.();
    } catch {
      fail();
    }
  });
}

export class Direct {
  droppedTrack = false;
  private cancel = new AbortController();
  // Input, its index and the block cache live for the whole stream. A
  // different lifetime controls the packet readers for each seek.
  private pass = new AbortController();
  private input: Input;
  private get: (name: string, signal?: AbortSignal) => Promise<ArrayBuffer>;
  private failed?: () => void;
  private refilling = false;
  private seekTimer = 0;
  private tracks: Promise<ReturnType<typeof fragments>[]>;
  private primed?: ReturnType<Direct['prime']>;
  private initial?: ReturnType<Direct['firstFragments']>;
  private resume!: () => void;
  private readonly activated = new Promise<void>((done) => {
    this.resume = done;
  });
  private url?: string;
  constructor(
    media: Media,
    private video: HTMLVideoElement,
    private stream: Message,
    readonly start: number
  ) {
    const { signal } = this.cancel;
    let reads = 0;
    this.get = async (name, request = signal) => {
      // A long first GOP may exceed the budget. Suspend it until Play.
      if (++reads > 40) await this.activated;
      if (request.aborted) throw Error('Preparation stopped');
      return media.get('stream/' + stream.streamId + '/' + name, request);
    };
    this.input = original(stream, this.get);
    this.tracks = this.tracksAt(start, this.pass.signal);
  }
  private async tracksAt(start: number, signal: AbortSignal) {
    const { stream, input } = this;
    const [video] = await input.getVideoTracks();
    const tracks = [fragments(originalPackets(video, start), signal)];
    if (stream.audioTrack != null) {
      const audio = stream.audioOnly
        ? converted(stream, start, (name) => this.get(name, signal))
        : originalPackets((await input.getAudioTracks())[stream.audioTrack], start);
      tracks.push(fragments(audio, signal));
    }
    return tracks;
  }
  private async firstFragments() {
    const tracks = await this.tracks;
    return Promise.all(tracks.map((track) => track.next()));
  }
  // Another episode or slide may still be using the TV's only video surface. Read and
  // remux the first pieces without attaching a new MediaSource to it.
  prefetch() {
    return (this.initial ??= this.firstFragments());
  }
  warm() {
    return (this.primed ??= this.prime());
  }
  close() {
    if (this.cancel.signal.aborted) return;
    clearTimeout(this.seekTimer);
    this.cancel.abort();
    this.pass.abort();
    this.resume();
    if (this.video.src === this.url) {
      this.video.removeAttribute('src');
      this.video.load();
    }
    this.input.dispose();
    if (this.url) URL.revokeObjectURL(this.url);
  }
  // The hidden, paused element can decode the first frame before Play.
  // Leave the remaining fragments on demand until the host confirms watch.
  private async prime() {
    const { video } = this;
    const { signal } = this.cancel;
    const source = new MediaSource();
    const open = new Promise<void>((resolve, reject) => {
      source.addEventListener('sourceopen', () => resolve(), { once: true });
      signal.addEventListener('abort', () => reject(Error('Stopped')), { once: true });
    });
    video.src = this.url = URL.createObjectURL(source);
    const [initial] = await Promise.all([this.prefetch(), open]);
    if (signal.aborted) throw Error('Stopped');
    this.initial = undefined;
    source.duration = this.stream.durationMs / 1000;
    const buffers = initial.map((part) => {
      if (part.done) throw Error('Missing media');
      return source.addSourceBuffer(part.value.mime);
    });
    await Promise.all(
      buffers.map((buffer, i) => update(buffer, signal, () => buffer.appendBuffer(initial[i].value!.data)))
    );
    if (signal.aborted) throw Error('Stopped');
    if (this.start) video.currentTime = this.start;
    return { buffers, source };
  }
  async play(paused: boolean, failed: () => void) {
    this.resume();
    this.failed = failed;
    const { signal } = this.pass;
    const [tracks, { buffers, source }] = await Promise.all([this.tracks, this.warm()]);
    if (signal.aborted) return;
    if (this.video.error) throw Error('Cannot decode this format');
    const playing = paused ? undefined : this.video.play();
    await Promise.all([playing, this.pump(tracks, buffers, source, signal)]);
  }
  seek(target: number) {
    clearTimeout(this.seekTimer);
    const { buffered } = this.video;
    if (!this.refilling) {
      for (let i = 0; i < buffered.length; i++) {
        if (buffered.start(i) <= target && target < buffered.end(i)) return;
      }
    }
    // Keep the decoder and stream open. Only restart the packet iterators
    // at the new keyframe. A later seek supersedes any outstanding refill.
    this.pass.abort();
    this.pass = new AbortController();
    const { signal } = this.pass;
    this.refilling = true;
    // A decoder can stall without a buffer error. Retain the same recovery
    // deadline as the old reopen path, including when seeking on pause.
    this.seekTimer = window.setTimeout(() => {
      if (this.video.seeking) this.failed?.();
    }, 8000);
    void this.refill(target, signal).catch(() => {
      if (!signal.aborted) this.failed?.();
    });
  }
  private async refill(target: number, signal: AbortSignal) {
    this.tracks = this.tracksAt(target, signal);
    const [tracks, { buffers, source }] = await Promise.all([this.tracks, this.warm()]);
    if (signal.aborted) return;
    await Promise.all(
      buffers.map(async (buffer) => {
        // A pending MSE operation can outlive the JS promise we cancelled.
        if (buffer.updating) await update(buffer, signal);
        if (signal.aborted) return;
        if (buffer.buffered.length) await update(buffer, signal, () => buffer.remove(0, Infinity));
      })
    );
    if (signal.aborted) return;
    this.refilling = false;
    await this.pump(tracks, buffers, source, signal);
  }
  private async pump(
    tracks: ReturnType<typeof fragments>[],
    buffers: SourceBuffer[],
    source: MediaSource,
    signal: AbortSignal
  ) {
    const { video } = this;
    // MSE advances only through the intersection of both tracks until EOS.
    // If one ends early the other's read-ahead limit can prevent EOS forever.
    // Release an exhausted track only once playback runs out of its samples.
    // Seeking back must then reopen the file to restore both tracks.
    let exhausted: { buffer: SourceBuffer; end: number } | undefined;
    const releaseEndedTrack = (end: number) => {
      if (!exhausted || this.droppedTrack || end <= exhausted.end + 1) return;
      if (video.readyState < 3 && video.currentTime >= exhausted.end - 0.5) {
        source.removeSourceBuffer(exhausted.buffer);
        this.droppedTrack = true;
      }
    };
    const pumps = tracks.map(async (track, i) => {
      const buffer = buffers[i];
      const end = () => buffer.buffered.length && buffer.buffered.end(buffer.buffered.length - 1);
      const boundaries = [-1];
      while (!signal.aborted) {
        while (!signal.aborted && end() > video.currentTime + 12) {
          releaseEndedTrack(end());
          await new Promise((done) => setTimeout(done, 250));
        }
        if (signal.aborted) break;
        const part = await track.next();
        if (signal.aborted) break;
        if (part.done) {
          if (!exhausted) exhausted = { buffer, end: end() };
          break;
        }
        // Removing through the middle of a GOP also removes all its remaining
        // frames. Cut video just before a keyframe we have already passed.
        if (i === 0) boundaries.push(part.value.keyframe);
        let cut = video.currentTime - 12;
        if (i === 0) {
          while (boundaries.length > 1 && boundaries[1] <= cut) boundaries.shift();
          cut = Math.min(cut, boundaries[0] - 0.1);
        }
        if (buffer.buffered.length && buffer.buffered.start(0) < cut - 4)
          await update(buffer, signal, () => buffer.remove(0, cut));
        if (!signal.aborted) await update(buffer, signal, () => buffer.appendBuffer(part.value.data));
      }
    });
    try {
      await Promise.all(pumps);
      if (!signal.aborted && source.readyState === 'open') source.endOfStream();
    } catch (e) {
      if (!signal.aborted) throw e;
    }
  }
}
