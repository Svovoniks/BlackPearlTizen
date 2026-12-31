import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright';

// Exercise the packaged player's real demuxer, MSE buffers and decoder.
// Only the control link and its byte transport are replaced here.
test('TV preparation, promotion, resume, seek, cancellation and decoder fallback', async (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tv-stream-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const run = (...args) => execFileSync('ffmpeg', ['-v', 'error', '-nostdin', ...args], { cwd: dir });
  run(
    '-f',
    'lavfi',
    '-i',
    'testsrc2=size=320x180:r=24:d=30',
    '-f',
    'lavfi',
    '-i',
    'sine=d=30',
    '-c:v',
    'libx264',
    '-g',
    '48',
    '-threads',
    '2',
    '-c:a',
    'aac',
    '-movflags',
    'faststart',
    'test.mp4'
  );
  run('-i', 'test.mp4', '-c', 'copy', 'test.mkv');
  run('-i', 'test.mp4', '-t', '12', '-i', 'test.mp4', '-map', '0:v', '-map', '1:a', '-c', 'copy', 'short.mkv');
  run(
    '-i',
    'test.mp4',
    '-c:v',
    'libx264',
    '-threads',
    '2',
    '-g',
    '672',
    '-sc_threshold',
    '0',
    '-c:a',
    'copy',
    'long.mp4'
  );
  const clips = ['test.mp4', 'test.mkv', 'short.mkv', 'long.mp4'].map((name) => readFileSync(join(dir, name)));
  const browser = await chromium.launch({ channel: 'chrome' });
  t.after(() => browser.close());
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const { outputFiles } = await build({
    entryPoints: ['src/player.ts'],
    bundle: true,
    write: false,
    globalName: 'tv',
    target: 'chrome76'
  });
  await page.addScriptTag({ content: outputFiles[0].text });
  await page.exposeFunction('block', (id, index) =>
    clips[id].subarray(index * 262144, (index + 1) * 262144).toString('base64')
  );
  await page.evaluate(
    (lengths) => {
      const video = document.body.appendChild(document.createElement('video'));
      video.muted = video.hidden = true;
      let number = 0;
      const messages = (window.messages = []);
      const files = new Map();
      const link = (window.link = {
        streamV1: true,
        send(m) {
          messages.push(m);
        },
        async ask(type, fields) {
          messages.push({ type, ...fields });
          if (!fields.directAvc) throw Error('HLS requested');
          const streamId = fields.prepared || String(++number);
          files.set(streamId, fields.id);
          return {
            kind: 'direct',
            id: fields.id,
            length: lengths[fields.id],
            streamId,
            durationMs: 30000,
            positionMs: 5250,
            audioTrack: 0,
            quality: '480p'
          };
        },
        media: {
          async get(resource, signal) {
            const [, token, name] = resource.split('/');
            const data = await block(files.get(token), Number(name.slice(1)));
            if (signal.aborted) throw Error('Cancelled');
            return Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer;
          }
        }
      });
      window.player = new tv.Player(
        video,
        link,
        () => {
          video.hidden = !player.stream;
        },
        (message) => messages.push({ message })
      );
      window.item = { id: '0', playable: true };
    },
    clips.map((c) => c.length)
  );
  for (const id of ['0', '1']) {
    await page.evaluate((id) => {
      item.id = id;
      messages.length = 0;
      player.prepare(item);
      player.prepare(item);
    }, id);
    await page.waitForFunction(() => {
      const v = document.querySelector('video');
      return v.readyState >= 3 && !v.seeking && v.currentTime >= 5.2;
    });
    const state = await page.evaluate(() => {
      const v = document.querySelector('video');
      return [player.active, v.paused, v.hidden, player.status().position, messages.map((m) => m.type)];
    });
    assert.deepEqual(state, [false, true, true, 0, ['prepare-stream']]);
    await page.evaluate(() => player.open(item));
    assert.equal(await page.evaluate(() => Boolean(messages.find((m) => m.type === 'watch').prepared)), true);
    await page.waitForFunction(() => player.position > 5300 && !player.paused);
    const src = await page.evaluate(async () => {
      await player.toggle();
      const v = document.querySelector('video');
      const src = v.src;
      player.seek(26800);
      if (player.loading) throw Error('Seek replaced the player');
      return src;
    });
    const decoded = (target) =>
      page.waitForFunction(
        (target) => {
          const v = document.querySelector('video');
          return v.readyState >= 3 && !v.seeking && v.paused && Math.abs(player.position - target) < 100;
        },
        target,
        { timeout: 5000 }
      );
    await decoded(26800);
    await page.evaluate(() => {
      player.seek(2100);
      player.seek(17000);
      player.seek(4000);
    });
    await decoded(4000);
    await page.evaluate(async () => {
      await player.toggle();
      player.seek(22100);
    });
    await page.waitForFunction(() => player.position > 22300 && !player.paused);
    assert.equal(await page.evaluate(() => document.querySelector('video').src), src);
    assert.equal(await page.evaluate(() => messages.filter((m) => m.type === 'watch').length), 1);
    await page.evaluate(() => player.stop());
    assert.equal(await page.evaluate(() => document.querySelector('video').hasAttribute('src')), false);
  }
  await page.evaluate(() => {
    messages.length = 0;
    player.prepare(item);
  });
  await page.waitForFunction(() => !!document.querySelector('video').src);
  await page.evaluate(() => player.prepare());
  assert.deepEqual(await page.evaluate(() => messages.map((m) => m.type)), ['prepare-stream', 'discard-stream']);
  // Buffer an upcoming clip while the current one is still playing on
  // the TV's single video element. Only watch may replace that source.
  const before = await page.evaluate(async () => {
    messages.length = 0;
    await player.open({ id: '0' }, 0);
    const v = document.querySelector('video');
    player.prepare({ id: '1', level: 'video' });
    return { src: v.src, time: v.currentTime };
  });
  await page.waitForFunction(() => player.warm?.direct);
  const current = await page.evaluate(async () => {
    await player.warm.direct.prefetch();
    const v = document.querySelector('video');
    return { src: v.src, paused: v.paused, time: v.currentTime };
  });
  assert.equal(current.src, before.src);
  assert.equal(current.paused, false);
  assert.ok(current.time >= before.time);
  assert.deepEqual(await page.evaluate(() => messages.map((m) => m.type)), ['watch', 'prepare-stream']);
  const next = await page.evaluate(async () => {
    await player.open({ id: '1', level: 'video' }, undefined, {}, false, true);
    const v = document.querySelector('video');
    const result = [!!messages.at(-1).prepared, v.readyState >= 3, v.paused, player.stream.id];
    player.stop(false);
    return result;
  });
  assert.deepEqual(next, [true, true, true, '1']);
  // A real episode step starts at zero even when the PC has a saved position.
  const episodeSrc = await page.evaluate(async () => {
    messages.length = 0;
    await player.open({ id: '0' }, 24000);
    player.autoplay = false;
    player.stream.next = { id: '1' };
    player.stream.queue = { id: 'q', index: 3 };
    const v = document.querySelector('video');
    v.dispatchEvent(new Event('timeupdate'));
    player.autoplay = true;
    player.loop = 2;
    v.dispatchEvent(new Event('timeupdate'));
    player.loop = 0;
    if (player.warm) throw Error('Unexpected preparation');
    v.dispatchEvent(new Event('timeupdate'));
    return v.src;
  });
  await page.waitForFunction(() => player.warm?.direct);
  const prepared = await page.evaluate(async () => {
    const d = player.warm.direct;
    await d.prefetch();
    const v = document.querySelector('video');
    return [v.src, d.start, messages.map((m) => m.type), player.warm.token];
  });
  assert.deepEqual(prepared.slice(0, 3), [episodeSrc, 0, ['watch', 'prepare-stream']]);
  await page.evaluate(() => player.seek(29500));
  await page.waitForFunction(() => player.countdown > 0);
  const promoted = await page.evaluate(async () => {
    const d = player.warm.direct;
    await player.step(false);
    const watch = messages.filter((m) => m.type === 'watch').at(-1);
    const result = [watch.prepared, watch.queue, watch.queueIndex, player.direct === d, player.stream.id];
    player.stop(false);
    return result;
  });
  assert.deepEqual(promoted, [prepared[3], 'q', 4, true, '1']);
  // HLS preparation leaves the current connection alone when playback is
  // short of buffered data, and discards its segment when seeking away.
  const speculative = await page.evaluate(async () => {
    const calls = [];
    let end = 25;
    const video = {
      currentTime: 24,
      buffered: { length: 1, start: () => 20, end: () => end }
    };
    const link = {
      streamV1: true,
      send: (m) => calls.push(m.type),
      ask: async (type, f) => {
        calls.push([type, f.id, f.quality, f.audioLanguage]);
        return { streamId: 'warm', kind: 'hls', segmentMs: 4000, durationMs: 30000, positionMs: 16000 };
      },
      media: {
        get: async (key) => {
          calls.push(key);
          return new ArrayBuffer(1);
        }
      }
    };
    const p = new tv.Player(
      video,
      link,
      () => {},
      () => {}
    );
    p.stream = { durationMs: 30000, first: { id: 'first' } };
    p.hasFrame = true;
    p.lastSave = Date.now();
    p.audioHint = { audioLanguage: 'en' };
    p.loop = 1;
    video.ontimeupdate();
    if (calls.length) throw Error('Preparation competing with playback');
    end = 30;
    video.ontimeupdate();
    video.ontimeupdate();
    await Promise.resolve();
    await p.seekTo(2000);
    return calls;
  });
  assert.deepEqual(speculative, [['prepare-stream', 'first', '1080p', 'en'], 'stream/warm/0', 'discard-stream']);
  // A capability claim alone cannot guarantee actual decoder support.
  await page.evaluate(async () => {
    messages.length = 0;
    await player.open(item, 12000);
    document.querySelector('video').dispatchEvent(new Event('error'));
  });
  await page.waitForFunction(() => messages.some((m) => m.message === 'HLS requested'));
  const watches = await page.evaluate(() => messages.filter((m) => m.type === 'watch'));
  assert.equal(watches.length, 2);
  assert.equal(watches[0].directAvc, true);
  assert.equal(watches[1].directAvc, undefined);
  assert.equal(watches[1].audio, 0);
  // A 12-second audio track in a 30-second movie used to freeze the clock
  // before the video pump could append the last fragment and end the stream.
  await page.evaluate(async () => {
    messages.length = 0;
    const video = document.querySelector('video');
    video.defaultPlaybackRate = video.playbackRate = 5;
    await player.open({ id: '2', playable: true });
  });
  await page.waitForFunction(() => player.position > 16000, null, { timeout: 10000 });
  assert.equal(await page.evaluate(() => player.stream.kind), 'direct');
  await page.evaluate(async () => {
    await player.toggle();
    await player.seekTo(6000);
  });
  await page.waitForFunction(() => !player.loading && player.paused && player.position >= 5900);
  assert.equal(await page.evaluate(() => messages.filter((m) => m.type === 'watch').length), 2);
  // A buffer eviction inside a 28-second GOP must not remove the picture
  // currently being decoded. The audio clock alone would continue to tick.
  await page.evaluate(() => player.open({ id: '3', playable: true }, 0));
  await page.waitForFunction(() => player.position >= 24000, null, { timeout: 12000 });
  assert.ok(await page.evaluate(() => document.querySelector('video').webkitDecodedFrameCount > 480));
  await page.evaluate(() => player.stop());
  assert.deepEqual(errors, []);
});
