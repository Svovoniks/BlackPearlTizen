import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/media.ts'],
  bundle: true,
  format: 'esm',
  write: false
});
const { Media } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

const chunk = 262144;
function transport() {
  const requests = [];
  const channel = { readyState: 'open', send: (msg) => requests.push(JSON.parse(msg)) };
  const media = new Media(channel);
  function reply(index, total, length = Math.min(total - requests[index].offset, chunk)) {
    const { id } = requests[index];
    for (let at = 0; at < length; at += 16384) {
      const frame = new ArrayBuffer(24 + Math.min(16384, length - at));
      const view = new DataView(frame);
      for (const [i, value] of [id, at, length, 0, total, 0].entries()) view.setUint32(i * 4, value, true);
      new Uint8Array(frame, 24).fill(index + 1);
      channel.onmessage({ data: frame });
    }
  }
  return { requests, media, reply };
}

test('stream reads overlap by one chunk and assemble in byte order even with reversed replies', async () => {
  const { requests, media, reply } = transport();
  const data = media.get('stream/abc/0', new AbortController().signal);
  const size = 2 * chunk + 123;
  reply(0, size);
  await new Promise(setImmediate);
  assert.deepEqual(
    requests.map((r) => r.offset),
    [0, chunk, 2 * chunk]
  );
  reply(2, size);
  reply(1, size);
  const bytes = new Uint8Array(await data);
  assert.equal(bytes.length, size);
  assert.deepEqual([bytes[chunk - 1], bytes[chunk], bytes[2 * chunk], bytes.at(-1)], [1, 2, 3, 3]);
});

test('aborting a seek cancels both pending pieces, and a changed resource rejects', async () => {
  const { requests, media, reply } = transport();
  const ctrl = new AbortController();
  const data = media.get('stream/abc/1', ctrl.signal);
  reply(0, chunk * 4);
  await new Promise(setImmediate);
  ctrl.abort();
  await assert.rejects(data, /cancelled/);
  assert.deepEqual(
    requests.filter((r) => r.type === 'cancel').map((r) => r.id),
    [2, 3]
  );
  const changed = media.get('stream/abc/2', new AbortController().signal);
  reply(5, chunk + 20);
  await new Promise(setImmediate);
  reply(6, chunk + 10);
  await assert.rejects(changed, /Resource changed/);
});
