import { render } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import QRCode from 'qrcode';
import { Link, type Message } from './link';
import { Player, time, trackName } from './player';
import { addressOf, manageScreenSaver, newCode, readPair, registerKeys, savePair, type Pair } from './platform';
import { focus, move, keyNames } from './navigation';
import './tv.css';

const root = document.getElementById('app')!;
const video = document.createElement('video');
video.playsInline = true;
document.body.prepend(video);
manageScreenSaver(video);
let link: Link | undefined,
  player: Player | undefined,
  pair: Pair | null = null;
let address = '',
  name = 'Living room TV',
  code = '',
  qr = '',
  pc = '',
  status = '',
  notice = '',
  tab = 'Home';
let retry = 0,
  expires = 0,
  toastTimer = 0,
  revision = 0,
  hideTimer = 0,
  lastInput = Date.now();
let phase: 'setup' | 'waiting' | 'online' | 'unsupported' = 'setup';
let sheet = '',
  controls = true,
  busy = false,
  updateUntil = 0;
let selected: Message | undefined,
  loadId = 0;
type Page = {
  filters: Message;
  title: string;
  items: Message[];
  total: number;
  pageSize: number;
  focus?: string;
  error?: string;
};
const home = () =>
  ({
    filters: { home: true, seed: Math.floor(Math.random() * 100000) },
    title: 'Home',
    items: [],
    total: 0,
    pageSize: 40
  }) as Page;
let pages: Page[] = [home()];
const page = () => pages[pages.length - 1];
const nav = ['Home', 'Films', 'Shows', 'Anime', 'Queues', 'Search', 'Settings'];
const remember = () => {
  const key = (document.activeElement as HTMLElement)?.dataset.focus;
  if (key) page().focus = key;
};
const err = (e: unknown) => (e as Error).message || 'Try again.';
function toast(text: string) {
  notice = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    notice = '';
    draw();
  }, 5500);
  draw();
}
function run(task: Promise<unknown>) {
  void task.catch((e) => toast(err(e)));
}
function draw(id?: string) {
  video.hidden = !player?.active;
  render(<App />, root);
  if (id || document.activeElement === document.body) focus(id);
}
function reset() {
  clearTimeout(retry);
  clearTimeout(expires);
  loadId++;
  updateUntil = 0;
  player?.stop(false);
  player = undefined;
  link?.close();
  link = undefined;
  selected = undefined;
  sheet = '';
  busy = false;
  qr = '';
  code = '';
  status = '';
  phase = 'setup';
  pages = [home()];
  tab = 'Home';
}
function start() {
  try {
    address = addressOf(address);
    name = name.trim().slice(0, 40) || 'Samsung TV';
    if (pair) pair = { ...pair, address };
    phase = 'waiting';
    status = pair ? 'Connecting to your PC…' : 'Waiting for approval…';
    if (!pair) {
      code = newCode();
      const now = code;
      QRCode.toDataURL('blackpearl://tv?v=1&code=' + code, { width: 420, margin: 3 })
        .then((value) => {
          if (now === code) {
            qr = value;
            draw();
          }
        })
        .catch(() => {});
      expires = window.setTimeout(() => {
        reset();
        status = 'Pairing expired. Request another code.';
        draw();
      }, 120000);
    }
    draw('cancel');
    connect();
  } catch (e) {
    status = err(e);
    draw();
  }
}
function connect() {
  clearTimeout(retry);
  link?.close();
  try {
    const attempt = new Link(
      address,
      name,
      code,
      pair,
      (m) => {
        if (link !== attempt) return;
        if (m.type === 'connected') {
          clearTimeout(expires);
          if (!pair) pair = { address, name, secret: m.secret, phoneId: m.phoneId, pcId: m.pcId };
          pc = m.pc;
          status = '';
          phase = 'online';
          qr = '';
          code = '';
          revision = 0;
          lastInput = Date.now();
          void savePair(pair).then((ok) => {
            if (!ok) toast('Secure storage unavailable. Pairing lasts until the app closes.');
          });
          player = new Player(video, attempt, changed, toast);
          report();
          load();
        } else if (m.type === 'tv-command') void command(m);
        else if (m.type === 'tv-prepare' && idle()) {
          updateUntil = Date.now() + 75000;
          draw();
          attempt.send({ type: 'tv-ready', nonce: m.nonce });
        } else if (m.type === 'tv-update-error') {
          updateUntil = 0;
          toast(m.message);
        }
      },
      (reason) => {
        if (link !== attempt) return;
        player?.stop(false);
        player = undefined;
        selected = undefined;
        sheet = '';
        phase = 'waiting';
        loadId++;
        if (pair || !reason.startsWith('No reply')) status = reason;
        draw();
        retry = window.setTimeout(connect, pair ? 5000 : 1000);
      }
    );
    link = attempt;
  } catch (e) {
    reset();
    status = err(e);
    draw();
  }
}

let wasActive = false;
function changed() {
  const active = !!player?.active;
  if (active !== wasActive) {
    wasActive = active;
    sheet = '';
    selected = undefined;
    if (active) reveal();
    else if (phase === 'online') load();
  }
  if (player?.countdown) controls = true;
  draw();
}
function idle() {
  return (
    !document.hidden &&
    phase === 'online' &&
    !busy &&
    !sheet &&
    !selected &&
    !player?.active &&
    Date.now() - lastInput > 90000 &&
    Date.now() > updateUntil
  );
}
function report() {
  if (player && phase === 'online')
    link?.send({
      type: 'tv-state',
      revision: ++revision,
      state: player.status(),
      idle: idle(),
      version: __VERSION__
    });
}
setInterval(() => {
  report();
  if (updateUntil && Date.now() > updateUntil) {
    updateUntil = 0;
    draw();
  }
}, 1500);
const recent = new Set<string>();
async function command(m: Message) {
  const key = m.controller + ':' + m.request;
  if (recent.has(key)) return;
  recent.add(key);
  if (recent.size > 128) recent.delete(recent.values().next().value!);
  const source = link;
  let error: string | undefined;
  try {
    if (!player || Date.now() < updateUntil) throw Error('TV is unavailable.');
    lastInput = Date.now();
    const v = m.value;
    if (m.action === 'key') input(v);
    else if (m.action === 'play') await play(v, v.positionMs);
    else if (m.action === 'search') {
      if (player.active) throw Error('Stop playback to search.');
      navigate('Search', String(v).slice(0, 100));
    } else {
      if (!player.stream || player.loading) throw Error('The TV player is not ready.');
      reveal();
      switch (m.action) {
        case 'toggle':
          await player.toggle();
          break;
        case 'seek':
          player.seek(+v);
          break;
        case 'skip':
          player.seek(player.position + Number(v));
          break;
        case 'previous':
        case 'next':
          await player.step(m.action === 'previous');
          break;
        case 'stop':
          player.stop();
          break;
        case 'loop':
          player.loop = (player.loop + 1) % 3;
          break;
        case 'audio':
        case 'subtitle':
          await player.change(m.action, +v);
          break;
      }
    }
  } catch (e) {
    error = err(e);
    toast(error);
  }
  if (source === link) {
    report();
    source?.send({ type: 'tv-result', controller: m.controller, request: m.request, error });
  }
}

function navigate(title: string, query = '') {
  selected = undefined;
  sheet = '';
  tab = title;
  const p = home();
  p.title = title;
  if (title !== 'Home') p.filters = title === 'Search' ? { query } : { category: nav.indexOf(title) };
  pages = [p];
  load();
}
function push(title: string, filters: Message) {
  remember();
  pages.push({ title, filters, items: [], total: 0, pageSize: 40 });
  load();
}
async function load() {
  const id = ++loadId,
    p = page();
  p.error = '';
  if (tab === 'Settings' || (tab === 'Search' && !p.filters.query && pages.length === 1)) {
    busy = false;
    draw(tab === 'Search' ? 'query' : 'address');
    return;
  }
  busy = true;
  draw();
  try {
    const queues = tab === 'Queues' && pages.length === 1;
    const m = await link!.ask(queues ? 'queues' : 'browse', p.filters);
    if (loadId !== id) return;
    p.items = queues
      ? m.queues.map((q: Message) => ({ ...q, title: q.name, level: 'queue', caption: q.count + ' videos' }))
      : m.entries;
    p.total = m.total ?? p.items.length;
    p.pageSize = m.pageSize || 40;
  } catch (e) {
    if (id === loadId) p.error = err(e);
  }
  if (id === loadId) {
    busy = false;
    draw(p.focus || 'first');
  }
}
function choose(e: Message) {
  remember();
  if (e.level === 'queue') return push(e.title, { queue: e.id });
  if (e.playable) {
    selected = e;
    draw('play');
    return;
  }
  if (e.level === 'series') return push(e.title, { parentId: e.id });
  if (e.level === 'season') return push(e.title, { parentId: page().filters.parentId ?? e.id, season: e.season });
  toast('This video is unavailable on the PC.');
}
async function mark(e: Message, hide = false) {
  const level = e.homeSection === 'continue' && e.level !== 'movie' ? 'episode' : e.level;
  await link!.ask(
    hide ? 'hide-continue' : 'mark-watched',
    hide ? { id: e.id, hidden: true } : { id: e.id, level, season: e.season, watched: !e.watched }
  );
  selected = undefined;
  load();
}
async function play(e: Message, position?: number) {
  if (!player) throw Error('No connection to the library.');
  const queue =
    e.queue ||
    (page().filters.queue && e.index != null ? { id: page().filters.queue, index: e.index } : undefined);
  await player.open({ ...e, queue }, position);
}
// Autoplay, Next and changing streams can start long after the input timer expired.
// Give visible controls a fresh timeout without showing them on every rebuffer.
video.addEventListener('playing', () => {
  if (controls && player?.active) reveal();
});
function reveal() {
  controls = true;
  clearTimeout(hideTimer);
  hideTimer = window.setTimeout(() => {
    if (player?.active && !player.paused && !sheet && !player.countdown) {
      controls = false;
      draw();
    }
  }, 4800);
  draw();
}
function back() {
  if (sheet) {
    sheet = '';
    draw('toggle');
    return;
  }
  if (player?.active) {
    player.stop();
    return;
  }
  if (selected) {
    selected = undefined;
    draw(page().focus);
    return;
  }
  if (phase === 'waiting') {
    reset();
    draw('address');
    return;
  }
  if (pages.length > 1) {
    pages.pop();
    load();
    return;
  }
  if (phase === 'online' && tab !== 'Home') {
    navigate('Home');
    return;
  }
  window.tizen?.application.getCurrentApplication().exit();
}
function input(key: string) {
  if (Date.now() < updateUntil) return;
  lastInput = Date.now();
  if (key === 'Back') return back();
  const description = document.activeElement as HTMLElement;
  if (description?.matches('.detail p') && (key === 'Up' || key === 'Down')) {
    const step = key === 'Up' ? -1 : 1;
    const before = description.scrollTop;
    description.scrollTop += step * description.clientHeight * 0.75;
    if (before !== description.scrollTop) return;
  }
  const p = player;
  if (p?.active) {
    const visible = controls;
    reveal();
    if (key === 'Stop') {
      p.stop();
      return;
    }
    if (p.loading) return;
    if (key === 'Play' || key === 'Pause' || key === 'Toggle') {
      if (key === 'Toggle' || p.paused === (key === 'Play')) run(p.toggle());
      return;
    }
    if (key === 'Previous' || key === 'Next') {
      run(p.step(key === 'Previous'));
      return;
    }
    if (key === 'Rewind' || key === 'Forward' || (!visible && (key === 'Left' || key === 'Right'))) {
      p.seek(p.position + (['Rewind', 'Left'].includes(key) ? -10000 : 10000));
      return;
    }
    if (!visible) {
      draw('toggle');
      return;
    }
  }
  if (key === 'OK') (document.activeElement as HTMLElement)?.click();
  else if (['Left', 'Right', 'Up', 'Down'].includes(key)) move(key);
}
document.addEventListener('keydown', (e) => {
  const key = keyNames[e.keyCode];
  if (!key) return;
  // Samsung's on-screen keyboard reports Done and Cancel separately from
  // Enter and Back. Keep arrow keys available for text editing.
  if (key === 'Done' || key === 'Cancel') {
    if (!(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (e.repeat || Date.now() < updateUntil) return;
    lastInput = Date.now();
    const submit = e.target.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (key === 'Done' && e.target.name === 'query') submit?.click();
    else if (key === 'Done' && e.target.dataset.focus === 'address' && !pair) focus('tv-name');
    else submit?.focus();
    return;
  }
  if (e.target instanceof HTMLInputElement && ['OK', 'Left', 'Right'].includes(key)) return;
  e.preventDefault();
  if (!e.repeat || ['Up', 'Down', 'Left', 'Right', 'Rewind', 'Forward'].includes(key)) input(key);
});
document.addEventListener('pointerdown', () => {
  lastInput = Date.now();
  if (player?.active) reveal();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    player?.progress();
    reset();
    draw();
  } else if (pair) start();
  else draw();
});
window.addEventListener('pagehide', () => player?.progress());

function Poster({ item }: { item: Message }) {
  const [url, set] = useState('');
  const frame = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    set('');
    const owner = link;
    if (!item.artwork || !owner) return;
    const cancel = new AbortController();
    let src = '',
      observer: IntersectionObserver | undefined;
    const loadImage = () => {
      observer?.disconnect();
      owner.media
        .get('art/' + item.artwork + '/360', cancel.signal)
        .then((data) => {
          if (!cancel.signal.aborted) {
            src = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
            set(src);
          }
        })
        .catch(() => {});
    };
    if (window.IntersectionObserver && frame.current) {
      observer = new IntersectionObserver(
        (entries) => {
          if (entries.some((entry) => entry.isIntersecting)) loadImage();
        },
        { rootMargin: '35%' }
      );
      observer.observe(frame.current);
    } else loadImage();
    return () => {
      observer?.disconnect();
      cancel.abort();
      if (src) URL.revokeObjectURL(src);
    };
  }, [item.artwork, link]);
  return (
    <span ref={frame} class="art">
      {url ? <img src={url} alt="" /> : <b>{item.title.slice(0, 1)}</b>}
      {item.watched && <i>✓</i>}
      {item.positionMs > 0 && <small>{time(item.positionMs)}</small>}
    </span>
  );
}
function Setup() {
  if (phase === 'unsupported')
    return (
      <main class="setup">
        <h1>TV compatibility</h1>
        <p>{status}</p>
      </main>
    );
  return (
    <main class="setup">
      <div>
        <Brand />
        <h1>{phase === 'waiting' ? (pair ? 'Connecting…' : 'Pair your TV') : 'Your library, on TV.'}</h1>
        {phase === 'setup' ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              start();
            }}
          >
            <p>
              On your PC, open Settings → Profile → Phone remote. Enable access and enter the address shown under
              Samsung TV.
            </p>
            <label>
              PC address
              <input
                data-focus="address"
                required
                placeholder="IPv4 address and port"
                value={address}
                onInput={(e) => (address = e.currentTarget.value)}
              />
            </label>
            <label>
              TV name
              <input
                data-focus="tv-name"
                maxLength={40}
                value={name}
                disabled={!!pair}
                onInput={(e) => (name = e.currentTarget.value)}
              />
            </label>
            <button class="primary" type="submit">
              {pair ? 'Reconnect' : 'Show pairing code'}
            </button>
            {pair && (
              <button type="button" onClick={forget}>
                Forget PC
              </button>
            )}
          </form>
        ) : (
          <>
            {!pair && (
              <>
                <p>
                  In BlackPearl Mobile, choose Play on → Pair a TV and scan this code. Or enter it on the PC under
                  Samsung TV.
                </p>
                <code>{code.match(/.{4}/g)?.join(' ')}</code>
              </>
            )}
            <button data-focus="cancel" onClick={back}>
              Change address
            </button>
            {pair && <button onClick={forget}>Forget PC</button>}
          </>
        )}
        <p role="status">{status}</p>
      </div>
      {qr ? <img class="qr" alt="Pairing QR" src={qr} /> : <img class="logo" src="icon.png" alt="" />}
    </main>
  );
}
function forget() {
  void savePair(null);
  pair = null;
  reset();
  draw();
}
function Brand() {
  return (
    <div class="brand">
      <img src="icon.png" alt="" />
      BlackPearl
    </div>
  );
}
function Cards({ items, row = false }: { items: Message[]; row?: boolean }) {
  return (
    <div class={row ? 'rail' : 'grid'}>
      {items.map((e, i) => {
        const id = page().items.indexOf(e);
        return (
          <button
            key={e.id + ':' + i}
            class="card"
            data-focus={id === 0 ? 'first' : 'entry' + id}
            onClick={() => choose(e)}
          >
            <Poster item={e} />
            <strong>{e.title}</strong>
            <span>{e.caption}</span>
          </button>
        );
      })}
    </div>
  );
}
function Library() {
  const p = page(),
    e = selected;
  if (e)
    return (
      <main class="detail">
        <Poster item={e} />
        <div>
          <span>{e.caption}</span>
          <h1>{e.title}</h1>
          <p tabIndex={-1}>{e.overview}</p>
          <button class="primary" data-focus="play" onClick={() => run(play(e))}>
            {e.positionMs ? 'Resume · ' + time(e.positionMs) : 'Play'}
          </button>
          {e.positionMs > 0 && <button onClick={() => run(play(e, 0))}>Start over</button>}
          <button onClick={() => run(mark(e))}>{e.watched ? 'Mark unwatched' : 'Mark watched'}</button>
          {e.homeSection === 'continue' && (
            <button onClick={() => run(mark(e, true))}>Hide from Continue watching</button>
          )}
          <button onClick={back}>Back</button>
        </div>
      </main>
    );
  const groups = new Map<string, Message[]>();
  const names: Message = {
    continue: 'Continue watching',
    unwatched: 'Unwatched',
    suggestions: 'Suggestions',
    mystery: 'Mystery pick'
  };
  if (p.filters.home)
    for (const item of p.items) {
      const group = item.homeSection || 'library';
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group)!.push(item);
    }
  return (
    <>
      <header>
        <Brand />
        {nav.map((n) => (
          <button key={n} class={tab === n ? 'active' : ''} onClick={() => navigate(n)}>
            {n}
          </button>
        ))}
      </header>
      <main class="library" key={p.title + ':' + pages.length}>
        {tab === 'Settings' ? (
          <>
            <h1>{name}</h1>
            <p>
              Connected to {pc} · {address}
            </p>
            <p>
              BlackPearl TV {__VERSION__} · {navigator.userAgent}
            </p>
            <p>To use your phone as a remote, allow TV control in the PC’s list of paired devices.</p>
            <button
              data-focus="address"
              onClick={() => {
                reset();
                draw('address');
              }}
            >
              Change address
            </button>
            <button onClick={forget}>Forget PC</button>
          </>
        ) : (
          <>
            {pages.length > 1 && (
              <button class="back" onClick={back}>
                ‹ Back
              </button>
            )}
            {tab === 'Search' && pages.length === 1 ? (
              <form
                onSubmit={(ev) => {
                  ev.preventDefault();
                  navigate('Search', String(new FormData(ev.currentTarget).get('query')).trim());
                }}
              >
                <input
                  key={p.filters.query}
                  data-focus="query"
                  name="query"
                  maxLength={100}
                  aria-label="Search"
                  placeholder="Search your library"
                  defaultValue={p.filters.query}
                />
                <button type="submit">Search</button>
              </form>
            ) : (
              <div class="heading">
                <h1>{p.title === 'Home' ? pc : p.title}</h1>
                {p.filters.home && (
                  <button onClick={() => push('Unwatched', { unwatched: true })}>All unwatched</button>
                )}
              </div>
            )}
            {busy ? (
              <p>Loading the library…</p>
            ) : p.error ? (
              <>
                <p>{p.error}</p>
                <button onClick={() => load()}>Retry</button>
              </>
            ) : !p.items.length ? (
              <p>
                {tab === 'Search' && !p.filters.query
                  ? 'Type a title here or search from your phone.'
                  : 'No titles here yet.'}
              </p>
            ) : p.filters.home ? (
              Array.from(groups, ([id, items]) => (
                <section key={id}>
                  <h2>{names[id] || 'Library'}</h2>
                  <Cards items={items} row />
                </section>
              ))
            ) : (
              <Cards items={p.items} />
            )}
            {!busy && p.total > p.pageSize && (
              <footer>
                {[-1, 1].map((delta) => (
                  <button
                    disabled={delta < 0 ? !p.filters.page : ((p.filters.page || 0) + 1) * p.pageSize >= p.total}
                    onClick={() => {
                      p.filters.page = (p.filters.page || 0) + delta;
                      p.focus = 'first';
                      load();
                    }}
                  >
                    {delta < 0 ? 'Previous' : 'Next'} page
                  </button>
                ))}
                <span>
                  {(p.filters.page || 0) + 1} / {Math.ceil(p.total / p.pageSize)}
                </span>
              </footer>
            )}
          </>
        )}
      </main>
    </>
  );
}
function Playback({ p }: { p: Player }) {
  const s = p.stream;
  if (p.loading || !s)
    return (
      <div class="loading">
        <h2>Preparing video…</h2>
        <button onClick={back}>Cancel</button>
      </div>
    );
  const options: Message[] =
    sheet === 'quality'
      ? s.qualities.filter((x: string) => x !== 'original').map((x: string) => ({ index: x, title: x }))
      : [...(sheet === 'subtitle' ? [{ index: -1, title: 'Off' }] : []), ...(s[sheet + 'Tracks'] || [])];
  return (
    <>
      {Array.from(p.captions, ([row, lines]) => (
        <div key={row} class={'captions ' + row + (controls ? ' raised' : '')}>
          {lines.map(({ side, text }) => (
            <div class={'caption ' + side}>{text}</div>
          ))}
        </div>
      ))}
      {controls && (
        <div class="dock">
          {p.countdown > 0 && (
            <div>
              <h2>
                Up next in {p.countdown}s · {p.next?.title}
              </h2>
              <button onClick={() => run(p.step(false))}>Play now</button>
              <button onClick={back}>Cancel</button>
            </div>
          )}
          <h2>{s.title}</h2>
          <div class="timeline">
            <span>{time(p.position)}</span>
            <progress max={s.durationMs} value={p.position} />
            <span>{time(s.durationMs)}</span>
          </div>
          <button disabled={!s.previous} onClick={() => run(p.step(true))}>
            Previous
          </button>
          <button onClick={() => p.seek(p.position - 10000)}>−10s</button>
          <button data-default data-focus="toggle" onClick={() => run(p.toggle())}>
            {p.paused ? 'Play' : 'Pause'}
          </button>
          <button onClick={() => p.seek(p.position + 10000)}>+10s</button>
          <button disabled={!p.next} onClick={() => run(p.step(false))}>
            Next
          </button>
          {['audio', 'subtitle', 'quality'].map((k) => (
            <button
              onClick={() => {
                sheet = k;
                draw('option');
              }}
            >
              {k === 'quality' ? s.quality : k === 'audio' ? 'Audio' : 'Subtitles'}
            </button>
          ))}
          <button
            onClick={() => {
              p.loop = (p.loop + 1) % 3;
              draw();
            }}
          >
            Loop · {['Off', 'All', 'One'][p.loop]}
          </button>
          <button onClick={back}>Stop</button>
        </div>
      )}
      {sheet && (
        <aside data-modal>
          <h2>{sheet}</h2>
          {!options.length && <p>No tracks available</p>}
          {options.map((t, i) => (
            <button
              data-focus={i === 0 ? 'option' : ''}
              class={(sheet === 'quality' ? s.quality : (s[sheet + 'Track'] ?? -1)) === t.index ? 'active' : ''}
              onClick={() => {
                const k = sheet;
                sheet = '';
                run(p.change(k, t.index));
                draw('toggle');
              }}
            >
              {trackName(t)}
            </button>
          ))}
          <button onClick={back}>Back</button>
        </aside>
      )}
    </>
  );
}
function App() {
  return (
    <>
      {phase !== 'online' ? <Setup /> : player?.active ? <Playback p={player} /> : <Library />}
      {notice && (
        <div class="toast" role="status">
          {notice}
        </div>
      )}
      {updateUntil > Date.now() && <div class="loading">Installing the TV update…</div>}
    </>
  );
}
document.addEventListener(
  'click',
  (event) => {
    if (Date.now() < updateUntil) {
      event.preventDefault();
      event.stopImmediatePropagation();
    } else lastInput = Date.now();
  },
  true
);
document.addEventListener('input', () => {
  lastInput = Date.now();
});
registerKeys();
if (!window.RTCPeerConnection || !crypto?.subtle || !window.MediaSource) {
  phase = 'unsupported';
  status = 'This TV needs WebRTC, Web Crypto and Media Source Extensions. Check for a TV software update.';
  draw();
} else
  void readPair().then((saved) => {
    pair = saved;
    if (saved) {
      name = saved.name;
      address = saved.address;
      start();
    } else draw();
  });
