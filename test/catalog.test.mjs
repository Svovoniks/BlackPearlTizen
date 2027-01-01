import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/catalog.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false
});
const { append, more, shelf, fits, drawPick, recordPick, deck } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

test('scrolling coalesces requests, keeps queue repeats and stops at the end', async () => {
  const s = shelf({ queue: 'q' });
  const calls = [];
  const link = {
    async ask(type, filters) {
      assert.equal(type, 'browse');
      assert.equal(filters.queue, 'q');
      const { page } = filters;
      calls.push(page);
      return { entries: page === 0 ? [{ id: 'a' }, { id: 'b' }] : [{ id: 'a' }], page, total: 3, pageSize: 2 };
    }
  };
  await Promise.all([append(link, s), append(link, s)]);
  assert.ok(more(s));
  await append(link, s);
  await append(link, s);
  assert.deepEqual(calls, [0, 1]);
  assert.deepEqual(
    s.items.map((e) => e.id),
    ['a', 'b', 'a']
  );
  assert.equal(more(s), false);
});
test('a failed batch is retryable and a shrinking library does not repeat the last page', async () => {
  const s = shelf({});
  await assert.rejects(
    append(
      {
        async ask() {
          throw Error('offline');
        }
      },
      s
    )
  );
  assert.equal(s.next, 0);
  const link = {
    async ask() {
      return { entries: [{ id: 'a' }], page: 0, total: 2 };
    }
  };
  await append(link, s);
  await append(link, s);
  assert.equal(s.items.length, 1);
  assert.equal(more(s), false);
});
test('Mystery Pick matches type, watch history and desktop length boundaries', () => {
  const e = { kind: 'Movie', level: 'movie', runtimeMinutes: 30 };
  const matches = (props, filter) => fits({ ...e, ...props }, { ...deck(), ...filter });
  assert.ok(matches({}, { kind: 1, pool: 1, length: 1 }));
  assert.ok(!matches({}, { kind: 2 }));
  assert.ok(!matches({ positionMs: 60000 }, { pool: 1 }));
  assert.ok(matches({ positionMs: 60000 }, { pool: 2 }));
  assert.ok(matches({ watched: true }, { pool: 2 }));
  assert.ok(!matches({ runtimeMinutes: 31 }, { length: 1 }));
  assert.ok(matches({ runtimeMinutes: 120 }, { length: 2 }));
  assert.ok(!matches({ runtimeMinutes: 120 }, { length: 3 }));
  assert.ok(matches({ runtimeMinutes: 121 }, { length: 3 }));
  assert.ok(matches({ level: 'series', episodes: 6 }, { length: 3 }));
  assert.ok(!matches({ level: 'series', episodes: 5 }, { length: 3 }));
});
test('drawing again finds a different match beyond the first PC batch', async () => {
  const pick = { kind: 'Movie', id: 'm', runtimeMinutes: 25 };
  const link = {
    async ask(type, f) {
      assert.equal(f.unwatched, true);
      return {
        total: 3,
        pageSize: 1,
        entries: [
          f.page === 2
            ? { ...pick, id: 'new' }
            : f.page === 1
              ? { ...pick, id: 'long', runtimeMinutes: 130 }
              : pick
        ]
      };
    }
  };
  const d = { ...deck(), pool: 1, length: 1, kind: 1 };
  recordPick(d, pick);
  assert.equal((await drawPick(link, d, [], () => true)).id, 'new');
});

test('Mystery pick exhausts distinct matches across pages and Home before starting another round', async () => {
  const d = deck();
  const [a, b, c, extra] = ['a', 'b', 'c', 'extra'].map((id) => ({ id }));
  const pages = [[a, b], [c, { ...a }], [{ id: 'missing', placeholder: true }]];
  const link = {
    async ask(type, { page = 0 }) {
      return { total: 5, pageSize: 2, entries: pages[page] };
    }
  };
  const home = [a, { ...b }, extra, { ...extra }];
  recordPick(d, a);
  for (const round of [['a'], []]) {
    while (round.length < 4) {
      const pick = await drawPick(link, d, home, () => true);
      assert.notEqual(pick.id, d.pick.id);
      recordPick(d, pick);
      round.push(pick.id);
    }
    assert.deepEqual(round.sort(), ['a', 'b', 'c', 'extra']);
  }
});

test('Mystery pick can repeat a sole match and returns nothing for an empty pool', async () => {
  const d = deck();
  const only = { id: 'only' };
  const link = { ask: async () => ({ total: 0, entries: [] }) };
  recordPick(d, only);
  assert.equal(await drawPick(link, d, [only, { ...only }], () => true), only);
  assert.equal(await drawPick(link, d, [], () => true), undefined);
});

const cameraBundle = await build({
  entryPoints: ['src/camera.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false
});
const { sequence, CameraShow, choices, chooseOption, cameraFiles, gridItems, cameraThumbnail } = await import(
  'data:text/javascript;base64,' + Buffer.from(cameraBundle.outputFiles[0].contents).toString('base64')
);
const entries = [
  { level: 'folder', id: 'folder' },
  { level: 'photo', id: 'a', modified: 30 },
  { level: 'video', id: 'b', modified: 10 },
  { level: 'photo', id: 'c', modified: 20 }
];

test('camera orders photos and videos together without changing the directory', () => {
  const names = (order) =>
    sequence(entries, order)
      .map((e) => e.id)
      .join('');
  assert.equal(names(1), 'abc');
  assert.equal(names(2), 'bca');
  assert.equal(names(3), 'acb');
  assert.equal([...names(4)].sort().join(''), 'abc');
  assert.equal(entries[0].id, 'folder');
});

test('grid sorts span the whole directory, preserve ties and leave slides in their own order', () => {
  const source = [
    { level: 'folder', id: 'A' },
    { level: 'folder', id: 'B' },
    ...entries.slice(1),
    { level: 'video', id: 'd', modified: 30 }
  ];
  const names = (sort) =>
    gridItems(source, sort)
      .map((e) => e.id)
      .join('');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(names), ['ABabcd', 'BAdcba', 'ABadcb', 'ABbcad', 'ABacbd', 'ABbdac']);
  assert.equal(
    sequence(source, 1)
      .map((e) => e.id)
      .join(''),
    'abcd'
  );
});

test('camera thumbnails reuse a bounded connection cache and retry cancelled reads', async () => {
  let reads = 0;
  const media = {
    async get() {
      reads++;
      return new ArrayBuffer(42);
    }
  };
  const owner = { media };
  const read = (key, link = owner, signal = new AbortController().signal) => cameraThumbnail(link, key, signal);
  const first = await read('first');
  assert.equal(await read('first'), first);
  assert.notEqual(await read('first', { media }), first);
  assert.equal(reads, 2);
  const stop = new AbortController();
  stop.abort();
  const cancelled = await read('new', owner, stop.signal);
  assert.notEqual(await read('new'), cancelled);
  for (let i = 0; i < 100; i++) await read(String(i));
  assert.notEqual(await read('first'), first);
});

test('a photo pauses and resumes, video waits for its end, repeat wraps and close restores sound', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  global.window = global;
  global.Image = class {
    removeAttribute() {}
    set src(value) {
      this.onload();
    }
  };
  t.after(() => {
    delete global.window;
    delete global.Image;
    choices[3] = choices[4] = 1;
  });
  let ended = 0;
  const video = { muted: false };
  const player = {
    open: async (e) => {
      assert.equal(e.id, 'b');
      player.active = true;
    },
    stop: () => {
      player.active = false;
    }
  };
  const media = { get: async () => new ArrayBuffer(1) };
  choices[4] = 2;
  const show = new CameraShow(
    entries,
    undefined,
    { media },
    player,
    video,
    () => {},
    () => ended++,
    () => {}
  );
  await show.show();
  assert.equal(video.muted, true);
  t.mock.timers.tick(2000);
  await show.toggle();
  t.mock.timers.tick(12000);
  assert.equal(show.current.id, 'a');
  await show.toggle();
  t.mock.timers.tick(2999);
  assert.equal(show.current.id, 'a');
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(show.current.id, 'b');
  t.mock.timers.tick(15000);
  assert.equal(show.current.id, 'b');
  player.cameraEnded();
  t.mock.timers.tick(800);
  assert.equal(show.current.id, 'b');
  assert.equal(player.active, true);
  await show.toggle();
  t.mock.timers.tick(6000);
  assert.equal(show.current.id, 'b');
  await show.toggle();
  t.mock.timers.tick(1199);
  assert.equal(show.current.id, 'b');
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(show.current.id, 'c');
  assert.equal(player.active, false);
  t.mock.timers.tick(5000);
  assert.equal(ended, 1);
  choices[3] = 2;
  await show.show();
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(show.current.id, 'a');
  show.close();
  assert.equal(video.muted, false);
  assert.equal(player.cameraEnded, undefined);
});

test('the last frame delay belongs only to the current slideshow video', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  global.window = global;
  t.after(() => {
    delete global.window;
    choices[3] = 1;
  });
  const videos = [
    { level: 'video', id: '1' },
    { level: 'video', id: '2' }
  ];
  let finishes = 0;
  const player = {
    open: async (v) => {
      player.stream = v;
      player.active = true;
    },
    stop: () => {
      player.active = false;
    }
  };
  const viewer = (selected) =>
    new CameraShow(
      videos,
      selected,
      {},
      player,
      {},
      () => {},
      () => finishes++,
      () => {}
    );
  const show = viewer();
  await show.show();
  player.cameraEnded();
  t.mock.timers.tick(500);
  show.step(1);
  await new Promise(setImmediate);
  assert.equal(show.current.id, '2');
  t.mock.timers.tick(3000);
  assert.equal(finishes, 0);
  player.cameraEnded();
  t.mock.timers.tick(1999);
  assert.equal(finishes, 0);
  t.mock.timers.tick(1);
  assert.equal(finishes, 1);
  choices[3] = 2;
  await show.show();
  player.cameraEnded();
  t.mock.timers.tick(1999);
  assert.equal(show.current.id, '2');
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(show.current.id, '1');
  await new Promise(setImmediate);
  player.cameraEnded();
  show.close();
  t.mock.timers.tick(3000);
  assert.equal(player.active, false);
  const single = viewer(videos[0]);
  await single.show();
  player.cameraEnded();
  assert.equal(finishes, 2);
  single.close();
});

test('rewinding the held frame cancels the advance and respects a paused slideshow', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  global.window = global;
  t.after(() => {
    delete global.window;
  });
  const player = {
    position: 15000,
    paused: true,
    open: async (v) => {
      player.stream = v;
    },
    seekTo: async (ms) => assert.equal(ms, 5000),
    toggle: async () => {
      player.paused = !player.paused;
    }
  };
  const show = new CameraShow(
    [entries[2]],
    undefined,
    {},
    player,
    {},
    () => {},
    () => assert.fail('stale advance'),
    () => {}
  );
  await show.show();
  player.cameraEnded();
  await show.seek(-10000);
  assert.equal(player.paused, false);
  t.mock.timers.tick(3000);
  player.paused = true;
  player.cameraEnded();
  await show.toggle();
  await show.seek(-10000);
  assert.equal(player.paused, true);
  await show.toggle();
  assert.equal(player.paused, false);
  t.mock.timers.tick(3000);
  show.close();
});

test('short automatic slides let the controls hide and keep the photo during loading', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  global.window = global;
  global.Image = class {
    removeAttribute() {}
    set src(value) {
      this.onload();
    }
  };
  choices[0] = 1;
  t.after(() => {
    choices[0] = 3;
    delete global.window;
    delete global.Image;
  });
  const show = new CameraShow(
    entries.filter((e) => e.level === 'photo'),
    undefined,
    { media: { get: async () => new ArrayBuffer(1) } },
    {},
    {},
    () => {},
    () => {},
    () => {}
  );
  await show.show();
  const first = show.url;
  t.mock.timers.tick(2000);
  assert.equal(show.ready, false);
  assert.equal(show.url, first);
  await new Promise(setImmediate);
  assert.notEqual(show.url, first);
  t.mock.timers.tick(1000);
  assert.equal(show.visible, false);
  show.close();
  assert.equal(show.url, '');
});

test('camera uses one selection for all pages and drops late answers', async () => {
  const folders = ['day', 'night'];
  const files = entries.slice(1);
  const host = {
    async ask(type, request) {
      assert.equal(type, 'camera');
      assert.deepEqual(request.folders, folders);
      return { total: files.length, entries: files.slice(request.offset, request.offset + 2) };
    }
  };
  assert.deepEqual(await cameraFiles(host, { folders }, () => true), files);
  let active = true;
  assert.equal(
    await cameraFiles(
      {
        ...host,
        async ask(...args) {
          active = false;
          return host.ask(...args);
        }
      },
      { folders },
      () => active
    ),
    undefined
  );
});
test('slide dropdowns choose an exact value, including the last duration', () => {
  const previous = choices.slice();
  chooseOption(0, 7);
  chooseOption(2, 4);
  assert.equal(choices[0], 7);
  assert.equal(choices[2], 4);
  previous.forEach((value, index) => chooseOption(index, value));
});

test('pausing while a photo opens keeps its full interval and a closed viewer ignores a pending folder scan', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  global.window = global;
  global.Image = class {
    removeAttribute() {}
    set src(value) {
      this.onload();
    }
  };
  t.after(() => {
    delete global.window;
    delete global.Image;
  });
  const media = { get: async () => new ArrayBuffer(1) };
  let complete;
  const link = {
    media,
    ask: () =>
      new Promise((resolve) => {
        complete = resolve;
      })
  };
  const photos = entries.filter((e) => e.level === 'photo');
  const viewer = (selected) =>
    new CameraShow(
      photos,
      selected,
      link,
      {},
      {},
      () => {},
      () => {},
      () => {},
      ['root']
    );
  const auto = viewer();
  const loading = auto.show();
  await auto.toggle();
  await loading;
  assert.equal(auto.paused, true);
  t.mock.timers.tick(8000);
  await auto.toggle();
  t.mock.timers.tick(4999);
  assert.equal(auto.current.id, 'a');
  t.mock.timers.tick(1);
  await new Promise(setImmediate);
  assert.equal(auto.current.id, 'c');
  auto.close();
  const still = viewer(photos[1]);
  await still.show();
  const pending = still.toggle();
  still.close();
  complete({ total: 3, entries: entries.slice(1) });
  await pending;
  assert.equal(still.auto, false);
  assert.equal(still.url, '');
});

function bufferedShow(
  t,
  files,
  { get, decode = async () => {}, player = {}, video = { before() {}, after() {} } } = {}
) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  global.window = global;
  global.matchMedia = () => ({ matches: true });
  global.Image = class {
    remove() {
      this.removed = true;
    }
    removeAttribute() {}
    decode() {
      return decode(this.src);
    }
  };
  const show = new CameraShow(
    files,
    undefined,
    { media: { get: get ?? (async () => new ArrayBuffer(1)) } },
    player,
    video,
    () => {},
    () => show.close(),
    () => {}
  );
  t.after(() => {
    show.close();
    delete global.matchMedia;
    delete global.window;
    delete global.Image;
  });
  return show;
}

test('buffer keeps three ahead and the previous photo, reuses them and releases cancelled reads', async (t) => {
  const requests = [];
  const files = Array.from('abcdefg', (id) => ({ level: 'photo', id }));
  const show = bufferedShow(t, files, {
    get: async (key, signal) => {
      requests.push({ id: key.split('/')[1], signal });
      return new ArrayBuffer(1);
    }
  });
  await show.show();
  await new Promise(setImmediate);
  const live = () =>
    requests
      .filter((r) => !r.signal.aborted)
      .map((r) => r.id)
      .sort()
      .join('');
  assert.equal(live(), 'abcdg');
  const first = show.url;
  show.step(1);
  await new Promise(setImmediate);
  assert.equal(live(), 'abcde');
  assert.equal(show.transition, '');
  show.step(-1);
  await new Promise(setImmediate);
  assert.equal(show.url, first);
  assert.equal(live(), 'abcdg');
  assert.equal(requests.filter((r) => r.id === 'a' || r.id === 'b').length, 2);
  show.close();
  assert.equal(live(), '');
});

test('late photo decode keeps the old slide, allows pause and cannot override a manual skip', async (t) => {
  const files = Array.from('abcdefg', (id) => ({ level: 'photo', id, title: id }));
  let ready;
  let decoded = 0;
  const show = bufferedShow(t, files, {
    decode: async () => {
      decoded++;
      if (decoded === 2)
        await new Promise((resolve) => {
          ready = resolve;
        });
    }
  });
  await show.show();
  await new Promise(setImmediate);
  assert.equal(decoded, 5);
  const first = show.url;
  t.mock.timers.tick(6000);
  await new Promise(setImmediate);
  assert.deepEqual([show.index, show.imageTitle, show.url], [0, 'a', first]);
  await show.toggle();
  ready();
  await new Promise(setImmediate);
  assert.equal(show.index, 0);
  await show.toggle();
  await new Promise(setImmediate);
  assert.equal(show.index, 1);
  assert.notEqual(show.url, first);
  assert.ok(show.transition);
  show.step(-1);
  await new Promise(setImmediate);
  assert.equal(show.url, first);
  t.mock.timers.tick(5000);
  show.step(-1);
  await new Promise(setImmediate);
  assert.equal(show.current.id, 'g');
  assert.equal(show.imageTitle, 'g');
  assert.equal(show.transition, '');
});

test('automatic changes skip a bad photo and commit video only after the first frame', async (t) => {
  let ready;
  const calls = [];
  const player = {
    prepare: (item) => calls.push(item?.id),
    async open(item, from, options, continuing, paused) {
      this.paused = paused;
      await new Promise((resolve) => {
        ready = resolve;
      });
    },
    async toggle() {
      this.paused = !this.paused;
    }
  };
  const show = bufferedShow(t, [entries[1], entries[3], entries[2]], {
    get: async (key) => {
      if (key === 'camera/c/photo') throw Error('missing');
      return new ArrayBuffer(1);
    },
    player
  });
  await show.show();
  const first = show.url;
  assert.equal(calls[0], 'b');
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(player.paused, true);
  assert.deepEqual([show.index, show.error, show.url], [0, '', first]);
  ready();
  await new Promise(setImmediate);
  assert.equal(show.index, 2);
  assert.equal(show.url, '');
  assert.equal(player.paused, false);
});

test('Right promotes an in-flight automatic video without reopening it or animating', async (t) => {
  let opens = 0;
  let finish;
  const player = {
    async open() {
      opens++;
      this.paused = true;
      await new Promise((resolve) => {
        finish = resolve;
      });
    },
    async toggle() {
      this.paused = false;
    }
  };
  const show = bufferedShow(t, entries, { player });
  await show.show();
  t.mock.timers.tick(5000);
  assert.equal(show.index, 0);
  assert.equal(opens, 1);
  show.step(1);
  assert.equal(show.index, 1);
  finish();
  await new Promise(setImmediate);
  assert.equal(opens, 1);
  assert.equal(player.paused, false);
  assert.equal(show.ready, true);
  assert.equal(show.transition, '');
});

test('a photo stays under the incoming frame only until the fade ends or a manual skip interrupts it', async (t) => {
  let behind;
  const video = {
    after: (image) => {
      behind = image;
    },
    before: (image) => {
      behind = image;
    }
  };
  const files = Array.from('abcd', (id) => ({ level: 'photo', id }));
  const show = bufferedShow(t, files, { video });
  await show.show();
  assert.equal(show.transition, '');
  const first = show.url;
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(show.transition, 'camera-Fade');
  assert.equal(behind.src, first);
  assert.notEqual(behind.src, show.url);
  assert.ok(!behind.removed);
  show.finishTransition();
  assert.ok(behind.removed);
  const second = show.url;
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(behind.src, second);
  show.step(1);
  assert.ok(behind.removed);
  await new Promise(setImmediate);
  assert.equal(show.transition, '');
  assert.equal(show.current.id, 'd');
});

test('cut and reduced motion both replace a photo directly', async (t) => {
  const files = Array.from('abc', (id) => ({ level: 'photo', id }));
  const show = bufferedShow(t, files);
  const original = choices[1];
  t.after(() => {
    choices[1] = original;
  });
  choices[1] = 3;
  await show.show();
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(show.current.id, 'b');
  assert.equal(show.transition, '');
  choices[1] = 2;
  global.matchMedia = () => ({ matches: false });
  t.mock.timers.tick(5000);
  await new Promise(setImmediate);
  assert.equal(show.current.id, 'c');
  assert.equal(show.transition, '');
});
