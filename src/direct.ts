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
          // Keep one sequential request in flight over the LAN. Random index
          // lookups and seeks do not start a second chain of speculative reads.
          if (index === last + 1 && (index + 1) * blockSize < stream.length)
            void blockAt(index + 1).catch(() => blocks.delete(index + 1));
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
    return { mime, data: data.buffer };
  }
  for await (const { track, packet } of packets) {
    if (signal.aborted) return;
    if (!mime) {
      if (track.isVideoTrack()) {
        const source = new EncodedVideoPacketSource((await track.getCodec())!);
        output.addVideoTrack(source);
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
  }
  if (!mime) throw Error('Empty track');
  await output.finalize();
  if (chunks.length) yield flush();
}

function update(buffer: SourceBuffer, signal: AbortSignal, action: () => void) {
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
      action();
    } catch {
      fail();
    }
  });
}

export class Direct {
  private cancel = new AbortController();
  private input: Input;
  private tracks: Promise<ReturnType<typeof fragments>[]>;
  private primed?: ReturnType<Direct['prime']>;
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
    const get = async (name: string) => {
      // A long first GOP may exceed the budget. Suspend it until Play.
      if (++reads > 40) await this.activated;
      if (signal.aborted) throw Error('Preparation stopped');
      return media.get('stream/' + stream.streamId + '/' + name, signal);
    };
    const input = (this.input = original(stream, get));
    this.tracks = (async () => {
      const [video] = await input.getVideoTracks();
      const tracks = [fragments(originalPackets(video, start), signal)];
      if (stream.audioTrack != null) {
        const audio = stream.audioOnly
          ? converted(stream, start, get)
          : originalPackets((await input.getAudioTracks())[stream.audioTrack], start);
        tracks.push(fragments(audio, signal));
      }
      return tracks;
    })();
  }
  warm() {
    return (this.primed ??= this.prime());
  }
  close() {
    if (this.cancel.signal.aborted) return;
    this.cancel.abort();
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
    const [tracks, initial] = await Promise.all([
      this.tracks,
      this.tracks.then((ts) => Promise.all(ts.map((t) => t.next()))),
      open
    ]);
    if (signal.aborted) throw Error('Stopped');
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
    return { tracks, buffers, source };
  }
  async play(paused: boolean) {
    this.resume();
    const { signal } = this.cancel;
    const { video } = this;
    const { tracks, buffers, source } = await this.warm();
    if (signal.aborted) return;
    if (video.error) throw Error('Cannot decode this format');
    const playing = paused ? undefined : video.play();
    const pumps = tracks.map(async (track, i) => {
      const buffer = buffers[i];
      while (!signal.aborted) {
        const end = () => buffer.buffered.length && buffer.buffered.end(buffer.buffered.length - 1);
        while (!signal.aborted && end() > video.currentTime + 12)
          await new Promise((done) => setTimeout(done, 250));
        if (signal.aborted) break;
        const part = await track.next();
        if (signal.aborted || part.done) break;
        if (video.currentTime > 16 && buffer.buffered.length && buffer.buffered.start(0) < video.currentTime - 16)
          await update(buffer, signal, () => buffer.remove(0, video.currentTime - 12));
        await update(buffer, signal, () => buffer.appendBuffer(part.value.data));
      }
    });
    const finished = Promise.all(pumps).then(() => {
      if (!signal.aborted && source.readyState === 'open') source.endOfStream();
    });
    await Promise.all([playing, finished]);
  }
}
