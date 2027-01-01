// Runs in the preview iframe only. The UI, menus and remote navigation are
// bundled from the current app, while all PC responses stay in memory.
nav.splice(4, 0, 'My Camera');
const sample = window.fixture;
// Series starts on an episode with its own landscape still. Other episodes
// use the portrait series cover, so both detail layouts are easy to try.
sample.images['a18-1-3'] ||= sampleArt(18);
const albums = {
  root: [
    ['roll', 'Camera roll'],
    ['phone', 'Phone photos'],
    ['travel', 'Road trip']
  ],
  roll: [
    ['coast', 'Along the shore'],
    ['hills', 'Hill walks'],
    ['autumn', 'Late autumn']
  ],
  coast: [['cove', 'Cove']],
  phone: [['city', 'Evening light']]
};
const demoPhotos = {
  roll: [
    '03 At the lake.jpg',
    '04 In the garden.webm',
    '05 Last light.jpg',
    '06 The garden.jpg',
    '07 Autumn walk.jpg',
    '08 Footpath.jpg',
    '09 Winter morning.jpg'
  ],
  coast: ['01 By the water.jpg', '04 Evening light.jpg'],
  cove: ['06 Ripples.jpg'],
  hills: ['02 Rolling hills.jpg', '03 Wildflowers.webm', '05 First light.jpg'],
  autumn: ['01 Along the path.jpg', '02 Leaves.jpg'],
  phone: ['01 From the train.jpg', '02 A quiet afternoon.jpg'],
  city: ['01 Blue hour.jpg']
};
let artIndex = 0;
for (const [album, files] of Object.entries(demoPhotos)) {
  files.forEach((_, i) => {
    const id = album + i;
    sample.images[id] ||= sample.photos?.[sample.photoIds?.[id]] || sampleArt(++artIndex);
  });
}
// A long album for trying the scrollbar and several screens of prefetch.
const travelPhotos = Object.values(sample.photos || {});
if (!travelPhotos.length) travelPhotos.push(...demoPhotos.roll.map((_, i) => sample.images['roll' + i]));
demoPhotos.travel = Array.from({ length: 135 }, (_, i) => {
  sample.images['travel' + i] = travelPhotos[i % travelPhotos.length];
  return (
    'Day ' + String(1 + Math.floor(i / 9)).padStart(2, '0') + ' · ' + String(1 + (i % 9)).padStart(2, '0') + '.jpg'
  );
});
function cameraDirectory(id) {
  const dirs = (albums[id] || []).map(([id, title]) => ({ level: 'folder', id, title }));
  const files = (demoPhotos[id] || []).map((title, i) => ({
    title,
    id: id + i,
    level: sample.cameraClips[id + i] ? 'video' : 'photo',
    modified: 1000 - i * 10 - id.length
  }));
  return [...dirs, ...files];
}
function cameraResponse(f) {
  let all;
  if (f.folders) {
    const folders = new Set(f.folders);
    all = [];
    for (const folder of folders) {
      for (const item of cameraDirectory(folder)) {
        if (item.level === 'folder') folders.add(item.id);
        else all.push(item);
      }
    }
    all.sort((a, b) => a.title.localeCompare(b.title));
  } else all = cameraDirectory(f.folder || 'root');
  return { total: all.length, entries: all.slice(f.offset, f.offset + 100) };
}
const titles = window.fixture.items.map((e) => {
  const series = e.category === 2;
  return {
    ...e,
    level: series ? 'series' : 'movie',
    kind: ['', 'Movie', 'Show', 'Anime'][e.category],
    playable: !series,
    artwork: e.id,
    caption: series
      ? e.year + ' · ' + e.length + (e.length === 1 ? ' season' : ' seasons')
      : [e.year, duration(e.length)].join('  ·  '),
    runtimeMinutes: series ? (e.id === 'a19' ? 27 : 49) : e.length,
    episodes: series ? e.length * 8 : 0,
    watched: ['a9', 'a28', 'a21', 'a4', 'a6'].includes(e.id)
  };
});
const find = (id) => titles.find((t) => t.id === String(id).split('-')[0]),
  one = (i) => find('a' + i),
  items = (ids) => ids.map(one);
const continued = [18, 0, 1, 26, 2, 20, 8, 3];
items(continued).forEach((t, i) => (t.positionMs = [875, 1368, 4721, 3224, 2287, 603, 6111, 7843][i] * 1000));
const qs = [
  ['Weekend watchlist', 3, 0, 1, 15, 2, 16],
  ['Shorter films', 13, 4, 6, 9, 15],
  ['Animation', 26, 27, 28, 29, 30, 31],
  ['Watch with friends', 11, 7, 8, 5, 12, 10]
].map(([name, ...ids], i) => ({ name, id: 'q' + i, count: ids.length, artwork: one(ids[0]).id, ids }));
const clips = new Map();
function episodes(t, season) {
  const names =
    t.id === 'a18'
      ? season === 1
        ? [
            'Good News About Hell',
            'Half Loop',
            'In Perpetuity',
            'The You You Are',
            'The Grim Barbarity of Optics and Design',
            'Hide and Seek',
            'Defiant Jazz',
            'What’s for Dinner?',
            'The We We Are'
          ]
        : [
            'Hello, Ms. Cobel',
            'Goodbye, Mrs. Selvig',
            'Who Is Alive?',
            'Woe’s Hollow',
            'Trojan’s Horse',
            'Attila',
            'Chikhai Bardo',
            'Sweet Vitriol',
            'The After Hours',
            'Cold Harbor'
          ]
      : [
          'First light',
          'The handoff',
          t.id === 'a20' ? 'Reckoning' : 'Signs of life',
          'In transit',
          'After dark',
          'The long way back',
          'Home again',
          'Crossroads'
        ];
  return names.map((title, i) => {
    const id = t.id + '-' + season + '-' + (i + 1);
    if (!clips.has(id))
      clips.set(id, {
        ...t,
        id,
        artwork: window.fixture.images[id] ? id : t.artwork,
        title,
        season,
        episode: i + 1,
        level: 'episode',
        playable: true,
        watched: i < 2 && season === 1,
        positionMs: i === 2 && season === 1 ? t.positionMs || 0 : 0,
        caption: t.title + ' · S' + season + ' E' + (i + 1)
      });
    return clips.get(id);
  });
}
const resume = (e) => (e.level === 'series' ? episodes(e, 1)[2] : e);
function catalog(f) {
  let all;
  if (f.home) {
    const group = (arr, id) =>
      items(arr)
        .filter((t) => id !== 'continue' || (!t.hidden && resume(t).positionMs))
        .map((t) => ({
          ...(id === 'continue' && t.level === 'series'
            ? { ...resume(t), title: t.title + ' · Episode 3 · ' + resume(t).title }
            : t),
          homeSection: id
        }));
    all = [
      ...group(continued, 'continue'),
      ...group([5, 4, 13, 6, 25, 15, 31, 19, 11, 17], 'unwatched').filter((e) => !e.watched),
      ...group([7, 24, 27, 22, 28, 9, 16, 12, 29, 19, 21, 13, 25, 23, 10, 31, 30, 17, 6], 'suggestions'),
      ...group([10], 'mystery')
    ];
  } else if (f.parentId) {
    const t = find(f.parentId);
    all =
      f.season != null
        ? episodes(t, f.season)
        : Array.from({ length: t.length }, (_, i) => ({
            ...t,
            title: 'Season ' + (i + 1),
            season: i + 1,
            watched: episodes(t, i + 1).every((item) => item.watched),
            level: 'season',
            id: t.id + '-' + (i + 1) + '-1'
          }));
  } else if (f.queue)
    all = items(qs.find((q) => q.id === f.queue).ids).map((t, index) => ({ ...resume(t), index }));
  else
    all = titles
      .filter(
        (t) =>
          (!f.category || t.category === f.category) &&
          (!f.unwatched || (!t.watched && !t.positionMs)) &&
          (!f.query || t.title.toLowerCase().includes(f.query.toLowerCase()))
      )
      .sort((a, b) => a.title.localeCompare(b.title));
  const pageSize = f.home || f.parentId ? 40 : 6,
    page = f.page || 0;
  return {
    location: f.parentId ? find(f.parentId).title : undefined,
    entries: all.slice(page * pageSize, (page + 1) * pageSize),
    total: all.length,
    page,
    pageSize
  };
}
const savedSubtitles = new Map();
const host = {
  subtitleLanguages: [
    'ar',
    'zh',
    'da',
    'nl',
    'en',
    'fi',
    'fr',
    'de',
    'el',
    'he',
    'hi',
    'it',
    'ja',
    'ko',
    'no',
    'pl',
    'pt',
    'ru',
    'es',
    'sv',
    'tr',
    'uk'
  ],
  camera: true,
  cameraFolders: true,
  cameraWarm: true,
  close() {},
  send() {},
  async ask(k, f) {
    if (k === 'camera') return cameraResponse(f);
    if (k === 'queues') return { queues: qs };
    if (k === 'browse') return catalog(f);
    const e = clips.get(f.id) || find(f.id);
    if (k === 'tv-subtitle-search') {
      const language = f.language || 'en';
      const query = e.episode
        ? find(e.id).title + ' S' + String(e.season).padStart(2, '0') + 'E' + String(e.episode).padStart(2, '0')
        : e.title + ' (' + e.year + ')';
      const release = (f.query || query).replace(/[()]/g, '').replace(/ /g, '.');
      const results = [
        ['1080p.WEB-DL', 'Made for this file · Trusted uploader · 8,237 downloads'],
        ['BluRay.1080p', 'For the hard of hearing · 3,940 downloads · 24 fps'],
        ['WEBRip.2160p', 'Trusted uploader · 1,805 downloads'],
        ['1080p.HDTV', 'Foreign parts only · 672 downloads'],
        ['720p.WEB', '451 downloads · 24 fps'],
        ['Remux', '97 downloads']
      ].map(([suffix, detail]) => ({ language, release: release + '.' + suffix, detail }));
      return { search: language, query, languages: [language], results };
    }
    if (k === 'tv-subtitle-download') {
      const subtitleKey = f.search + f.index;
      const tracks = savedSubtitles.get(f.id) || [];
      if (!tracks.some((t) => t.key === subtitleKey)) {
        tracks.push({
          index: subtitleTracks.length + tracks.length,
          key: subtitleKey,
          language: f.search,
          title: 'Downloaded'
        });
        savedSubtitles.set(f.id, tracks);
      }
      return { subtitleKey, message: 'Sample subtitles saved beside the video.' };
    }
    if (k === 'mark-watched') {
      const title = find(f.id);
      const files =
        title.level === 'series'
          ? Array.from({ length: title.length }, (_, i) => episodes(title, i + 1)).flat()
          : [e];
      for (const file of files) {
        if (f.level === 'season' ? file.season !== f.season : f.level !== 'series' && file.id !== f.id) continue;
        if (f.watched || file.watched) file.positionMs = 0;
        file.watched = f.watched;
      }
      title.watched = files.every((file) => file.watched);
      title.positionMs = resume(title).positionMs;
    }
    if (k === 'hide-continue') find(f.id).hidden = true;
    return {};
  },
  media: {
    async get(key) {
      if (key.endsWith('/warm')) return new Uint8Array([1]).buffer;
      const data = window.fixture.images[key.split('/')[1]];
      return Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    }
  }
};
const audioTracks = [
  ['jpn', null, '5.1'],
  ['eng', 'English', 'Stereo'],
  ['fr', 'French', 'Stereo'],
  ['es', 'Spanish', 'Stereo'],
  ['eng', 'Director’s commentary', 'Stereo']
].map(([language, title, layout], index) => ({ index, language, title, layout }));
const subtitleTracks = [
  ['eng', null],
  ['en', 'English SDH'],
  ['fr', 'French'],
  ['es', 'Spanish'],
  ['de', 'German']
].map(([language, title], index) => ({ index, language, title }));
const words = [
  'We made it just in time.',
  '[Wind rustling through the trees]',
  'Nous sommes arrivés juste à temps.',
  'Llegamos justo a tiempo.',
  'Wir haben es gerade noch geschafft.'
];
let secs = 0,
  stopped = true;
// Only the mock film and episode screens need a synthetic timeline. The
// slideshow uses the browser's own playback clock and the real ended event.
function simulateTimeline() {
  Object.defineProperties(video, {
    paused: { configurable: true, get: () => stopped },
    currentTime: { configurable: true, get: () => secs, set: (x) => (secs = Number(x)) }
  });
  video.play = async () => {
    stopped = false;
    reveal();
    changed();
  };
}
function resetMedia() {
  stopped = true;
  delete video.paused;
  delete video.currentTime;
  delete video.play;
  if (video.hasAttribute('src')) {
    video.pause();
    video.removeAttribute('src');
    video.load();
  }
}
let streamId = 0;
function streamDetails(item) {
  if (!item || item.level !== 'episode') return item;
  const e = clips.get(item.id) || item;
  return {
    ...e,
    title:
      find(e.id).title + ' · S' + String(e.season).padStart(2, '0') + ' E' + String(e.episode).padStart(2, '0'),
    detail: 'Season ' + e.season + ' · Episode ' + e.episode + ' · ' + e.title
  };
}
class DemoPlayer extends Player {
  async open(item, pos, options, continuing, paused) {
    this.cancelNext();
    resetMedia();
    if (item.level === 'video') {
      const stream = (this.stream = { ...item, streamId: ++streamId });
      this.hasFrame = true;
      this.showing = [];
      video.style.objectFit = 'contain';
      // The embedded samples have no audio. Allow opening on a paused frame before any remote input.
      video.muted = true;
      video.poster = 'data:image/jpeg;base64,' + sample.images[item.id];
      video.src = sample.cameraClips[item.id];
      changed();
      try {
        await video.play();
        if (this.stream !== stream) return;
        if (paused) video.pause();
        stream.durationMs = Math.round(video.duration * 1000);
      } catch (error) {
        // Changing slides can interrupt play() before the first frame.
        if (this.stream !== stream) return;
        this.stop();
        throw error;
      }
      return;
    }
    simulateTimeline();
    video.style.objectFit = 'cover';
    const e = item.title ? item : find(item.id),
      tracks = [...subtitleTracks, ...(savedSubtitles.get(e.id) || [])],
      saved = tracks.find((t) => t.key && t.key === options?.subtitleKey),
      list =
        e.level === 'episode'
          ? episodes(find(e.id), e.season)
          : e.queue
            ? items(qs.find((q) => q.id === e.queue.id).ids)
            : titles.filter((t) => t.playable),
      i = list.findIndex((t) => t.id === e.id);
    this.hasFrame = true;
    video.poster =
      window.fixture.images[e.id] && e.level === 'episode'
        ? 'data:image/jpeg;base64,' + window.fixture.images[e.id]
        : window.fixture.scene;
    this.stream = {
      ...streamDetails(e),
      streamId: ++streamId,
      quality: '1080p',
      qualities: ['360p', '480p', '720p', '1080p'],
      durationMs: e.runtimeMinutes * 60000,
      audioTracks,
      audioTrack: options?.audio ?? 0,
      subtitleTracks: tracks,
      subtitleTrack: saved?.index ?? (e.level === 'episode' ? -1 : 0),
      previous: streamDetails(list[i - 1]),
      next: streamDetails(list[i + 1]),
      first: streamDetails(list[0])
    };
    secs = (pos ?? e.positionMs ?? 0) / 1000;
    stopped = !!paused;
    this.showing = saved
      ? [{ text: 'A new journey begins.', start: 0, end: 1e7, alignment: 2 }]
      : e.level === 'episode'
        ? []
        : [{ text: words[0], start: 0, end: 1e7, alignment: 2 }];
    changed();
    reveal();
    draw(saved && continuing ? 'subtitle' : 'toggle');
  }
  progress() {}
  stop() {
    this.cancelNext();
    this.stream = null;
    this.hasFrame = false;
    resetMedia();
    sheet = '';
    changed();
  }
  async toggle() {
    if (this.stream?.level === 'video') return super.toggle();
    this.cancelNext();
    if (secs * 1000 >= this.stream.durationMs) secs = 0;
    stopped = !stopped;
    reveal();
    changed();
  }
  async step(back) {
    const e = back ? this.stream.previous : this.next;
    if (e) await this.open(e, 0);
  }
  async change(kind, value) {
    if (kind === 'quality') this.stream.quality = value;
    else this.stream[kind + 'Track'] = value;
    if (kind === 'subtitle')
      this.showing =
        value === -1 ? [] : [{ text: words[value] || 'A new journey begins.', start: 0, end: 1e7, alignment: 2 }];
    changed();
  }
}
function online() {
  link = host;
  phase = 'online';
  pc = 'Living room PC';
  address = address || '192.168.1.20:47830';
  pair = { address, name };
  player = new DemoPlayer(video, host, changed, toast);
  player.autoplay = autoplay;
}
function connect() {
  if (pair) {
    online();
    navigate('Home');
  }
}
function scene() {
  if (finder) return { key: 'Download subtitles', detail: finder.item.title };
  if (phase !== 'online') return { key: phase === 'waiting' ? 'Pairing code' : 'Setup', detail: '' };
  if (tab === 'My Camera')
    return {
      key: viewer
        ? 'Slideshow'
        : cameraSettings
          ? 'Slideshow settings'
          : selecting
            ? 'Select folders'
            : pages.length > 1
              ? page().filters.folder === 'travel'
                ? 'Road trip'
                : 'Camera roll'
              : 'My Camera',
      detail: viewer
        ? viewer.current.level === 'video'
          ? 'Video'
          : 'Photo'
        : cameraMenu >= 0
          ? cameraOptions[cameraMenu][0]
          : pages.length > 1 && !['Camera roll', 'Road trip'].includes(page().title)
            ? page().title
            : ''
    };
  if (player?.active)
    return {
      key:
        sheet === 'subtitle'
          ? 'Subtitles'
          : sheet === 'audio'
            ? 'Audio'
            : sheet === 'quality'
              ? 'Quality'
              : player.countdown
                ? 'Up next'
                : 'Player',
      detail: player.stream.title
    };
  const p = page();
  if (p.detail) {
    if (sheet === 'watch' || watchGroup()) return { key: 'Watch menu', detail: p.title };
    const under = (document.querySelector('main')?.scrollTop || 0) > innerHeight / 2;
    const k = p.filters.parentId
      ? under
        ? document.activeElement?.closest('.season-scroll')
          ? 'Seasons'
          : 'Episodes'
        : 'Series'
      : under
        ? 'More films'
        : 'Details';
    return { key: k, detail: p.title + (p.filters.season ? ' · Season ' + p.filters.season : '') };
  }
  if (p.filters.unwatched) return { key: 'All unwatched', detail: '' };
  if (p.filters.queue) return { key: 'Queue', detail: p.title };
  if (tab === 'Settings' && sheet === 'address') return { key: 'Change address', detail: '' };
  if (tab === 'Settings' && document.activeElement?.closest('.shortcuts')) return { key: 'Controls', detail: '' };
  if (tab === 'Settings' && document.activeElement?.closest('.palettes')) return { key: 'Themes', detail: theme };
  return { key: tab, detail: sheet || p.filters.query || '' };
}
let last = '';
function announce() {
  const s = { ...scene(), holdTop, holdActions },
    v = JSON.stringify(s);
  if (v !== last) {
    last = v;
    window.parent.updateScene?.(s);
  }
}
function go(to, initial = false) {
  closeViewer(false);
  clearCameraSelection();
  arrows.cancel();
  clearTimeout(expires);
  clearTimeout(hideTimer);
  clearTimeout(toastTimer);
  status = '';
  sheet = '';
  notice = '';
  code = '';
  qr = '';
  loadId++;
  controls = true;
  busy = false;
  wasActive = false;
  player?.cancelNext();
  resetMedia();
  player = undefined;
  video.hidden = true;
  tab = 'Home';
  pages = [home()];
  if (to === 'Setup' || to === 'Pairing code') {
    phase = 'setup';
    pair = null;
    address = to === 'Setup' ? '' : '192.168.1.20:47830';
    name = 'Living room TV';
    if (to === 'Setup') draw('address');
    else start();
    return;
  }
  online();
  if (['Camera roll', 'Road trip', 'Select folders', 'Slideshow settings', 'Slideshow'].includes(to)) {
    tab = 'My Camera';
    const root = page();
    root.title = tab;
    root.filters = {};
    root.items = cameraDirectory('root');
    root.total = root.items.length;
    const folder = to === 'Road trip' ? 'travel' : 'roll';
    const roll = {
      ...home(),
      title: folder === 'travel' ? to : 'Camera roll',
      filters: { folder },
      items: cameraDirectory(folder)
    };
    roll.total = roll.items.length;
    pages.push(roll);
    selecting = to === 'Select folders';
    cameraSettings = to === 'Slideshow settings';
    draw(cameraSettings ? 'slide-0' : 'first');
    if (to === 'Slideshow') {
      // Keep controls visible on a preview opened directly in playback.
      // The Try slideshow shortcut demonstrates a two-folder selection.
      if (!initial) for (const e of roll.items.slice(0, 2)) picked.set(e.id, e.title);
      focus('camera-start');
      void startSlides().then(() => {
        if (!initial || !viewer) return;
        const clip = viewer.files.findIndex((file) => file.id === 'hills1');
        if (clip >= 0 && clip !== viewer.index) viewer.step(clip - viewer.index, false);
        if (viewer.playing) void viewer.toggle();
      });
    }
    return;
  }
  if (to === 'Controls') {
    navigate('Settings');
    focus('hold-actions');
    return;
  }
  if (to === 'Change address') {
    navigate('Settings');
    document.querySelector('[data-focus=address]').click();
    return;
  }
  if (to === 'Last shelf') {
    navigate('Home');
    const current = page();
    setTimeout(() => {
      if (current !== page()) return;
      const last = document.querySelector('.home section:last-of-type .card');
      if (last) focus(last.dataset.focus);
    }, 140);
    return;
  }
  if (to === 'Themes') {
    navigate('Settings');
    focus('theme-' + theme);
    return;
  }
  if (nav.includes(to)) {
    navigate(to);
    return;
  }
  const p = page();
  p.items = catalog(p.filters).entries;
  p.total = p.items.length;
  p.next = 1;
  p.deck.pick = one(10);
  if (to === 'Details' || to === 'More films') {
    choose(p.items.find((e) => e.id === 'a0') || one(0));
    if (to === 'More films') page().focus = 'related0';
    return;
  }
  if (to === 'All unwatched') {
    push(to, { unwatched: true });
    return;
  }
  if (to === 'Queue') {
    tab = 'Queues';
    p.title = tab;
    p.items = qs.map((q) => ({ ...q, title: q.name, level: 'queue', caption: q.count + ' videos' }));
    p.total = p.items.length;
    push(qs[0].name, { queue: qs[0].id });
    return;
  }
  if (to === 'Seasons' || to === 'Episodes' || to === 'Series' || to === 'Watch menu') {
    tab = 'Shows';
    p.title = tab;
    p.filters = { category: 2 };
    Object.assign(p, { items: catalog(p.filters).entries, total: 8 });
    // Start the menu on a watched episode in a partially watched season.
    if (to === 'Watch menu') choose(episodes(one(18), 1)[0]);
    else choose(to === 'Episodes' ? { ...resume(one(18)), title: 'Severance' } : one(18));
    if (to === 'Seasons') page().focus = 'season1';
    if (to === 'Episodes') page().focus = 'episode2';
    if (to === 'Watch menu') {
      const detail = page();
      requestAnimationFrame(() => {
        if (page() === detail && !sheet) document.querySelector('[data-focus="watch"]')?.click();
      });
    }
    return;
  }
  const episode = resume(one(18));
  player.open(
    ['Up next', 'Ending', 'Player'].includes(to) ? episode : one(0),
    to === 'Ending' ? episode.runtimeMinutes * 60000 - 2000 : 1368000
  );
  stopped = to !== 'Ending';
  if (to === 'Player') player.change('subtitle', 0);
  if (to === 'Up next' || to === 'Ending') player.autoplay = true;
  if (to === 'Up next') return endEpisode();
  sheet = { Subtitles: 'subtitle', Audio: 'audio', Quality: 'quality' }[to] || '';
  draw(sheet ? 'option' : 'toggle');
  if (to === 'Download subtitles') findSubtitles(player.stream);
}
function endEpisode() {
  secs = player.stream.durationMs / 1000;
  stopped = true;
  video.dispatchEvent(new Event('ended'));
}
setInterval(() => {
  if (!player?.active || stopped || player.stream?.level === 'video') return;
  secs += 0.25;
  if (secs * 1000 >= player.stream.durationMs) return endEpisode();
  changed();
}, 250);
let prev;
document.addEventListener('scroll', announce, true);
document.addEventListener('focusin', (e) => {
  if (e.target.matches('button,input,p[tabindex],.timeline')) prev = e.target;
  if (tab === 'Settings' || page().detail) announce();
});
function remote(k) {
  if (!viewer && document.activeElement === document.body)
    prev?.isConnected ? prev.focus({ preventScroll: true }) : focus('first');
  if (k === 'OK' && document.activeElement instanceof HTMLInputElement)
    document.activeElement.form?.requestSubmit();
  else input(k);
}
function arrow(type, key) {
  const target = document.activeElement;
  const keyCode = { Left: 37, Right: 39, Up: 38, Down: 40 }[key];
  target.dispatchEvent(new KeyboardEvent(type, { keyCode, key: 'Arrow' + key, cancelable: true, bubbles: true }));
}
window.TvReview = {
  host,
  command,
  go,
  scene,
  input: remote,
  press: (k) => arrow('keydown', k),
  release: (k) => arrow('keyup', k),
  cancel() {
    arrows.cancel();
    if (document.activeElement.matches('.timeline')) window.dispatchEvent(new Event('blur'));
  }
};
document.addEventListener('keydown', (e) => {
  if (e.key === ' ' && player?.active && !viewer && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    input('Toggle');
  }
  if (e.key === 'Backspace' && !(e.target instanceof HTMLInputElement)) {
    e.preventDefault();
    input('Back');
  }
});
// A transition demo can open with its effect selected without changing app defaults.
const demoTransition = cameraOptions[1].indexOf(sample.slideTransition);
if (demoTransition > 0) choices[1] = demoTransition;
go(sample.start, true);
