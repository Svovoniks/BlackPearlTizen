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
const { append, more, shelf, fits, drawPick, deck } = await import(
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
  assert.equal((await drawPick(link, { pool: 1, length: 1, kind: 1, pick }, [], () => true)).id, 'new');
});
