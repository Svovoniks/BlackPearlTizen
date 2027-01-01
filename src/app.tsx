import { render } from 'preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import QRCode from 'qrcode';
import { Link, type Message } from './link';
import { Player, nextDelaySeconds, playbackReplaced, time } from './player';
import { selectedTrack, trackLabel } from './tracks';
import { SubtitleSearch } from './online';
import { Timeline } from './timeline';
import { addressOf, manageScreenSaver, newCode, readPair, registerKeys, savePair, type Pair } from './platform';
import { arrowShortcuts, focus, focusBelow, move, keyNames } from './navigation';
import { Icon } from './icons';
import {
  append,
  category,
  deck,
  drawPick,
  duration,
  episodeLabel,
  fits,
  formatMeta,
  lengths,
  more,
  poolNames,
  serial,
  shelf,
  types,
  type Deck,
  type Shelf
} from './catalog';
import {
  CameraShow,
  choices,
  chooseOption,
  cameraFiles,
  settings as cameraOptions,
  gridSort,
  gridItems,
  gridFolders,
  watchCameraGrid
} from './camera';
import './tv.css';

const root = document.getElementById('app')!;
const video = document.createElement('video');
video.playsInline = true;
document.body.prepend(video);
const suppress = manageScreenSaver(video);
let viewer: CameraShow | undefined;
let cameraSettings = false;
let cameraMenu = -1;
let selecting = false;
const picked = new Map<string, string>();
let preparing = false;
function clearCameraSelection() {
  picked.clear();
  selecting = cameraSettings = preparing = false;
  cameraMenu = -1;
}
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
  fadingControls = false,
  busy = false,
  updateUntil = 0;
let loadId = 0,
  view = 0;
type Page = Shelf & {
  title: string;
  detail?: Message;
  downloaded?: { id: string; key: string };
  hero?: Message;
  seasons?: Message[];
  refreshOnReturn?: boolean;
  cameraLimit?: number;
  openedFolder?: { id: string; slot: number };
  focus?: string;
  scroll?: number;
  key: number;
  deck: Deck;
  drawing?: Deck;
};
const home = (): Page => ({
  ...shelf({ home: true, seed: Math.floor(Math.random() * 100000) }),
  title: 'Home',
  deck: deck(),
  key: ++view
});
let pages: Page[] = [home()];
// Keep this one small Home shelf for the session. Its selection and focus
// survive replacing the navigation stack, but never a PC change or reset.
let mystery: Page | undefined;
const page = () => pages[pages.length - 1];
const nav = ['Home', 'Films', 'Shows', 'Anime', 'Queues', 'Mystery pick', 'Search', 'Settings'];
const onRail = () => !!document.activeElement?.closest('nav');
const cameraGallery = () => tab === 'My Camera' && phase === 'online' && !viewer && !player?.active && !sheet;
function openRail() {
  remember();
  if (preparing) {
    cancelSlides();
    draw();
  }
  focus('nav-' + tab);
}
const themes = ['Amber', 'Lagoon', 'Iris', 'Rose', 'Glacier'];
let theme = themes[0];
let subtitleSize = 1,
  autoplay = true,
  holdActions = false,
  holdTop = false;
try {
  const prefs = JSON.parse(localStorage.getItem('tv-preferences') || '{}');
  if (themes.includes(prefs.theme)) theme = prefs.theme;
  autoplay = prefs.autoplay !== false;
  holdActions = prefs.holdActions === true;
  holdTop = prefs.holdTop === true;
  if ([0, 1, 2].includes(prefs.subtitleSize)) subtitleSize = prefs.subtitleSize;
} catch {}
document.documentElement.dataset.theme = theme;
function preferences() {
  if (player) player.autoplay = autoplay;
  try {
    localStorage.setItem(
      'tv-preferences',
      JSON.stringify({ autoplay, subtitleSize, theme, holdActions, holdTop })
    );
  } catch {
    toast('Preferences last until you close the app.');
  }
  draw();
}
const err = (e: unknown) => (e as Error).message || 'Try again.';
function toast(text: string, focusId?: string) {
  // A superseded command still gets an error reply on the phone. Stopping
  // or changing videos intentionally needs no warning over the new view.
  if (text === playbackReplaced) return;
  notice = text;
  clearTimeout(toastTimer);
  toastTimer = window.setTimeout(() => {
    notice = '';
    draw();
  }, 5500);
  draw(focusId);
}
function run(task: Promise<unknown>) {
  void task.catch((e) => toast(err(e)));
}
function prepareSelection() {
  // The player owns the single preparation slot during playback and slideshows.
  if (viewer || !player || player.active || !link?.streamV1) return;
  const p = page();
  const focused = document.activeElement;
  if (phase !== 'online' || (sheet && sheet !== 'watch' && !watchGroup()) || onRail()) player.prepare();
  // Keep a warm episode through cancellation. A saved mark can change where playback starts.
  else if (p.detail) player.prepare(pendingMarks.has(p.filters.parentId || p.hero?.id) ? undefined : p.hero, 0);
  else if (focused?.matches('.home .hero .primary')) player.prepare(homeRows(p).hero, 350);
  else if (focused?.matches('[data-focus="pickPlay"]')) player.prepare(p.deck.pick, 350);
  else player.prepare();
}
document.addEventListener('focusin', prepareSelection);
let finder: SubtitleSearch | undefined;
function findSubtitles(item: Message) {
  const playing = !!player?.active;
  sheet = 'online';
  finder = new SubtitleSearch(link!, item, playing, draw, back, ({ subtitleKey, message }) => {
    sheet = '';
    if (playing) {
      const p = player!;
      draw('subtitle');
      reveal();
      // Reopen with the new file so the PC can rebuild the track list and
      // remove any previously burned captions without losing the queue.
      run(p.open(item, p.position, { audio: item.audioTrack, subtitleKey }, true, p.paused));
    } else {
      page().downloaded = { id: item.id, key: subtitleKey };
      draw('find-subtitles');
    }
    toast(message);
  });
  void finder.search();
}
function draw(id?: string) {
  if (
    finder &&
    (sheet !== 'online' ||
      finder.host !== link ||
      finder.item !== (finder.playing ? player?.stream : page().hero) ||
      player?.loading)
  ) {
    finder.cancel();
    finder = undefined;
    if (sheet === 'online') sheet = '';
  }
  video.hidden = !player?.stream;
  render(<App />, root);
  if (!viewer && (id || (!busy && document.activeElement === document.body))) focus(id);
  prepareSelection();
}
function reset() {
  closeViewer(false);
  clearCameraSelection();
  clearTimeout(retry);
  clearTimeout(expires);
  loadId++;
  updateUntil = 0;
  phase = 'setup';
  player?.stop(false);
  player = undefined;
  link?.close();
  link = undefined;

  sheet = '';
  busy = false;
  qr = '';
  code = '';
  status = '';
  mystery = undefined;
  pages = [home()];
  tab = 'Home';
}
function start() {
  try {
    address = addressOf(address);
    name = name.trim().slice(0, 40) || 'Samsung TV';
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
          // Keep the last working address until the replacement PC connection succeeds.
          pair = pair
            ? { ...pair, address }
            : { address, name, secret: m.secret, phoneId: m.phoneId, pcId: m.pcId };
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
          if (attempt.camera && !nav.includes('My Camera')) nav.splice(4, 0, 'My Camera');
          if (!attempt.camera && nav.includes('My Camera')) nav.splice(nav.indexOf('My Camera'), 1);
          if (tab === 'My Camera') {
            pages = [home()];
            tab = attempt.camera ? 'My Camera' : 'Home';
            pages[0].title = tab;
          }
          player = new Player(video, attempt, changed, toast);
          player.autoplay = autoplay;
          load();
          report();
        } else if (m.type === 'tv-command') void command(m);
        else if (m.type === 'tv-prepare' && canUpdate() && (m.manual === true || idleLongEnough())) {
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
        phase = 'waiting';
        closeViewer(false);
        clearCameraSelection();
        player?.stop(false);
        player = undefined;

        sheet = '';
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
let restoreControl: string | undefined;
function changed() {
  if (viewer) return draw();
  const active = !!player?.active;
  if (!active) priorControl = restoreControl = undefined;
  // Track changes and decoder fallback can briefly replace the entire dock.
  if (player?.loading && document.activeElement?.closest('.dock'))
    restoreControl = (document.activeElement as HTMLElement).dataset.focus;
  if (active !== wasActive) {
    wasActive = active;
    sheet = '';

    if (active) reveal();
    else if (phase === 'online') {
      if (page().detail) pages.pop();
      void load();
    }
  }
  if (player?.countdown && !document.querySelector('.up-next')) {
    controls = true;
    fadingControls = false;
    sheet = '';
    return draw('play-next');
  }
  if (restoreControl && active && !player?.loading) {
    const id = restoreControl;
    restoreControl = undefined;
    return draw(id);
  }
  draw();
}
// The PC schedules from a heartbeat, but staging may take time. Recheck
// everything at tv-prepare, including for a manual desktop request.
function canUpdate() {
  return (
    !document.hidden &&
    phase === 'online' &&
    !busy &&
    !sheet &&
    !page().detail &&
    !player?.active &&
    !viewer &&
    !preparing &&
    cameraMenu < 0 &&
    Date.now() > updateUntil
  );
}
function idleLongEnough() {
  return Date.now() - lastInput > 90000;
}
function report() {
  if (player && phase === 'online') {
    const manualUpdateReady = canUpdate();
    link?.send({
      type: 'tv-state',
      revision: ++revision,
      state: viewer ? { ...player.status(), title: '', id: undefined, audio: [], subtitle: [] } : player.status(),
      idle: manualUpdateReady && idleLongEnough(),
      manualUpdateReady,
      version: __VERSION__
    });
  }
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
    else if (viewer) {
      if (m.action === 'stop') closeViewer();
      else if (m.action === 'toggle') await viewer.toggle();
      else if (m.action === 'next' || m.action === 'previous') viewer.step(m.action === 'next' ? 1 : -1);
      else throw Error('Close My Camera playback first.');
    } else if (m.action === 'play') await play(v, v.positionMs);
    else if (m.action === 'stop' && player.active) player.stop();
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
          await player.seekTo(+v);
          break;
        case 'skip':
          await player.seekTo(player.position + Number(v));
          break;
        case 'previous':
        case 'next':
          await player.step(m.action === 'previous');
          break;
        case 'loop':
          player.cycleLoop();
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
  sheet = '';
  tab = title;
  clearCameraSelection();
  const p = title === 'Mystery pick' ? (mystery ??= home()) : home();
  p.title = title;
  if (title !== 'Home' && title !== 'Mystery pick')
    p.filters = title === 'Search' ? { query } : { category: nav.indexOf(title) };
  pages = [p];
  void load();
}
function push(title: string, filters: Message, detail?: Message) {
  if (page().detail && detail) pages.pop();
  else remember();
  pages.push({ ...shelf(filters), title, detail, hero: detail, deck: deck(), key: ++view });
  void load();
}
function remember() {
  const el = document.activeElement as HTMLElement;
  if (el?.dataset.focus && !el.closest('nav,[data-modal],.dock')) page().focus = el.dataset.focus;
  const main = document.querySelector('main.library');
  if (main) page().scroll = main.scrollTop;
}
function restore() {
  draw(page().focus || (page().detail ? 'play' : tab === 'Mystery pick' ? 'draw' : 'first'));
  const main = document.querySelector('main.library');
  if (main && page().scroll != null && !document.activeElement?.closest('.hero')) main.scrollTop = page().scroll!;
}
function choose(e: Message) {
  if (e.level === 'queue') return push(e.title, { queue: e.id });
  if (e.placeholder || (!e.playable && !serial(e))) return toast('This video is unavailable on the PC.');
  if (page().detail && page().filters.parentId && e.level === 'episode') {
    page().hero =
      e.id === page().detail?.id
        ? { ...e, homeSection: page().detail?.homeSection, queue: page().detail?.queue }
        : e;
    page().focus = 'play';
    draw('play');
    return;
  }
  if (page().filters.queue && e.index != null) e = { ...e, queue: { id: page().filters.queue, index: e.index } };
  push(e.title, serial(e) ? { parentId: e.id } : { category: category(e) }, e);
}
function assignEpisode(p: Page) {
  const wanted = p.hero?.playable && p.hero.season === p.filters.season ? p.hero : undefined;
  p.hero =
    p.items.find((x) => x.id === wanted?.id) ||
    wanted ||
    p.items.find((x) => x.playable && !x.watched) ||
    p.items.find((x) => x.playable) ||
    p.detail;
  if (p.hero && p.hero.id === p.detail?.id)
    p.hero = { ...p.hero, homeSection: p.detail?.homeSection, queue: p.detail?.queue };
}
async function seasons(p: Page, id: number, owner: Link) {
  const list = shelf({ parentId: p.filters.parentId });
  do {
    await append(owner, list);
    if (loadId !== id) return;
  } while (more(list));
  p.title = list.location || p.title;
  if (list.items[0]?.level === 'episode') {
    Object.assign(p, list);
    assignEpisode(p);
    return;
  }
  p.seasons = list.items;
  const active =
    p.seasons.find((e) => e.season === (p.filters.season ?? p.detail?.season)) ||
    p.seasons.find((e) => !e.watched) ||
    p.seasons[0];
  if (!active) {
    p.next = 1;
    return;
  }
  p.filters.season = active.season;
  await append(owner, p);
  if (loadId !== id) return;
  assignEpisode(p);
}
async function switchSeason(item: Message) {
  const p = page();
  if (!p.seasons || busy) return;
  if (p.filters.season === item.season && !p.error)
    return focus(p.items.length ? 'episode0' : 'season' + item.season);
  const id = ++loadId;
  p.filters.season = item.season;
  p.hero = { ...p.detail, playable: false, positionMs: 0, homeSection: undefined };
  p.items = [];
  p.total = 0;
  p.next = 0;
  p.fetching = false;
  busy = true;
  draw('season' + item.season);
  const list = shelf({ ...p.filters });
  try {
    await append(link!, list);
    if (id !== loadId) return;
    Object.assign(p, list);
    assignEpisode(p);
  } catch (e) {
    if (id === loadId) p.error = err(e);
  }
  if (id === loadId) {
    busy = false;
    draw(p.items.length && document.activeElement?.closest('.seasons') ? 'episode0' : undefined);
  }
}
let searchTimer = 0;
function searchAsYouType(value: string) {
  const p = page(),
    query = value.trim();
  if (tab !== 'Search' || pages.length !== 1 || query === p.filters.query) return;
  // Invalidate in-flight pages on the keystroke, before the next request starts.
  const id = ++loadId;
  clearTimeout(searchTimer);
  Object.assign(p, shelf({ query }), { focus: 'query', scroll: 0, error: '', fetching: false });
  busy = !!query;
  draw();
  if (query)
    searchTimer = window.setTimeout(() => {
      if (id === loadId && page() === p && phase === 'online' && !player?.active) void load(true);
    }, 180);
}
async function load(liveSearch = false) {
  preparing = false;
  cameraMenu = -1;
  if (mystery) mystery.drawing = undefined;
  const id = ++loadId,
    p = page(),
    owner = link!;
  p.error = '';
  if (tab === 'Settings' || (tab === 'Search' && !p.filters.query && pages.length === 1)) {
    busy = false;
    draw(tab === 'Search' ? 'query' : 'autoplay');
    return;
  }
  if (!liveSearch && onRail()) (document.activeElement as HTMLElement).blur();
  busy = true;
  const targetCount = p.items.length;
  // A separate buffer keeps late appends from a prior visit out of this view.
  const fresh: Page = { ...p, ...shelf({ ...p.filters }), fetching: false };
  draw();
  try {
    if (tab === 'My Camera') {
      const items = await cameraFiles(
        owner,
        { folder: p.filters.folder, keep: [...picked.keys()] },
        () => id === loadId
      );
      if (!items) return;
      // The sort is shared across directories. Back must find the folder
      // again even if it moved out of the first batch or into slot zero.
      if (fresh.openedFolder) {
        const { id, slot } = fresh.openedFolder;
        const index = gridFolders(items, choices[gridSort]).findIndex((e) => e.id === id);
        fresh.focus = index > 0 ? 'file-' + id : 'first';
        if (index !== slot) fresh.scroll = undefined;
        if (index >= (fresh.cameraLimit || 60)) fresh.cameraLimit = Math.ceil((index + 1) / 60) * 60;
        fresh.openedFolder = undefined;
      }
      fresh.items = items;
      fresh.total = items.length;
      fresh.next = 1;
    } else if (tab === 'Queues' && pages.length === 1) {
      const m = await owner.ask('queues', {});
      fresh.items = m.queues.map((q: Message) => ({
        ...q,
        title: q.name,
        level: 'queue',
        caption: q.count + ' videos'
      }));
      fresh.total = fresh.items.length;
      fresh.next = 1;
    } else if (p.filters.parentId) await seasons(fresh, id, owner);
    else {
      do {
        await append(owner, fresh);
        if (id !== loadId) return;
      } while (more(fresh) && (fresh.filters.home || fresh.items.length < targetCount));
      if (p === mystery) {
        // A completed empty result belongs to its filters too. Only seed
        // the first visit, never substitute an unrelated Home suggestion.
        const prior = p.deck.pick;
        if (prior)
          p.deck.pick =
            fresh.items.find((x) => x.id === prior.id && x.level === prior.level && fits(x, p.deck)) || prior;
        else if (!p.deck.message)
          p.deck.pick = fresh.items.find((x) => x.homeSection === 'mystery') || fresh.items[0];
      }
    }
    if (id !== loadId) return;
    Object.assign(p, fresh, { refreshOnReturn: false });
  } catch (e) {
    if (id === loadId) p.error = err(e);
  }
  if (id !== loadId) return;
  busy = false;
  if (!liveSearch && !player?.active && !sheet && !onRail()) restore();
  else draw();
}
async function extend(p: Page) {
  if (page() !== p || busy || p.fetching || !more(p) || player?.active) return;
  const id = loadId;
  const buffer = shelf(p.filters);
  buffer.next = p.next;
  buffer.total = p.total;
  p.fetching = true;
  try {
    await append(link!, buffer);
    if (id !== loadId) return;
    p.items.push(...buffer.items);
    p.next = buffer.next;
    p.total = buffer.items.length ? buffer.total : p.items.length;
    p.error = '';
  } catch (e) {
    if (id === loadId) p.error = err(e);
  } finally {
    p.fetching = false;
  }
  if (id === loadId) draw();
}
async function reshuffle(field?: 'pool' | 'kind' | 'length') {
  const p = page(),
    d = { ...(p.drawing || p.deck), message: '' };
  if (field) d[field] = (d[field] + 1) % { pool: poolNames, kind: types, length: lengths }[field].length;
  p.drawing = d;
  const id = loadId;
  const current = () => p === page() && p.drawing === d && id === loadId;
  draw();
  try {
    const pick = await drawPick(link!, d, p.items, current);
    if (!current()) return;
    if (!pick) d.message = 'Try a different type or length.';
    else if (pick.id === d.pick?.id) d.message = 'Only one match for these filters.';
    d.pick = pick;
    p.deck = d;
  } catch (e) {
    // A failed request cannot validate the new filters against the old pick.
    if (current()) p.deck.message = err(e);
  } finally {
    if (current()) {
      p.drawing = undefined;
      draw();
    }
  }
}
function watchGroup() {
  return sheet === 'watch-season' ? 'season' : sheet === 'watch-series' ? 'series' : undefined;
}
function seasonLabel(season: number) {
  return season === 0 ? 'Specials' : season < 0 ? 'Other episodes' : 'Season ' + season;
}
const watchStatus = (watched: boolean) => (watched ? 'watched' : 'unwatched');
const pendingMarks = new Set<string>();
async function mark(e: Message, group?: 'season' | 'series') {
  const p = page(),
    owner = link!,
    parents = pages.slice(0, -1);
  const key = p.filters.parentId || e.id;
  if (pendingMarks.has(key)) return;
  // The selected file determines the action, even for a partially watched season or show.
  const watched = !e.watched;
  const level = group || (p.filters.parentId ? 'episode' : 'movie');
  const season = e.season ?? p.filters.season;
  pendingMarks.add(key);
  sheet = '';
  draw('watch');
  try {
    await owner.ask('mark-watched', { id: e.id, level, ...(group === 'season' && { season }), watched });
  } finally {
    pendingMarks.delete(key);
  }
  if (link !== owner) return;
  // Home, filtered shelves and series totals can change on the PC. Refresh
  // them when revisited, without reselecting a different episode here.
  for (const parent of parents) parent.refreshOnReturn = true;
  const result = mystery?.deck;
  const changesFile = (item: Message) => {
    if (item.id === e.id) return true;
    // Clearing a group leaves unfinished episodes at their first viewing position.
    if (!group || (!watched && !item.watched)) return false;
    return group === 'series' || (item.season ?? -1) === season;
  };
  const pick = result?.pick;
  // Clearing even one episode makes the series incomplete. Only a whole-show
  // mark guarantees completion without asking the PC about unloaded episodes.
  const affectsSeries = group === 'series' || !watched;
  if (
    result &&
    pick &&
    ((pick.playable && pick.id === e.id) ||
      (pick.id === p.filters.parentId && (pick.playable ? changesFile(pick) : affectsSeries)))
  ) {
    const updated = { ...pick, watched, positionMs: 0, homeSection: undefined };
    if (fits(updated, result)) result.pick = updated;
    else {
      result.pick = undefined;
      result.message = 'Watch status changed. Draw again for another match.';
    }
  }
  if (page() !== p) {
    const current = page();
    if (!player?.active && (parents.includes(current) || (current.filters.parentId || current.hero?.id) === key))
      void load();
    return;
  }
  // A series card can share an ID with its first episode.
  for (const item of [p.hero, p.detail, ...p.items]) {
    if (item?.playable && changesFile(item)) {
      item.watched = watched;
      item.positionMs = 0;
      if (item.homeSection === 'continue') item.homeSection = undefined;
    }
  }
  if (group || !watched) {
    for (const row of p.seasons || []) {
      if (group === 'series' || row.season === season) row.watched = watched;
    }
  }
  if (affectsSeries && p.detail?.level === 'series') p.detail.watched = watched;
  const active = (document.activeElement as HTMLElement)?.dataset.focus;
  const onAction = active === 'watch' || active === 'restart' || active === 'hide';
  const focusId = onAction && p.hero?.id === e.id ? 'watch' : undefined;
  if (group && !player?.active)
    toast(
      (group === 'series' ? 'Entire show' : seasonLabel(season)) + ' marked as ' + watchStatus(watched) + '.',
      focusId
    );
  else draw(focusId);
}
async function hideContinue(e: Message) {
  const p = page();
  await link!.ask('hide-continue', { id: e.id, hidden: true });
  if (p !== page()) return;
  if (p.detail) pages.pop();
  const pick = mystery?.deck.pick;
  if (pick && pick.id === e.id && pick.homeSection === 'continue') pick.homeSection = undefined;
  void load();
}
async function play(e: Message, position?: number) {
  if (!player) throw Error('No connection to the library.');
  remember();
  // A phone can request a movie while a gallery menu or recursive scan is open.
  // Invalidate the scan before the first await, even if the watch reply is delayed.
  if (tab === 'My Camera') {
    arrows.cancel();
    cancelSlides();
    if (cameraMenu >= 0) page().focus = pickerId(cameraMenu);
    cameraMenu = -1;
  }
  const saved = page().downloaded;
  await player.open(e, position, saved && saved.id === e.id ? { subtitleKey: saved.key } : {});
}
// Autoplay, Next and changing streams can start long after the input timer expired.
// Give visible controls a fresh timeout without showing them on every rebuffer.
video.addEventListener('playing', () => {
  if (controls && player?.active) reveal();
});
function reveal() {
  controls = true;
  fadingControls = false;
  clearTimeout(hideTimer);
  const canHide = () =>
    player?.active &&
    !player.paused &&
    !sheet &&
    !player.countdown &&
    !document.querySelector('.timeline.dragging');
  // Use the last 160 ms of the existing timeout for the exit. Any input
  // cancels it, including input that arrives during the fade.
  hideTimer = window.setTimeout(() => {
    if (!canHide()) return;
    fadingControls = true;
    draw();
    hideTimer = window.setTimeout(() => {
      fadingControls = false;
      if (canHide()) controls = false;
      draw();
    }, 160);
  }, 4640);
  draw();
}
let priorControl: string | undefined;
function leaveTimeline() {
  focus(priorControl || 'toggle');
  reveal();
}
function back() {
  if (viewer) return closeViewer();
  if (cameraGallery() && !onRail()) {
    if (cameraMenu >= 0) return menuFor(-1);
    if (cameraSettings) {
      cameraSettings = false;
      return draw('camera-settings');
    }
    if (selecting) {
      selecting = false;
      return draw('camera-select');
    }
  }
  if (finder) {
    if (finder.picking) return finder.chooseLanguage();
    sheet = finder.playing ? 'subtitle' : '';
    draw('find-subtitles');
    if (player?.active) reveal();
    return;
  }
  if (sheet) {
    const prior = sheet;
    sheet = watchGroup() ? 'watch' : '';
    draw(prior);
    if (player?.active) reveal();
    return;
  }
  if (player?.active) {
    if (document.activeElement?.matches('.timeline')) return leaveTimeline();
    player.stop();
    return;
  }
  if (phase === 'waiting') {
    reset();
    draw('address');
    return;
  }
  if (phase === 'setup' && pair) {
    address = pair.address;
    start();
    return;
  }
  if (phase === 'online') {
    if (onRail()) {
      if (tab === 'Home' && pages.length === 1 && window.tizen)
        window.tizen.application.getCurrentApplication().exit();
      else focus(page().focus || 'first');
      return;
    }
    if (pages.length > 1) {
      pages.pop();
      loadId++;
      busy = false;
      if (tab === 'My Camera' || page().refreshOnReturn) void load();
      else restore();
      return;
    }
    return openRail();
  }
  window.tizen?.application.getCurrentApplication().exit();
}
function input(key: string) {
  if (Date.now() < updateUntil) return;
  lastInput = Date.now();
  if (key === 'Back') return back();
  if (viewer) {
    if (key === 'Stop' || key === 'Up') return closeViewer();
    if (key === 'Rewind' || key === 'Forward') return run(viewer.seek(key === 'Forward' ? 10000 : -10000));
    if (key === 'Left' || key === 'Previous') return viewer.step(-1);
    if (key === 'Right' || key === 'Next') return viewer.step(1);
    if (
      key === 'Toggle' ||
      key === 'Down' ||
      key === 'OK' ||
      (key === 'Play' && !viewer.playing) ||
      (key === 'Pause' && viewer.playing)
    )
      return run(viewer.toggle());
    return viewer.reveal();
  }
  const description = document.activeElement as HTMLElement;
  if (finder && ['Left', 'Right', 'Down', 'Up', 'OK'].includes(key)) {
    if (key === 'OK') description.click();
    else finder.navigate(key, description);
    return;
  }
  if (cameraMenu >= 0 && cameraGallery()) {
    if (key === 'OK') description.click();
    else if (key === 'Left' || key === 'Right') {
      const next = cameraMenu + (key === 'Left' ? -1 : 1);
      if (cameraMenu !== gridSort && next !== gridSort && cameraOptions[next]) menuFor(next);
    } else if (key === 'Down' || key === 'Up') {
      const next = Number(description.dataset.value || choices[cameraMenu]) + (key === 'Up' ? -1 : 1);
      if (next > 0 && next < cameraOptions[cameraMenu].length) focus('slide-value-' + next);
    }
    return;
  }
  if (sheet === 'address') {
    if (key === 'Down' && description instanceof HTMLInputElement) return focus('address-back');
    if (key === 'Up') return focus('pc-draft');
  }
  if (onRail()) {
    if (key === 'Right') {
      const section = description.dataset.section!;
      if (section !== tab) return navigate(section);
      return focus(page().focus || 'first');
    }
    if (key === 'Left') return;
    if (key === 'Down' || key === 'Up') {
      const i = nav.indexOf(description.dataset.section!) + (key === 'Down' ? 1 : -1);
      if (nav[i]) focus('nav-' + nav[i]);
      return;
    }
  }
  if (description?.matches('input[name="query"]')) {
    if (key === 'Up') return openRail();
    if (key === 'Down') return focus(page().items.length ? 'first' : 'submit-query');
  }
  if (description?.dataset.focus === 'submit-query') {
    if (key === 'Up' || key === 'Left') return focus('query');
    if (key === 'Down' && page().items.length) return focus('first');
  }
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
    if (p.loading) {
      if (key === 'OK' && description.closest('.loading')) back();
      return;
    }
    if (!sheet) {
      if (description.matches('.timeline')) {
        if (key === 'Down' || key === 'OK') return leaveTimeline();
        if (key === 'Up') {
          if (p.countdown) focus('play-next');
          return;
        }
        // Phone remote key commands arrive as a single tap.
        if (key === 'Left' || key === 'Right') return p.seek(p.position + (key === 'Left' ? -10000 : 10000));
      }
      if (key === 'Up' && (!visible || description.closest('.transport'))) {
        priorControl = visible ? description.dataset.focus : undefined;
        return focus('timeline');
      }
      if (description.closest('.up-next') && key === 'Down') {
        priorControl = undefined;
        return focus('timeline');
      }
    }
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
  else if (['Left', 'Right', 'Up', 'Down'].includes(key)) {
    const grid = description.closest('.grid');
    if (
      key === 'Down' &&
      grid &&
      grid.lastElementChild &&
      grid.lastElementChild.getBoundingClientRect().top - description.getBoundingClientRect().top <
        window.innerHeight &&
      !page().error
    )
      void extend(page());
    move(key);
    if (
      key === 'Left' &&
      description === document.activeElement &&
      phase === 'online' &&
      !p?.active &&
      !sheet &&
      !onRail()
    )
      openRail();
  }
}
const arrows = arrowShortcuts(input);
window.addEventListener('blur', arrows.cancel);
document.addEventListener('keyup', (e) => arrows.release(keyNames[e.keyCode]));
document.addEventListener('keydown', (e) => {
  const key = viewer && e.keyCode === 32 ? 'Toggle' : keyNames[e.keyCode];
  if (!key) return;
  // Samsung's on-screen keyboard reports Done and Cancel separately from
  // Enter and Back. Keep arrow keys available for text editing.
  if (key === 'Done' || key === 'Cancel') {
    if (!(e.target instanceof HTMLInputElement)) return;
    e.preventDefault();
    if (e.repeat || Date.now() < updateUntil) return;
    lastInput = Date.now();
    if (finder && key === 'Cancel') return focus('sub-search');
    if (sheet === 'address' && key === 'Cancel') return back();
    const submit = e.target.form?.querySelector<HTMLButtonElement>('button[type="submit"]');
    if (key === 'Done' && (e.target.name === 'query' || e.target.name === 'subtitle-query')) submit?.click();
    else if (key === 'Done' && e.target.dataset.focus === 'address' && !pair) focus('tv-name');
    else submit?.focus();
    return;
  }
  if (e.target instanceof HTMLInputElement && ['OK', 'Left', 'Right'].includes(key)) return;
  e.preventDefault();
  const horizontal = key === 'Left' || key === 'Right';
  const upInLibrary = key === 'Up' && holdTop && !sheet && document.activeElement?.closest('main.library');
  // A jump can land on the Search input while the remote is still repeating Up.
  if (upInLibrary && e.repeat) return;
  // My Camera has its own labelled four-arrow controls. The gallery and
  // dropdowns need Select and Back even on a remote without dedicated keys.
  const inCamera = cameraGallery() && !onRail();
  if (viewer && e.repeat && (key === 'Down' || key === 'Up')) return;
  if (
    (horizontal && (holdActions || inCamera)) ||
    (key === 'Right' && document.activeElement?.closest('[data-hold-select]')) ||
    (upInLibrary && cameraMenu < 0 && !(e.target instanceof HTMLInputElement))
  ) {
    if (!e.repeat && Date.now() >= updateUntil) {
      lastInput = Date.now();
      arrows.press(key);
    }
    return;
  }
  arrows.cancel();
  if (
    !e.repeat ||
    (horizontal && !document.activeElement?.closest('.settings')) ||
    ['Up', 'Down', 'Rewind', 'Forward'].includes(key)
  )
    input(key);
});
document.addEventListener('pointerdown', (event) => {
  lastInput = Date.now();
  if (cameraMenu >= 0 && cameraGallery() && !(event.target as Element).closest('.slide-picker')) menuFor(-1);
  if (viewer) viewer.reveal();
  else if (player?.active) reveal();
});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    arrows.cancel();
    player?.progress();
    reset();
    draw();
  } else if (pair) {
    address = pair.address;
    start();
  } else draw();
});
window.addEventListener('pagehide', () => player?.progress());

function Poster({ item, wide = false, fallback }: { item: Message; wide?: boolean; fallback?: string }) {
  const [url, set] = useState('');
  const [attempt, retry] = useState(0);
  const artwork = attempt === 0 ? item.artwork : attempt === 1 ? fallback : undefined;
  const failed = () => {
    set('');
    if (wide) retry(attempt + 1);
  };
  const frame = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    set('');
    const owner = link;
    if (!artwork || !owner) return;
    const main = frame.current?.closest('main');
    // The PC caps the Home shelves. Keep artwork we have visited until we
    // leave Home, so a jump back doesn't fetch and decode each row again.
    const keep = main?.classList.contains('home');
    let pending: AbortController | undefined,
      src = '',
      observer: IntersectionObserver | undefined;
    const release = () => {
      pending?.abort();
      pending = undefined;
      if (src) URL.revokeObjectURL(src);
      src = '';
    };
    const loadImage = () => {
      if (pending) return;
      const request = (pending = new AbortController());
      owner.media
        .get('art/' + artwork + (wide ? '/1120' : '/360'), request.signal)
        .then((data) => {
          if (request.signal.aborted) return;
          src = URL.createObjectURL(new Blob([data], { type: 'image/jpeg' }));
          if (keep) observer?.disconnect();
          set(src);
        })
        .catch(() => {
          if (pending === request) {
            pending = undefined;
            failed();
          }
        });
    };
    // The single hero is always needed. Start it before the grid's
    // visibility checks and retain it while browsing the episodes.
    if (!wide && window.IntersectionObserver && frame.current) {
      // Keep poster memory bounded while scrolling a large catalog.
      observer = new IntersectionObserver(
        (entries) => {
          if (entries[entries.length - 1].isIntersecting) loadImage();
          else if (pending && !keep) {
            release();
            set('');
          }
        },
        { root: main, rootMargin: '65% 0px' }
      );
      observer.observe(frame.current);
    } else loadImage();
    return () => {
      observer?.disconnect();
      release();
    };
  }, [artwork, link, wide]);
  return (
    <span ref={frame} class="art" style={wide && url ? { '--poster': 'url(' + url + ')' } : undefined}>
      {url ? (
        <img
          src={url}
          alt=""
          onError={failed}
          onLoad={(ev) => {
            const img = ev.currentTarget;
            const landscape = img.naturalWidth > img.naturalHeight;
            img.classList.toggle('landscape', landscape);
            if (wide) {
              img.parentElement?.classList.toggle('portrait', !landscape);
              img.classList.add('ready');
            }
          }}
        />
      ) : !wide || !artwork ? (
        <b>{item.title.slice(0, 1)}</b>
      ) : null}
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
              <button type="button" onClick={back}>
                <Icon name="back" /> Back
              </button>
            )}
            {pair && (
              <button
                type="button"
                onClick={() => {
                  sheet = 'forget';
                  draw('cancelForget');
                }}
              >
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
              <Icon name="back" />
              Change address
            </button>
            {pair && window.tizen && (
              <button onClick={() => window.tizen?.application.getCurrentApplication().exit()}>Exit</button>
            )}
            {pair && (
              <button
                onClick={() => {
                  sheet = 'forget';
                  draw('cancelForget');
                }}
              >
                Forget PC
              </button>
            )}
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
      <span>BlackPearl</span>
    </div>
  );
}
function Navigation() {
  return (
    <nav aria-label="Library">
      <Brand />
      {nav.map((n) => (
        <button
          aria-current={tab === n ? 'page' : undefined}
          data-section={n}
          data-focus={'nav-' + n}
          key={n}
          onClick={() => navigate(n)}
        >
          <Icon name={n} />
          <span>{n}</span>
        </button>
      ))}
      <div class="host">
        <i />
        {pc}
      </div>
    </nav>
  );
}
function Meter({ item }: { item: Message }) {
  if (!item.positionMs) return null;
  const max = item.runtimeMinutes * 60000;
  return max > 0 ? (
    <span class="meter">
      <i style={{ width: Math.min(100, (item.positionMs * 100) / max) + '%' }} />
    </span>
  ) : (
    <small class="elapsed">{time(item.positionMs)}</small>
  );
}
function WatchState({ item }: { item: Message }) {
  const started = item.positionMs > 0;
  return (
    <span class={'watch-state ' + (item.watched ? 'finished' : started ? 'started' : 'new')}>
      <i aria-hidden="true" />
      {item.watched ? 'Watched' : started ? 'In progress' : 'Unwatched'}
    </span>
  );
}
function Tile({
  item: e,
  id,
  slot,
  episode = false
}: {
  item: Message;
  id: string;
  slot: number;
  episode?: boolean;
}) {
  const queue = e.level === 'queue',
    current = episode && page().hero?.id === e.id;
  const continuingShow = e.level === 'episode' && e.homeSection === 'continue' && e.title.includes(' · ');
  const [show, ...episodeTitle] = continuingShow ? e.title.split(' · ') : [];
  const title =
    episode && e.episode != null
      ? e.title
          .replace(/^Episode (\d+(?:–\d+)?) · /, '$1. ')
          .replace(/^(?!Episode |\d+(?:–\d+)?\. )/, e.episode + '. ')
      : continuingShow
        ? show
        : e.title;
  const meta = episode
    ? duration(e.runtimeMinutes)
    : continuingShow
      ? [episodeLabel(e), episodeTitle.join(' · ').replace(/^Episode \d+ · /, '')].filter(Boolean).join(' · ')
      : e.caption || formatMeta(e);
  return (
    <button
      data-focus={id}
      data-slot={slot}
      aria-current={current || undefined}
      class={'card' + (current ? ' current' : '') + (queue ? ' queue' : '')}
      onClick={() => choose(e)}
    >
      <span class="cover">
        {queue && !e.artwork ? <Icon name="Queues" /> : <Poster item={e} />}
        <Meter item={e} />
        {current && <span class="selection">Selected</span>}
      </span>
      <strong>{title}</strong>
      <span class="meta">
        {episode ? (
          <>
            <WatchState item={e} />
            {meta && '  ·  '}
          </>
        ) : (
          e.watched && <span class="seen">Watched · </span>
        )}
        {meta}
      </span>
    </button>
  );
}
function Cards({
  items,
  row = false,
  episodes = false,
  group = 'entry'
}: {
  items: Message[];
  row?: boolean;
  episodes?: boolean;
  group?: string;
}) {
  return (
    <div class={(row ? 'rail' : 'grid') + (episodes ? ' episodes' : '')}>
      {items.map((e, i) => (
        <Tile
          key={e.id + ':' + i}
          item={e}
          slot={i}
          episode={episodes}
          id={i === 0 && group === 'entry' ? 'first' : group + i}
        />
      ))}
    </div>
  );
}
function More({ p }: { p: Page }) {
  const anchor = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!anchor.current) return;
    if (!window.IntersectionObserver) return;
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting) void extend(p);
      },
      { root: anchor.current.closest('main'), rootMargin: '65% 0px' }
    );
    observer.observe(anchor.current);
    return () => observer.disconnect();
  }, [p, p.next, p.error]);
  if (p.error) return <button onClick={() => void extend(p)}>Retry · {p.error}</button>;
  return (
    <div class="more" ref={anchor} role="status">
      Loading more…
    </div>
  );
}
function Actions({ item: e, detail = false }: { item: Message; detail?: boolean }) {
  const from = e.positionMs >= 10000;
  const show = detail && !!page().filters.parentId;
  const saving = pendingMarks.has(page().filters.parentId || e.id);
  return (
    <div class="actions">
      {e.playable && (
        <button data-focus={detail ? 'play' : 'first'} class="primary" onClick={() => run(play(e))}>
          <Icon name="play" />
          {from ? 'Resume' : e.episode != null ? 'Play episode' : 'Play'}
        </button>
      )}
      {!detail && (
        <button data-focus={e.playable ? 'info' : 'first'} onClick={() => choose(e)}>
          <Icon name={serial(e) ? 'Shows' : 'info'} />
          {serial(e) ? 'Episodes' : 'Details'}
        </button>
      )}
      {detail && from && (
        <button data-focus="restart" onClick={() => run(play(e, 0))}>
          <Icon name="restart" />
          Start over
        </button>
      )}
      {detail && e.playable && (
        <button
          data-focus="watch"
          data-hold-select={show || undefined}
          aria-haspopup={show ? 'dialog' : undefined}
          aria-busy={saving}
          onClick={() => {
            if (saving) return;
            if (!show) return run(mark(e));
            sheet = 'watch';
            draw('watch-episode');
          }}
        >
          <Icon name={saving ? 'spinner' : e.watched ? 'restart' : 'check'} />
          Mark {watchStatus(!e.watched)}
        </button>
      )}
      {detail && e.playable && link?.subtitleLanguages && (
        <button
          class="round"
          data-focus="find-subtitles"
          aria-label="Download subtitles"
          title="Download subtitles"
          aria-haspopup="dialog"
          onClick={() => findSubtitles(e)}
        >
          <Icon name="subtitle" />
        </button>
      )}
      {e.homeSection === 'continue' && (
        <button
          class="round"
          title="Hide from Continue watching"
          aria-label="Hide from Continue watching"
          data-focus="hide"
          onClick={() => run(hideContinue(e))}
        >
          <Icon name="hide" />
        </button>
      )}
      {detail && (
        <button
          data-default={!e.playable || undefined}
          data-focus="return"
          class="round"
          aria-label="Back"
          onClick={back}
        >
          <Icon name="back" />
        </button>
      )}
    </div>
  );
}
function Hero({ item: e, detail = false }: { item: Message; detail?: boolean }) {
  const p = page(),
    show = detail && p.filters.parentId;
  // Continue watching may have opened on a different episode. Its still
  // isn't a valid fallback once another episode is selected.
  const parent = p.detail?.level !== 'episode' || p.detail.id === e.id ? p.detail : undefined;
  const cover = e.artwork ? e : parent || e;
  const fallback = cover.artwork !== parent?.artwork ? parent?.artwork : undefined;
  const parts = !show && e.level === 'episode' && e.homeSection === 'continue' ? e.title.split(' · ') : [e.title];
  const title = show ? p.title : parts[0];
  const left = e.runtimeMinutes ? Math.max(1, Math.ceil(e.runtimeMinutes - e.positionMs / 60000)) : 0;
  const facts =
    show || parts.length > 1
      ? [
          episodeLabel(e),
          parts.length > 1
            ? parts
                .slice(1)
                .join(' · ')
                .replace(/^Episode \d+ · /, '')
            : e.title === title
              ? ''
              : e.title.replace(/^Episode \d+ · /, ''),
          duration(e.runtimeMinutes)
        ]
          .filter(Boolean)
          .join('   ·   ')
      : detail
        ? [e.year, duration(e.runtimeMinutes)].filter(Boolean).join('   ·   ')
        : formatMeta(e);
  const description = e.overview || p.detail?.overview;
  const label = detail
    ? show
      ? 'Series'
      : e.kind === 'Movie'
        ? 'Film'
        : e.kind
    : e.homeSection === 'continue'
      ? 'Continue watching'
      : 'From your library';
  return (
    <div class="hero">
      <div class="backdrop">
        {/* A series opens before we know which episode to show. Hold the
            gradient until that selection resolves, then reveal one image. */}
        {show && busy ? (
          <span class="art" />
        ) : (
          <Poster key={cover.artwork} item={cover} wide fallback={fallback} />
        )}
      </div>
      <div class="story">
        <div class="eyebrow">
          <i />
          {label}
        </div>
        <h1 class={title.length > 30 ? 'long' : title.length > 18 ? 'medium' : ''}>{title}</h1>
        <div class="facts">
          {facts && <span>{facts}</span>}
          {detail && e.playable && <WatchState item={e} />}
        </div>
        {description && <p tabIndex={detail ? -1 : undefined}>{description}</p>}
        {e.positionMs > 0 && (
          <div class="resume">
            <Meter item={e} />
            {left > 0 && <span>{duration(left)} left</span>}
          </div>
        )}
        <Actions item={e} detail={detail} />
      </div>
    </div>
  );
}
function SeasonBar({ p }: { p: Page }) {
  const row = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const strip = row.current!;
    const tabs = Array.from(strip.querySelectorAll('button'));
    // Keep clipped tabs in the D-pad order so moving to one reveals it in full.
    function fitTabs() {
      const { left, right } = strip.getBoundingClientRect();
      const bounds = tabs.map((tab) => tab.getBoundingClientRect());
      bounds.forEach((b, i) => tabs[i].classList.toggle('partial', b.left < left || b.right > right));
    }
    fitTabs();
    strip.addEventListener('scroll', fitTabs);
    window.addEventListener('resize', fitTabs);
    return () => {
      strip.removeEventListener('scroll', fitTabs);
      window.removeEventListener('resize', fitTabs);
    };
  }, [p.seasons]);
  return (
    <div class="seasons">
      <h2>{p.title}</h2>
      <div class="season-scroll" ref={row}>
        {p.seasons?.map((s) => (
          <button
            key={s.season}
            data-focus={'season' + s.season}
            aria-pressed={p.filters.season === s.season}
            onClick={() => void switchSeason(s)}
          >
            {s.title}
          </button>
        ))}
      </div>
    </div>
  );
}
function Detail({ p }: { p: Page }) {
  const show = !!p.filters.parentId;
  const related = show ? p.items : p.items.filter((e) => e.id !== p.detail?.id);
  const hasMore = !!(related.length || p.seasons?.length || p.error || (!busy && more(p)));
  const heading = show ? 'Episodes' : 'More from your library';
  return (
    <>
      <div class="title-screen">
        <Hero item={p.hero!} detail />
        {hasMore ? (
          <button class="jump" data-jump tabIndex={-1} onClick={focusBelow}>
            {heading}
            <Icon name="down" />
          </button>
        ) : (
          show && <p class="no-episodes">{busy ? 'Loading episodes…' : 'No available episodes.'}</p>
        )}
      </div>
      {hasMore && (
        <section class="chapters" aria-label={heading}>
          {show ? <SeasonBar p={p} /> : <h2>{heading}</h2>}
          {busy ? (
            <p class="waiting">Loading…</p>
          ) : (
            <>
              {show && !related.length && !p.error && <p>No available episodes in this season.</p>}
              <Cards items={related} episodes={show} group={show ? 'episode' : 'related'} />
              {p.error && !p.items.length ? (
                <button onClick={() => void load()}>Retry · {p.error}</button>
              ) : (
                more(p) && <More p={p} />
              )}
            </>
          )}
        </section>
      )}
    </>
  );
}
function Mystery({ p }: { p: Page }) {
  const d = p.drawing || p.deck,
    e = d.pick;
  return (
    <div class={'mystery' + (p.drawing ? ' drawing' : '')}>
      <div class="mystery-copy">
        <div class="eyebrow">
          <Icon name="Mystery pick" />
          Mystery pick
        </div>
        <div class="filters">
          {(
            [
              ['pool', poolNames],
              ['kind', types],
              ['length', lengths]
            ] as const
          ).map(([field, choices]) => (
            <button data-focus={field} onClick={() => void reshuffle(field)}>
              {choices[d[field]]}
              <Icon name="right" />
            </button>
          ))}
        </div>
        <div class="pick-caption" key={e?.id}>
          <h1>{e?.title || 'Nothing matches'}</h1>
          <div class="facts">
            {d.message ||
              (e &&
                [formatMeta(e), e.watched ? 'Watched' : e.positionMs ? 'In progress' : '']
                  .filter(Boolean)
                  .join('  ·  '))}
          </div>
          <p>{e?.overview}</p>
        </div>
        <div class="actions">
          <button class="primary" data-focus="draw" onClick={() => void reshuffle()}>
            <Icon name="shuffle" />
            {p.drawing ? 'Drawing…' : 'Draw again'}
          </button>
          {e?.playable && (
            <button data-focus="pickPlay" onClick={() => run(play(e))}>
              <Icon name="play" />
              {e.positionMs ? 'Resume' : 'Play'}
            </button>
          )}
          {e && (
            <button data-focus="pickDetails" onClick={() => choose(e)}>
              <Icon name="info" />
              {serial(e) ? 'Episodes' : 'Details'}
            </button>
          )}
        </div>
      </div>
      <div class="fan">
        {e ? (
          <button class="pick" data-focus="pick" key={e.id} onClick={() => choose(e)} aria-label={e.title}>
            <Poster item={e} />
          </button>
        ) : (
          <Icon name="Mystery pick" />
        )}
      </div>
    </div>
  );
}
function homeRows(p: Page) {
  const group = (id: string) => p.items.filter((e) => e.homeSection === id);
  const continuing = group('continue'),
    unseen = group('unwatched'),
    suggestions = group('suggestions');
  const hero = continuing.shift() || suggestions.shift() || unseen.shift() || p.items[0];
  return { continuing, unseen, suggestions, hero };
}
function Home({ p }: { p: Page }) {
  const { continuing, unseen, suggestions, hero } = homeRows(p);
  return (
    <>
      <Hero item={hero} />
      {continuing.length > 0 && (
        <section>
          <h2>Keep watching</h2>
          <Cards items={continuing} group="continue" row />
        </section>
      )}
      <section>
        <h2>Unwatched</h2>
        {unseen.length ? (
          <div class="rail">
            {unseen.slice(0, 5).map((item, i) => (
              <Tile item={item} id={'unseen' + i} key={item.id} slot={i} />
            ))}
            <button
              class="card view-all"
              data-focus="unwatched"
              onClick={() => push('Unwatched', { unwatched: true })}
            >
              <span class="cover">
                {unseen[5] && <Poster item={unseen[5]} />}
                <span class="browse-all">
                  <Icon name="right" />
                  View all
                </span>
              </span>
              <strong>Unwatched</strong>
              <span class="meta">Full collection</span>
            </button>
          </div>
        ) : (
          <p>You’re all caught up.</p>
        )}
      </section>
      {['Movie', 'Show', 'Anime'].map((kind, i) => {
        const items = suggestions.filter((e) => e.kind === kind);
        return items.length ? (
          <section key={kind}>
            <h2>{['Films to try', 'Shows to try', 'Anime to try'][i]}</h2>
            <Cards items={items} row group={kind} />
          </section>
        ) : null;
      })}
    </>
  );
}
function WatchMenu({ item }: { item: Message }) {
  const group = watchGroup();
  const target = watchStatus(!item.watched);
  const season = item.season ?? page().filters.season;
  const label = seasonLabel(season);
  function confirm(scope: 'season' | 'series') {
    sheet = 'watch-' + scope;
    draw('watch-cancel');
  }
  return (
    <div
      class="veil watch-veil"
      onMouseDown={(event) => {
        if (!(event.target as Element).closest('button')) event.preventDefault();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) back();
      }}
    >
      <div
        class="confirm watch-menu"
        data-modal
        data-hold-select
        role="dialog"
        aria-modal="true"
        aria-labelledby="watch-title"
      >
        {group ? (
          <>
            <h2 id="watch-title">
              Mark {group === 'season' ? label : 'the entire show'} as {target}?
            </h2>
            <button data-focus="watch-cancel" data-default onClick={back}>
              <Icon name="back" /> Cancel
            </button>
            <button data-focus="watch-confirm" onClick={() => run(mark(item, group))}>
              <Icon name={item.watched ? 'restart' : 'check'} /> Mark {target}
            </button>
          </>
        ) : (
          <>
            <header>
              <h2 id="watch-title">Mark as {target}</h2>
              <button class="round" data-focus="watch-close" aria-label="Close" onClick={back}>
                <Icon name="close" />
              </button>
            </header>
            <button data-focus="watch-episode" data-default onClick={() => run(mark(item))}>
              <Icon name="Shows" /> This episode
            </button>
            {season != null && (
              <button data-focus="watch-season" onClick={() => confirm('season')}>
                <Icon name="season" /> {label}
              </button>
            )}
            <button data-focus="watch-series" onClick={() => confirm('series')}>
              <Icon name="series" /> Entire show
            </button>
          </>
        )}
      </div>
    </div>
  );
}
function ConfirmForget() {
  return (
    <div class="veil">
      <div class="confirm" data-modal role="dialog" aria-label="Forget PC">
        <h2>Forget this PC?</h2>
        <p>You’ll need a new pairing code to reconnect this TV.</p>
        <button data-focus="cancelForget" onClick={back}>
          Cancel
        </button>
        <button onClick={forget}>Forget PC</button>
      </div>
    </div>
  );
}
function Themes() {
  return (
    <section class="themes" aria-label="Themes">
      <h2>Themes</h2>
      <div class="palettes">
        {themes.map((t) => (
          <button
            key={t}
            data-theme={t}
            data-focus={'theme-' + t}
            aria-pressed={theme === t}
            onClick={() => {
              theme = t;
              document.documentElement.dataset.theme = t;
              preferences();
            }}
          >
            <i aria-hidden="true" />
            {t}
            {theme === t && <span>Active</span>}
          </button>
        ))}
      </div>
    </section>
  );
}
function ChangeAddress() {
  const [error, setError] = useState('');
  return (
    <div class="veil" data-modal role="dialog" aria-modal="true" aria-label="Change PC address">
      <form
        class="confirm edit-address"
        onSubmit={(e) => {
          e.preventDefault();
          let target: string;
          try {
            target = addressOf(String(new FormData(e.currentTarget).get('address')));
          } catch (error) {
            setError(err(error));
            focus('pc-draft');
            return;
          }
          reset();
          address = target;
          start();
        }}
      >
        <h2>Change PC address</h2>
        <p>Enter the address shown under Samsung TV in BlackPearl on your PC.</p>
        <label>
          PC address
          <input
            name="address"
            data-focus="pc-draft"
            defaultValue={address}
            placeholder="IPv4 address and port"
            aria-invalid={!!error}
            onInput={() => setError('')}
          />
        </label>
        {error && <p role="alert">{error}</p>}
        <div>
          <button type="button" data-focus="address-back" onClick={back}>
            <Icon name="back" /> Back to Settings
          </button>
          <button type="submit" class="primary">
            Reconnect
          </button>
        </div>
      </form>
    </div>
  );
}
function Controls() {
  return (
    <section class="shortcuts" aria-label="Controls">
      <h2>Controls</h2>
      <button
        data-focus="hold-actions"
        role="switch"
        aria-checked={holdActions}
        aria-label="Hold Left for Back and Right for Select"
        onClick={() => {
          holdActions = !holdActions;
          preferences();
        }}
      >
        <span>
          Back and Select<strong>{holdActions ? 'On' : 'Off'}</strong>
        </span>
        <small>
          Hold{' '}
          <kbd>
            <Icon name="back" />
          </kbd>{' '}
          to go back
        </small>
        <small>
          Hold{' '}
          <kbd class="key-right">
            <Icon name="back" />
          </kbd>{' '}
          to select
        </small>
      </button>
      <button
        data-focus="hold-top"
        role="switch"
        aria-checked={holdTop}
        aria-label="Hold Up to jump to the top"
        onClick={() => {
          holdTop = !holdTop;
          preferences();
        }}
      >
        <span>
          Jump to top<strong>{holdTop ? 'On' : 'Off'}</strong>
        </span>
        <small>
          Tap{' '}
          <kbd class="key-up">
            <Icon name="back" />
          </kbd>{' '}
          to move up one row
        </small>
        <small>
          Hold{' '}
          <kbd class="key-up">
            <Icon name="back" />
          </kbd>{' '}
          to jump to the top
        </small>
      </button>
    </section>
  );
}
function Settings() {
  return (
    <div class="settings">
      <h1>Settings</h1>
      <div class="columns">
        <section>
          <h2>Playback</h2>
          <button
            data-focus="autoplay"
            onClick={() => {
              autoplay = !autoplay;
              preferences();
            }}
          >
            <Icon name="next" />
            Play next automatically<strong>{autoplay ? 'On' : 'Off'}</strong>
          </button>
          <button
            data-focus="size"
            onClick={() => {
              subtitleSize = (subtitleSize + 1) % 3;
              preferences();
            }}
          >
            <Icon name="subtitle" />
            Subtitle size<strong>{['Small', 'Medium', 'Large'][subtitleSize]}</strong>
          </button>
          <div class={'sample size' + subtitleSize}>A preview of your subtitles.</div>
        </section>
        <section>
          <h2>This TV</h2>
          <div class="connection">
            <Icon name="pc" />
            <div>
              <strong>{pc}</strong>
              <span>
                <i />
                Connected · {address}
              </span>
            </div>
          </div>
          <button
            data-focus="address"
            onClick={() => {
              sheet = 'address';
              draw('pc-draft');
            }}
          >
            Change address
            <Icon name="right" />
          </button>
          <button
            data-focus="remote"
            onClick={() => {
              sheet = 'remote';
              draw('close');
            }}
          >
            Phone remote
            <Icon name="right" />
          </button>
          <button
            data-focus="about"
            onClick={() => {
              sheet = 'about';
              draw('close');
            }}
          >
            About this TV
            <Icon name="right" />
          </button>
          <button
            data-focus="forget"
            onClick={() => {
              sheet = 'forget';
              draw('cancelForget');
            }}
          >
            Forget PC
            <Icon name="right" />
          </button>
        </section>
        <Controls />
      </div>
      <Themes />
      {(sheet === 'about' || sheet === 'remote') && (
        <div class="veil">
          <div class="confirm" data-modal role="dialog">
            {sheet === 'about' ? (
              <>
                <h2>{name}</h2>
                <p>BlackPearl TV {__VERSION__}</p>
                <p class="diagnostics">{navigator.userAgent}</p>
              </>
            ) : (
              <>
                <h2>Phone remote</h2>
                <p>
                  On the PC, allow TV control for your phone in Paired devices. In BlackPearl Mobile, open Play on
                  and choose {name}.
                </p>
              </>
            )}
            <button data-focus="close" onClick={back}>
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
function Browse({ p }: { p: Page }) {
  const search = tab === 'Search' && pages.length === 1;
  return (
    <>
      {!p.filters.home && (
        <div class="heading title">
          {pages.length > 1 && (
            <button class="round" aria-label="Back" onClick={back}>
              <Icon name="back" />
            </button>
          )}
          {search ? (
            <form
              onSubmit={(ev) => {
                ev.preventDefault();
                navigate('Search', String(new FormData(ev.currentTarget).get('query')).trim());
              }}
            >
              <input
                data-focus="query"
                onInput={(ev) => {
                  if (!ev.isComposing) searchAsYouType(ev.currentTarget.value);
                }}
                onCompositionEnd={(ev) => searchAsYouType(ev.currentTarget.value)}
                name="query"
                maxLength={100}
                aria-label="Search"
                placeholder="Search your library"
                defaultValue={p.filters.query}
              />
              <button data-focus="submit-query" type="submit">
                <Icon name="Search" />
                Search
              </button>
            </form>
          ) : (
            <h1>{p.title}</h1>
          )}
          {p.total > 0 && (
            <span class="count">
              {p.total} {p.total === 1 ? 'title' : 'titles'}
            </span>
          )}
        </div>
      )}
      {busy ? (
        <p role="status">{search ? 'Searching…' : 'Loading the library…'}</p>
      ) : p.error && !p.items.length ? (
        <>
          <p>{p.error}</p>
          <button onClick={() => void load()}>Retry</button>
        </>
      ) : p.filters.home && tab === 'Mystery pick' ? (
        <div class="draw-page">
          <Mystery p={p} />
        </div>
      ) : !p.items.length ? (
        <p>
          {search
            ? !p.filters.query
              ? 'Type a title here or search from your phone.'
              : 'No matching titles. Try a different search.'
            : 'No titles here yet.'}
        </p>
      ) : p.filters.home ? (
        <Home p={p} />
      ) : (
        <>
          <Cards items={p.items} />
          {more(p) && <More p={p} />}
        </>
      )}
    </>
  );
}
function pickerId(i: number) {
  return i === gridSort ? 'camera-sort' : 'slide-' + i;
}
function menuFor(index: number) {
  const previous = cameraMenu;
  cameraMenu = index;
  draw(index < 0 ? pickerId(previous) : 'slide-value-' + choices[index]);
}
function cancelSlides() {
  if (!preparing) return;
  loadId++;
  preparing = false;
}
function pickFolder(id: string, title: string) {
  cancelSlides();
  if (picked.has(id)) picked.delete(id);
  else picked.set(id, title);
  draw();
}
function cameraRoots(): string[] {
  const p = page();
  return p.filters.folder ? [p.filters.folder] : p.items.filter((e) => e.level === 'folder').map((e) => e.id);
}
async function startSlides() {
  if (!link || !cameraGallery() || busy || preparing) return;
  if (!link.cameraFolders) return openViewer();
  const folders = picked.size ? [...picked.keys()] : cameraRoots();
  const id = ++loadId;
  preparing = true;
  draw();
  try {
    const files = await cameraFiles(link, { folders }, () => id === loadId);
    if (!files || id !== loadId || !cameraGallery()) return;
    if (!files.length) return toast('No photos or videos found in these folders or their subfolders.');
    openViewer(undefined, files);
  } catch (e) {
    if (id === loadId) toast(err(e));
  } finally {
    if (id === loadId) {
      preparing = false;
      draw();
    }
  }
}
function openViewer(selected?: Message, files = page().items) {
  if (!link || !player || !cameraGallery()) return;
  remember();
  cameraMenu = -1;
  if (selected) cancelSlides();
  viewer = new CameraShow(
    files,
    selected,
    link,
    player,
    video,
    draw,
    closeViewer,
    suppress,
    selected && link.cameraFolders ? cameraRoots() : undefined,
    selected && !link.cameraFolders ? page().items : undefined
  );
  void viewer.show();
}
function closeViewer(restoreGrid = true) {
  if (!viewer) return;
  viewer.close();
  viewer = undefined;
  if (restoreGrid) restore();
}
function CameraPicker({ i }: { i: number }) {
  const values = cameraOptions[i];
  return (
    <div class="slide-picker">
      <button
        data-focus={pickerId(i)}
        aria-expanded={cameraMenu === i}
        aria-haspopup="listbox"
        onClick={() => menuFor(cameraMenu === i ? -1 : i)}
      >
        {values[0]} <strong>{values[choices[i]]}</strong>
        <Icon name="down" />
      </button>
      {cameraMenu === i && (
        <div class="slide-menu" role="listbox" aria-label={values[0]} data-modal>
          {values.slice(1).map((value, j) => (
            <button
              key={value}
              role="option"
              aria-selected={choices[i] === j + 1}
              data-focus={'slide-value-' + (j + 1)}
              data-value={j + 1}
              onClick={() => {
                chooseOption(i, j + 1);
                menuFor(-1);
                if (i === gridSort) remember();
              }}
            >
              {value}
              {choices[i] === j + 1 && <Icon name="check" />}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
// Some TVs suppress native scrollbars. Mirror the gallery scroll position
// without adding a focus stop between the grid and Show more.
function CameraScrollbar() {
  const track = useRef<HTMLDivElement>(null);
  const grab = useRef<number | null>(null);
  useLayoutEffect(() => {
    const bar = track.current!;
    const main = bar.closest('main')!;
    const thumb = bar.firstElementChild as HTMLElement;
    const sync = () => {
      const max = main.scrollHeight - main.clientHeight;
      bar.hidden = max <= 0;
      if (bar.hidden) return;
      const height = Math.max(0.065, main.clientHeight / main.scrollHeight);
      thumb.style.height = height * 100 + '%';
      thumb.style.top = (1 - height) * (main.scrollTop / max) * 100 + '%';
    };
    sync();
    main.addEventListener('scroll', sync);
    const resize = window.ResizeObserver && new ResizeObserver(sync);
    resize?.observe(main);
    for (const child of main.children) if (child !== bar) resize?.observe(child);
    return () => {
      main.removeEventListener('scroll', sync);
      resize?.disconnect();
    };
  });

  // An arrow after a drag should continue from the newly revealed rows.
  function focusVisibleTile(main: HTMLElement) {
    const prior = document.activeElement;
    if (prior && main.contains(prior) && !prior.closest('.slide-menu')) {
      const rect = prior.getBoundingClientRect();
      if (rect.top >= 0 && rect.bottom <= main.clientHeight) return;
    }
    for (const tile of main.querySelectorAll<HTMLElement>('.camera-grid .card')) {
      const rect = tile.getBoundingClientRect();
      if (rect.top >= 0 && rect.bottom <= main.clientHeight) {
        tile.focus({ preventScroll: true });
        break;
      }
    }
  }

  function beginScroll(main: HTMLElement) {
    if (cameraMenu >= 0) {
      // Dismiss before the document pointer handler can scroll back to
      // the picker. Keep focus in the grid when the menu disappears.
      focusVisibleTile(main);
      cameraMenu = -1;
      draw();
    }
  }

  return (
    <div
      ref={track}
      class="camera-scroll"
      aria-hidden="true"
      onWheel={(e) => {
        // Fixed overlays don't inherit wheel scrolling from the gallery.
        e.preventDefault();
        const main = e.currentTarget.closest('main')!;
        beginScroll(main);
        const step =
          e.deltaMode === WheelEvent.DOM_DELTA_PAGE
            ? main.clientHeight
            : e.deltaMode === WheelEvent.DOM_DELTA_LINE
              ? main.clientHeight / 24
              : 1;
        main.scrollTop += e.deltaY * step;
        focusVisibleTile(main);
      }}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        const bar = e.currentTarget;
        const main = bar.closest('main')!;
        const thumb = bar.firstElementChild!.getBoundingClientRect();
        beginScroll(main);
        bar.setPointerCapture(e.pointerId);
        if (e.clientY < thumb.top || e.clientY > thumb.bottom) {
          main.scrollTop += (e.clientY < thumb.top ? -1 : 1) * main.clientHeight;
        } else {
          grab.current = (e.clientY - thumb.top) / thumb.height;
        }
      }}
      onPointerMove={(e) => {
        if (grab.current == null || !e.currentTarget.hasPointerCapture(e.pointerId)) return;
        const bar = e.currentTarget;
        const main = bar.closest('main')!;
        const height = bar.firstElementChild!.getBoundingClientRect().height;
        const box = bar.getBoundingClientRect();
        const fraction = (e.clientY - box.top - height * grab.current) / (box.height - height);
        main.scrollTop = fraction * (main.scrollHeight - main.clientHeight);
      }}
      onLostPointerCapture={(e) => {
        grab.current = null;
        focusVisibleTile(e.currentTarget.closest('main')!);
      }}
    >
      <i />
    </div>
  );
}

function Camera({ p }: { p: Page }) {
  const sort = choices[gridSort];
  const items = useMemo(() => gridItems(p.items, sort), [p.items, sort]);
  const limit = p.cameraLimit || 60;
  const grid = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (grid.current && link) return watchCameraGrid(link, grid.current, items);
  }, [items, link, busy]);
  const media = picked.size > 0 || p.items.some((e) => link?.cameraFolders || e.level !== 'folder');
  return (
    <>
      <div class="heading title camera-heading">
        {pages.length > 1 && (
          <button class="round" data-focus="camera-up" aria-label="Back" onClick={back}>
            <Icon name="back" />
          </button>
        )}
        <h1 class="camera-title">{p.title}</h1>
        <CameraPicker i={gridSort} />
        <button
          data-focus="camera-refresh"
          aria-label="Refresh"
          onClick={() => {
            // A previous tile may have moved or disappeared. Keep the remote
            // on the control that requested this refresh.
            p.focus = 'camera-refresh';
            p.scroll = 0;
            p.openedFolder = undefined;
            void load();
          }}
        >
          <Icon name="restart" />
        </button>
        {link?.cameraFolders && (
          <button
            data-focus="camera-select"
            aria-pressed={selecting}
            onClick={() => {
              selecting = !selecting;
              draw(selecting && items[0]?.level === 'folder' ? 'first' : 'camera-select');
            }}
          >
            <Icon name={selecting ? 'check' : 'folder'} />
            {selecting ? 'Done' : 'Select folders'}
          </button>
        )}
        <button
          data-focus="camera-settings"
          aria-expanded={cameraSettings}
          onClick={() => {
            cameraSettings = !cameraSettings;
            draw(cameraSettings ? 'slide-0' : 'camera-settings');
          }}
        >
          <Icon name="Settings" /> Slideshow settings
        </button>
        {media && !busy && (
          <button class="primary" data-focus="camera-start" onClick={() => void startSlides()}>
            <Icon name="play" /> {preparing ? 'Loading…' : 'Slideshow'}
          </button>
        )}
      </div>
      {cameraSettings && (
        <div class="slide-options">
          {cameraOptions.slice(0, gridSort).map((_, i) => (
            <CameraPicker key={i} i={i} />
          ))}
        </div>
      )}
      {((selecting && p.filters.folder) || picked.size > 0) && (
        <div class="camera-selection">
          {picked.size > 0 && (
            <span>
              <strong>{picked.size} selected</strong>　{[...picked.values()].join(' · ')}
            </span>
          )}
          {selecting && p.filters.folder && (
            <button
              data-focus="camera-here"
              aria-pressed={picked.has(p.filters.folder)}
              onClick={() => pickFolder(p.filters.folder, p.title)}
            >
              {picked.has(p.filters.folder) ? (
                <>
                  <Icon name="check" /> This folder
                </>
              ) : (
                'Add this folder'
              )}
            </button>
          )}
          {picked.size > 0 && (
            <button
              data-focus="camera-clear"
              onClick={() => {
                cancelSlides();
                picked.clear();
                draw('camera-select');
              }}
            >
              Clear all
            </button>
          )}
        </div>
      )}
      {busy ? (
        <p>Opening folder…</p>
      ) : p.error ? (
        <p>{p.error}</p>
      ) : !p.items.length ? (
        <p>
          {pages.length === 1
            ? 'Add a camera folder in Settings → Folders on the PC.'
            : 'No photos, videos or folders here.'}
        </p>
      ) : (
        <>
          <div class="grid camera-grid" ref={grid}>
            {items.slice(0, limit).map((e, i) => (
              <button
                key={e.id}
                class="card"
                aria-pressed={e.level === 'folder' && selecting ? picked.has(e.id) : undefined}
                data-slot={i}
                data-focus={i ? 'file-' + e.id : 'first'}
                onClick={() => {
                  if (e.level === 'folder') {
                    if (selecting) return pickFolder(e.id, e.title);
                    cameraSettings = false;
                    p.openedFolder = { id: e.id, slot: i };
                    push(e.title, { folder: e.id });
                  } else openViewer(e, items);
                }}
              >
                <span class="cover">
                  {e.level === 'folder' ? (
                    <span class="camera-folder">
                      <Icon name="folder" />
                      {(selecting || picked.has(e.id)) && (
                        <span class={'folder-check' + (picked.has(e.id) ? ' picked' : '')}>
                          {picked.has(e.id) && <Icon name="check" />}
                        </span>
                      )}
                    </span>
                  ) : (
                    <span class="art">
                      <img alt="" />
                      <b>{e.title.slice(0, 1)}</b>
                    </span>
                  )}
                  {e.level === 'video' && (
                    <span class="elapsed">
                      <Icon name="play" />
                    </span>
                  )}
                </span>
                <strong>{e.title}</strong>
              </button>
            ))}
          </div>
          {limit < p.items.length && (
            <button
              data-focus="camera-more"
              onClick={() => {
                p.cameraLimit = limit + 60;
                draw('file-' + items[limit].id);
              }}
            >
              Show more
            </button>
          )}
          <CameraScrollbar />
        </>
      )}
    </>
  );
}
function CameraViewer({ show }: { show: CameraShow }) {
  const action = (key: string, label: string) => (
    <button
      aria-keyshortcuts={'Arrow' + key}
      class={show.feedback === key ? 'pressed' : ''}
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => input(key)}
    >
      <kbd aria-hidden="true" class={'arrow-' + key}>
        <Icon name="back" />
      </kbd>
      {label}
    </button>
  );
  return (
    <div class="camera-viewer" onMouseMove={() => show.reveal()}>
      {show.error ? (
        <p>{show.error}</p>
      ) : show.url ? (
        <img
          key={show.url}
          class={show.transition}
          src={show.url}
          alt={show.imageTitle}
          onAnimationEnd={() => show.finishTransition()}
        />
      ) : (
        !show.ready && !show.holdingFrame && <p>Opening…</p>
      )}
      {show.visible && (
        <div class="camera-controls">
          {action('Up', 'Back')}
          <strong>
            {show.index + 1} / {show.files.length}　{show.current.title}
          </strong>
          {action('Left', 'Previous')}
          {action(
            'Down',
            show.preparing
              ? 'Loading…'
              : show.playing
                ? 'Pause'
                : show.auto || show.current.level === 'video'
                  ? 'Play'
                  : 'Slideshow'
          )}
          {action('Right', 'Next')}
        </div>
      )}
    </div>
  );
}

function Library() {
  const p = page();
  return (
    <>
      <Navigation />
      <main
        class={
          'library' +
          (p.detail
            ? ' detail'
            : p.filters.home && tab === 'Home'
              ? ' home'
              : tab === 'My Camera'
                ? ' gallery'
                : '')
        }
        key={p.key}
      >
        {p.detail ? (
          <Detail p={p} />
        ) : tab === 'Settings' ? (
          <Settings />
        ) : tab === 'My Camera' ? (
          <Camera p={p} />
        ) : (
          <Browse p={p} />
        )}
      </main>
    </>
  );
}

function UpNext({ p }: { p: Player }) {
  const next = p.next;
  if (!next) return null;
  // The PC includes the episode number in both the queue title and detail.
  const detail = next.detail?.replace(/^Season \d+ · Episode \d+(?:–\d+)?(?: · |$)/, '');
  return (
    <div class="up-next" role="group" aria-label="Up next">
      <div>
        <span class="eyebrow">
          <i />
          Up next in {p.countdown}s
        </span>
        <h2>{next.title}</h2>
        {detail && <p>{detail}</p>}
      </div>
      <button data-focus="play-next" onClick={() => run(p.step(false))}>
        <Icon name="play" />
        Play now
      </button>
      <button onClick={() => p.stop()}>Cancel</button>
      <span class="countdown" style={{ transform: 'scaleX(' + p.countdown / nextDelaySeconds + ')' }} />
    </div>
  );
}

function TrackLabel({ name, detail, id }: { name: string; detail: string; id?: string }) {
  return (
    <span class="track-label" id={id}>
      <span>{name}</span>
      {detail && <span class="track-detail">{detail}</span>}
    </span>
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
  const names: Record<string, string> = { audio: 'Audio', subtitle: 'Subtitles', quality: 'Quality' };
  const options: Message[] =
    sheet === 'quality'
      ? [
          ...(p.requestedQuality ? [{ index: 'auto', title: 'Auto' }] : []),
          ...s.qualities
            .filter((x: string) => x !== 'original' && x !== 'auto')
            .map((x: string) => ({ index: x, title: x }))
        ]
      : [...(sheet === 'subtitle' ? [{ index: -1, title: 'Off' }] : []), ...(s[sheet + 'Tracks'] || [])];
  const active = sheet === 'quality' ? (p.requestedQuality ?? s.quality) : (s[sheet + 'Track'] ?? -1);
  const show = (k: string) => {
    sheet = sheet === k ? '' : k;
    draw(sheet ? 'option' : k);
    reveal();
  };
  return (
    <>
      {!p.countdown &&
        Array.from(p.captions, ([row, lines]) => (
          <div
            key={row}
            class={
              'captions ' + row + ' size' + subtitleSize + (controls ? ' raised' : '') + (sheet ? ' choosing' : '')
            }
          >
            {lines.map(({ side, text }) => (
              <div class={'caption ' + side}>{text}</div>
            ))}
          </div>
        ))}
      {controls && (
        <div class={fadingControls && !p.countdown ? 'dock leaving' : 'dock'}>
          {p.countdown > 0 && <UpNext p={p} />}
          <Timeline key={s.streamId} p={p} reveal={reveal} />
          <div class="transport">
            <button
              class="round"
              data-focus="previous"
              disabled={!s.previous}
              aria-label="Previous"
              onClick={() => run(p.step(true))}
            >
              <Icon name="previous" />
            </button>
            <button
              class="round skip"
              data-focus="rewind"
              aria-label="Back 10 seconds"
              onClick={() => p.seek(p.position - 10000)}
            >
              <Icon name="restart" />
              <span>10</span>
            </button>
            <button
              class="round toggle"
              aria-label={p.paused ? 'Play' : 'Pause'}
              data-default
              data-focus="toggle"
              onClick={() => run(p.toggle())}
            >
              <Icon name={p.paused ? 'play' : 'pause'} />
            </button>
            <button
              class="round skip forward"
              data-focus="forward"
              aria-label="Forward 10 seconds"
              onClick={() => p.seek(p.position + 10000)}
            >
              <Icon name="restart" />
              <span>10</span>
            </button>
            <button
              class="round"
              data-focus="next"
              disabled={!p.next}
              aria-label="Next"
              onClick={() => run(p.step(false))}
            >
              <Icon name="next" />
            </button>
            <div class="spacer" />
            {Object.keys(names).map((k) => (
              <button
                key={k}
                data-focus={k}
                aria-label={names[k]}
                aria-describedby={'current-' + k}
                aria-expanded={sheet === k}
                onClick={() => show(k)}
              >
                <Icon name={k} />
                {k === 'quality' ? (
                  <span id="current-quality">{s.quality}</span>
                ) : (
                  <TrackLabel id={'current-' + k} {...selectedTrack(s, k, names[k])} />
                )}
              </button>
            ))}
            <button
              class="round loop"
              data-focus="loop"
              aria-label={'Loop · ' + ['Off', 'All', 'One'][p.loop]}
              aria-pressed={p.loop !== 0}
              onClick={() => p.cycleLoop()}
            >
              <Icon name={['loopOff', 'loop', 'loopOne'][p.loop]} />
            </button>
            <button class="round" data-focus="stop" aria-label="Stop" onClick={() => p.stop()}>
              <Icon name="stop" />
            </button>
          </div>
        </div>
      )}
      {sheet && !finder && (
        <div class="tray" key={sheet} data-modal role="dialog" aria-label={names[sheet]}>
          <div class="tray-top">
            <Icon name={sheet} />
            <h2>{names[sheet]}</h2>
            <button class="round" aria-label="Back" onClick={back}>
              <Icon name="close" />
            </button>
          </div>
          {sheet === 'subtitle' && link?.subtitleLanguages && (
            <button
              data-focus="find-subtitles"
              class="find-subtitles"
              aria-haspopup="dialog"
              onClick={() => findSubtitles(s)}
            >
              <Icon name="Search" /> Search online
            </button>
          )}
          {!options.length && <p>No tracks available</p>}
          <div class="options">
            {options.map((t, i) => {
              const match = t.index === active;
              return (
                <button
                  data-focus={match || (!i && !options.some((t) => t.index === active)) ? 'option' : 'opt' + i}
                  aria-pressed={match}
                  onClick={() => {
                    const k = sheet;
                    sheet = '';
                    draw(k);
                    reveal();
                    run(p.change(k, t.index));
                  }}
                >
                  {sheet === 'quality' || t.index === -1 ? (
                    <span>{t.title}</span>
                  ) : (
                    <TrackLabel {...trackLabel(t)} />
                  )}
                  {match && <Icon name="check" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

function App() {
  return (
    <>
      {phase !== 'online' ? (
        <Setup />
      ) : viewer ? (
        <CameraViewer show={viewer} />
      ) : player?.active ? (
        <Playback p={player} />
      ) : (
        <Library />
      )}
      {finder?.render()}
      {sheet === 'address' && <ChangeAddress />}
      {sheet === 'forget' && <ConfirmForget />}
      {(sheet === 'watch' || watchGroup()) && <WatchMenu item={page().hero!} />}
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
