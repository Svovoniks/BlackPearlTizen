import { Media } from './media';
import type { Pair } from './platform';

export type Message = Record<string, any>;
// Pairing and SDK deployment both target the same IPv4 LAN. On dual-stack networks
// the engine can otherwise select IPv6 while the PC is enrolled against an IPv4 address.
function ipv4Route(candidate: string) {
  const address = candidate.split(/\s+/)[4];
  return !!address && !address.includes(':');
}

export class Link {
  camera = false;
  cameraFolders = false;
  cameraWarm = false;
  streamV1 = false;
  subtitleLanguages?: string[];
  private peer = new RTCPeerConnection({ iceServers: [] });
  private control = this.peer.createDataChannel('remote-v1');
  private data = this.peer.createDataChannel('media-v1');
  media = new Media(this.data);
  private socket: WebSocket;
  private pending = new Map<number, { resolve: (m: Message) => void; reject: (e: Error) => void }>();
  private request = 0;
  private closed = false;
  private session = '';
  private ready = false;
  private timer: number;
  private key: Promise<CryptoKey>;
  private outgoing = Promise.resolve();
  private incoming = Promise.resolve();
  private candidates: RTCIceCandidateInit[] = [];
  private id: string;
  private notify = (m: Message) => {};
  constructor(
    address: string,
    private name: string,
    code: string,
    private pair: Pair | null,
    onMessage: (m: Message) => void,
    private lost: (reason: string) => void,
    asPhone = false
  ) {
    this.id = pair?.phoneId || 'pair';
    this.notify = onMessage;
    const raw = Uint8Array.from((pair?.secret || code).match(/../g)!, (x) => parseInt(x, 16));
    this.key = crypto.subtle.importKey('raw', raw, { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
    this.socket = new WebSocket('ws://' + address + '/remote');
    this.timer = window.setTimeout(
      () => this.fail('No reply. Check the address, PC firewall and pairing.'),
      pair ? 16000 : 5500
    );
    this.socket.onopen = () =>
      this.socket.send(
        JSON.stringify({ type: asPhone ? 'remote-phone' : 'remote-tv', target: pair?.pcId, number: 1 })
      );
    this.socket.onclose = () => {
      if (!this.ready) this.fail('Could not reach the PC. Check TV access and Wi-Fi.');
    };
    this.socket.onmessage = (e) => {
      this.incoming = this.incoming
        .then(() => this.signal(JSON.parse(e.data)))
        .catch(() => this.fail('The PC handshake failed.'));
    };
    this.peer.onconnectionstatechange = () => {
      if (['disconnected', 'failed', 'closed'].includes(this.peer.connectionState))
        this.fail('Connection interrupted.');
    };
    this.peer.oniceconnectionstatechange = () => {
      if (['failed', 'disconnected'].includes(this.peer.iceConnectionState)) this.fail('PC connection lost.');
    };
    this.control.onclose = this.data.onclose = () => this.fail('Disconnected from the PC.');
    this.control.onopen = () =>
      setTimeout(
        () => this.send({ type: 'hello', protocol: 1, app: __VERSION__, device: name, features: ['ping'] }),
        200
      );
    this.control.onmessage = (e) => {
      let m: Message;
      try {
        m = JSON.parse(e.data);
      } catch {
        return this.fail('Unreadable message from PC.');
      }
      if (m.type === 'ping') {
        this.send({ type: 'pong', number: m.number });
        return;
      }
      if (m.type === 'welcome') {
        this.cameraFolders = !!m.features?.includes('camera-folders-v1');
        this.cameraWarm = !!m.features?.includes('camera-warm-v1');
        this.camera = !!m.features?.includes('camera-v1');
        this.streamV1 = !!m.features?.includes('tv-stream-v1');
        if (m.features?.includes('tv-subtitles-v1') && Array.isArray(m.subtitleLanguages))
          this.subtitleLanguages = m.subtitleLanguages;
        if (!m.features?.includes('tv-targets-v1'))
          return this.fail('Update BlackPearl on the PC for TV support.');
        if (!pair) {
          this.send({ type: 'pair', name });
          return;
        }
        this.connected(m);
      } else if (m.type === 'paired') {
        this.connected(m);
      } else if (m.type !== 'tv-command' && this.pending.has(m.request)) {
        const pending = this.pending.get(m.request)!;
        if (m.type === 'error') pending.reject(Error(m.message || m.code));
        else pending.resolve(m);
      } else if (m.type === 'error' && !this.ready) this.fail(m.message);
      else this.notify(m);
    };
  }
  private connected(m: Message) {
    const finish = () => {
      clearTimeout(this.timer);
      this.ready = true;
      this.notify({ ...m, type: 'connected' });
    };
    if (this.data.readyState === 'open') finish();
    else this.data.onopen = finish;
  }
  private bytes(direction: string, kind: string, payload: string) {
    return new TextEncoder().encode(['bp-remote-v1', direction, this.id, this.session, kind, payload].join('\n'));
  }
  private enqueue(kind: string, info: object) {
    this.outgoing = this.outgoing
      .then(async () => {
        const payload = JSON.stringify(info);
        const hash = await crypto.subtle.sign('HMAC', await this.key, this.bytes('phone-lan', kind, payload));
        const auth = btoa(String.fromCharCode(...new Uint8Array(hash)))
          .replace(/\+/g, '-')
          .replace(/\//g, '_')
          .replace(/=+$/, '');
        const data = JSON.stringify({ phone: this.id, session: this.session, kind, payload, auth });
        if (this.socket.readyState === WebSocket.OPEN) this.socket.send(JSON.stringify({ type: 'signal', data }));
      })
      .catch(() => this.fail('Could not send pairing proof.'));
  }
  private async signal(m: Message) {
    if (this.closed) return;
    if (m.type === 'remote-welcome' && !this.session) {
      const session = JSON.parse(m.data).session;
      if (!/^[0-9a-f]{32}$/i.test(session)) throw Error('Session missing');
      this.session = session;
      const offer = await this.peer.createOffer();
      this.peer.onicecandidate = (e) => {
        if (e.candidate && ipv4Route(e.candidate.candidate))
          this.enqueue('ice', { candidate: e.candidate.candidate, mid: e.candidate.sdpMid || '0' });
      };
      await this.peer.setLocalDescription(offer);
      this.enqueue('sdp', { type: 'offer', sdp: offer.sdp });
    } else if (m.type === 'signal' && this.session) {
      const { session, phone, kind, auth, payload } = JSON.parse(m.data);
      if (session !== this.session || phone !== this.id || !auth) return;
      const signature = Uint8Array.from(atob(auth.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
      if (!(await crypto.subtle.verify('HMAC', await this.key, signature, this.bytes('pc-lan', kind, payload))))
        return;
      const body = JSON.parse(payload);
      if (kind === 'sdp') {
        await this.peer.setRemoteDescription(body);
        for (const c of this.candidates) await this.peer.addIceCandidate(c);
        this.candidates = [];
      } else if (kind === 'ice' && ipv4Route(body.candidate)) {
        const c = { candidate: body.candidate, sdpMid: body.mid || '0', sdpMLineIndex: 0 };
        if (this.peer.remoteDescription) await this.peer.addIceCandidate(c);
        else this.candidates.push(c);
      }
    }
  }
  send(m: Message) {
    if (!this.closed && this.control.readyState === 'open') this.control.send(JSON.stringify(m));
  }
  ask(type: string, fields: Message = {}, signal?: AbortSignal): Promise<Message> {
    const request = ++this.request;
    return new Promise((resolve, reject) => {
      if (this.closed) return reject(Error('PC offline'));
      if (signal?.aborted) return reject(Error('Cancelled'));
      const cancel = () => this.pending.get(request)?.reject(Error('Cancelled'));
      signal?.addEventListener('abort', cancel);
      const timer = setTimeout(
        () => this.pending.get(request)?.reject(Error('PC request timed out.')),
        type.startsWith('tv-subtitle-') ? 120000 : type === 'watch' || type === 'tv-command' ? 60000 : 20000
      );
      const clear = () => {
        clearTimeout(timer);
        signal?.removeEventListener('abort', cancel);
        this.pending.delete(request);
      };
      this.pending.set(request, {
        resolve: (m) => {
          clear();
          resolve(m);
        },
        reject: (e) => {
          clear();
          reject(e);
        }
      });
      this.send({ ...fields, type, request });
    });
  }
  private fail(reason: string) {
    if (!this.closed) {
      this.close();
      this.lost(reason);
    }
  }
  close() {
    this.closed = true;
    clearTimeout(this.timer);
    this.media.close();
    for (const p of this.pending.values()) p.reject(Error('PC disconnected'));
    this.socket.close();
    this.peer.close();
  }
}
