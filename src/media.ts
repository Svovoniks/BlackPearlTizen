// Each read is split into reliable, ordered 16 KiB frames by PhoneMediaServer.
const chunk = 262144,
  limit = 16 * 1024 * 1024;
type Piece = { bytes: Uint8Array; total: number };
type Pending = { finish: (reason?: Error) => void; filled: number; result?: Piece };
export class Media {
  private seq = 0;
  private reads = new Map<number, Pending>();
  constructor(private channel: RTCDataChannel) {
    channel.binaryType = 'arraybuffer';
    channel.onmessage = (e) => this.receive(e.data);
    channel.onclose = () => this.close();
  }
  close() {
    for (const pending of this.reads.values()) pending.finish(Error('Media link lost'));
  }
  private receive(data: ArrayBuffer | string) {
    if (typeof data === 'string') {
      const m = JSON.parse(data);
      if (m.type === 'read-error') this.reads.get(m.id)?.finish(Error(m.code));
      return;
    }
    if (data.byteLength < 24) return;
    const view = new DataView(data),
      p = this.reads.get(view.getUint32(0, true));
    if (!p) return;
    const offset = view.getInt32(4, true),
      length = view.getInt32(8, true);
    const total = view.getUint32(16, true),
      size = data.byteLength - 24;
    if (
      view.getInt32(20, true) !== 0 ||
      total > limit ||
      length > chunk ||
      length <= 0 ||
      length > total ||
      offset !== p.filled ||
      offset + size > length ||
      !size ||
      (p.result && (p.result.bytes.length !== length || total !== p.result.total))
    )
      return p.finish(Error('Invalid media frame'));
    p.result ??= { bytes: new Uint8Array(length), total };
    p.result.bytes.set(new Uint8Array(data, 24), offset);
    p.filled += size;
    if (p.filled === length) p.finish();
  }
  private read(resource: string, offset: number, signal: AbortSignal) {
    return new Promise<Piece>((resolve, reject) => {
      if (signal.aborted || this.channel.readyState !== 'open') return reject(Error('Read cancelled'));
      const id = ++this.seq;
      const abort = () => {
        if (this.channel.readyState === 'open') this.channel.send(JSON.stringify({ type: 'cancel', id }));
        p.finish(Error('Read cancelled or timed out'));
      };
      const timer = setTimeout(abort, 14000);
      const p: Pending = {
        filled: 0,
        finish: (e) => {
          clearTimeout(timer);
          signal.removeEventListener('abort', abort);
          this.reads.delete(id);
          if (e) reject(e);
          else resolve(p.result!);
        }
      };
      this.reads.set(id, p);
      signal.addEventListener('abort', abort);
      try {
        this.channel.send(JSON.stringify({ type: 'read', id, resource, offset, count: chunk }));
      } catch {
        p.finish(Error('Media link lost'));
      }
    });
  }
  async get(resource: string, signal: AbortSignal) {
    let out: Uint8Array | undefined,
      at = 0;
    const deadline = Date.now() + 45000;
    do {
      try {
        const { total, bytes } = await this.read(resource, at, signal);
        out ??= new Uint8Array(total);
        if (total !== out.length || at + bytes.length > total) throw Error('Resource changed');
        out.set(bytes, at);
        at += bytes.length;
      } catch (e) {
        if ((e as Error).message !== 'busy' || Date.now() > deadline || signal.aborted) throw e;
        await new Promise((done) => setTimeout(done, 180));
      }
    } while (!out || at < out.length);
    return out.buffer as ArrayBuffer;
  }
}
