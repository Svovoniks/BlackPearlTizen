import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { mkdirSync, mkdtempSync, copyFileSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { strToU8, zipSync } from 'fflate';
import { pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { build } from 'esbuild';

test(
  'LAN enrollment, TV browsing, phone command routing, playback and revocation',
  { timeout: 120000 },
  async (t) => {
    mkdirSync('artifacts', { recursive: true });
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-f',
      'lavfi',
      '-i',
      'testsrc2=size=960x540:rate=24:duration=40',
      '-f',
      'lavfi',
      '-i',
      'anullsrc=channel_layout=stereo:sample_rate=48000',
      '-shortest',
      '-c:a',
      'aac',
      '-c:v',
      'libx264',
      '-preset',
      'ultrafast',
      '-threads',
      '3',
      '-y',
      'artifacts/reel.mp4'
    ]);
    // Keep the embedded SubRip positioning tags intact through the PC's real extraction path.
    writeFileSync(
      'artifacts/reel.srt',
      [
        '1',
        '00:00:00,000 --> 00:00:15,000',
        '{\\an8}<i>Platform four</i>',
        '',
        '2',
        '00:00:00,000 --> 00:00:15,000',
        'Where are you going?',
        '',
        '3',
        '00:00:00,000 --> 00:00:15,000',
        '{\\an1}Please wait behind the yellow line.',
        ''
      ].join('\n')
    );
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-i',
      'artifacts/reel.mp4',
      '-i',
      'artifacts/reel.srt',
      '-map',
      '0',
      '-map',
      '1',
      '-c',
      'copy',
      // Keep encoder delay from growing a 40-second clip into an empty eleventh HLS segment.
      '-avoid_negative_ts',
      'disabled',
      '-y',
      'artifacts/reel.mkv'
    ]);
    execFileSync('ffmpeg', [
      '-loglevel',
      'error',
      '-i',
      'public/icon.png',
      '-frames:v',
      '1',
      '-y',
      'artifacts/poster.jpg'
    ]);
    // Exercise the real PC planner, downloader, verifier, ready handshake and installer arguments.
    // The SDK stand-in records calls locally. It cannot contact or modify a TV.
    const temp = mkdtempSync(resolve(tmpdir(), 'bp-update-'));
    t.after(() => rmSync(temp, { force: true, recursive: true }));
    const feed = resolve(temp, 'feed'),
      keys = resolve(temp, 'keys');
    execFileSync(process.execPath, ['tools/create-keys.mjs', keys]);
    const xml = readFileSync('dist/config.xml', 'utf8').replace(
      /(<widget [^>]*?version=")[^"]+/,
      (_, prefix) => prefix + '9.8.7'
    );
    const mock = resolve(temp, 'widget.wgt');
    writeFileSync(
      mock,
      zipSync({
        'config.xml': strToU8(xml),
        'author-signature.xml': strToU8('fixture'),
        'signature1.xml': strToU8('fixture')
      })
    );
    execFileSync(process.execPath, ['tools/release.mjs', mock, resolve(keys, 'release-key.pem'), feed]);
    copyFileSync(resolve(keys, 'release-public.pem'), resolve(feed, 'release-public.pem'));
    const sdk = resolve(temp, process.platform === 'win32' ? 'sdk.bat' : 'sdk');
    const calls = resolve(temp, 'calls.txt');
    writeFileSync(
      sdk,
      process.platform === 'win32'
        ? '@echo off\r\necho %* >> "%BP_TEST_LOG%"\r\necho installed successfully\r\n'
        : '#!/bin/sh\necho "$@" >> "$BP_TEST_LOG"\necho installed successfully\n',
      { mode: 0o700 }
    );
    const host = spawn(
      'dotnet',
      [
        'test/Host/bin/Debug/net10.0/Host.dll',
        resolve('artifacts/reel.mkv'),
        resolve('artifacts/poster.jpg'),
        feed,
        sdk
      ],
      {
        env: {
          ...process.env,
          BP_TEST_LOG: calls,
          BLACKPEARL_DIAGNOSTICS: resolve('artifacts/diag'),
          BLACKPEARL_FFMPEG: process.env.BLACKPEARL_FFMPEG || '/usr/bin/ffmpeg',
          BLACKPEARL_DATA: resolve('artifacts/scratch')
        }
      }
    );
    t.after(async () => {
      if (host.exitCode !== null) return;
      host.stdin.end('quit\n');
      const timer = setTimeout(() => host.kill(), 3000);
      await once(host, 'exit');
      clearTimeout(timer);
    });
    host.stderr.on('data', (data) => console.error(data.toString()));
    const lines = createInterface({ input: host.stdout });
    const [ready] = await once(lines, 'line');
    const [, port, pcId, phoneId, secret] = ready.split(' ');
    assert.ok(port);
    const logs = [];
    lines.on('line', (line) => {
      logs.push(line);
      console.log(line);
    });
    const browser = await chromium.launch({
      channel: 'chrome'
    });
    t.after(() => browser.close());
    const tv = await browser.newPage({ viewport: { width: 1280, height: 720 } });
    tv.setDefaultTimeout(20000);
    tv.on('pageerror', (e) => console.error(e));
    tv.on('console', (m) => {
      if (m.type() === 'error' && !m.text().includes('ERR_FILE_NOT_FOUND')) console.error(m.text());
    });
    const url = pathToFileURL(resolve('dist/index.html')).href;
    const address = '127.0.0.1:' + port;
    await tv.addInitScript(() => {
      window.screenSaverChanges = [];
      window.webapis = {
        appcommon: {
          AppCommonScreenSaverState: { SCREEN_SAVER_OFF: 0, SCREEN_SAVER_ON: 1 },
          setScreenSaver: (state) => window.screenSaverChanges.push(state)
        },
        widgetdata: {
          read: (cb) => cb(sessionStorage.testPair),
          write: (s, cb) => {
            sessionStorage.testPair = s;
            cb();
          },
          remove: (cb) => {
            sessionStorage.clear();
            cb();
          }
        }
      };
    });
    await tv.goto(url);
    await tv.locator('input').first().waitFor();
    await tv.screenshot({ path: 'artifacts/setup.png' });
    await tv.locator('input').first().fill(address);
    const ime = (code) =>
      tv.evaluate(
        (keyCode) =>
          document.activeElement.dispatchEvent(
            new KeyboardEvent('keydown', { keyCode, bubbles: true, cancelable: true })
          ),
        code
      );
    await ime(65376);
    assert.equal(
      await tv
        .locator('input')
        .nth(1)
        .evaluate((e) => e === document.activeElement),
      true
    );
    await ime(65376);
    assert.equal(await tv.getByText('Show pairing code').evaluate((e) => e === document.activeElement), true);
    await tv.keyboard.press('Enter');
    const code = (await tv.locator('code').innerText()).replaceAll(' ', '');
    assert.match(code, /^[a-f0-9]{32}$/);
    const phone = await browser.newPage();
    await phone.goto(url);
    const bundle = await build({
      entryPoints: ['src/link.ts'],
      bundle: true,
      write: false,
      format: 'iife',
      globalName: 'Phone',
      define: { __VERSION__: '"0.1.0"' }
    });
    await phone.addScriptTag({ content: bundle.outputFiles[0].text });
    await phone.evaluate(
      ({ address, pcId, phoneId, secret }) =>
        new Promise((ok, no) => {
          window.link = new Phone.Link(
            address,
            'Controller',
            '',
            { address, pcId, phoneId, secret },
            (m) => {
              if (m.type === 'connected') ok(true);
            },
            no,
            true
          );
        }),
      { address, pcId, phoneId, secret }
    );
    const ask = (type, data = {}) => phone.evaluate(([type, data]) => window.link.ask(type, data), [type, data]);
    const hostCommand = async (action) => {
      host.stdin.write(action + '\n');
      for (let i = 0; i < 40 && !logs.includes(action); i++) await new Promise((r) => setTimeout(r, 50));
      assert.ok(logs.includes(action));
    };
    await hostCommand('deny');
    await assert.rejects(ask('tv-enroll', { code }));
    await assert.rejects(ask('tv-targets'));
    await hostCommand('allow');
    await ask('tv-enroll', { code });
    await tv.getByText('Studio', { exact: true }).waitFor();
    await tv.locator('.art img').first().waitFor();
    await tv.screenshot({ path: 'artifacts/home.png' });
    await tv.reload();
    await tv.getByText('Studio', { exact: true }).waitFor();
    const targets = async () => (await ask('tv-targets')).targets;
    const [target] = await targets();
    assert.ok(target.session);
    const send = (action, value) => ask('tv-command', { id: target.id, session: target.session, action, value });
    await assert.rejects(ask('tv-command', { id: target.id, session: 'stale', action: 'toggle' }));
    await tv.evaluate(() => {
      const clock = Date.now;
      Date.now = () => clock() + 100000;
    });
    await hostCommand('enroll-updates');
    await tv.getByText('Installing the TV update…').waitFor();
    const receipt = resolve(feed, target.id + '.installed');
    for (let i = 0; !existsSync(receipt) && i < 80; i++) await new Promise((r) => setTimeout(r, 50));
    assert.equal(readFileSync(receipt, 'utf8'), '9.8.7');
    const runs = readFileSync(calls, 'utf8')
      .trim()
      .split(/\r?\n/)
      .map((s) => s.trim());
    assert.match(runs[0], /^connect [0-9.]+:26101$/);
    assert.equal(runs[1], 'install -s ' + runs[0].slice(8) + ' -n BlackPearl.wgt -- .');
    await assert.rejects(send('play', { id: 'id1' }));
    host.stdin.write('resume\n');
    await tv.getByText('Update deferred.').waitFor();
    await tv.getByRole('button', { name: 'Search', exact: true }).click();
    const query = tv.getByRole('textbox', { name: 'Search' });
    await query.fill('Cinema 42');
    await ime(65385);
    assert.equal(await tv.locator('form button').evaluate((e) => e === document.activeElement), true);
    await query.focus();
    await ime(65376);
    await tv.locator('.card').filter({ hasText: 'Cinema 42' }).waitFor();
    await send('search', 'Tidal light');
    await tv.getByText('Tidal light', { exact: true }).first().waitFor();
    await tv.keyboard.press('Enter');
    await tv.locator('.detail .art img').waitFor();
    for (const width of [1920, 1280]) {
      await tv.setViewportSize({ width, height: (width * 9) / 16 });
      assert.ok(
        await tv.locator('.detail [data-focus="play"]').evaluate((button) => {
          const css = getComputedStyle(button);
          const edge = parseFloat(css.outlineWidth) + parseFloat(css.outlineOffset);
          const rect = button.getBoundingClientRect(),
            box = button.parentElement.getBoundingClientRect();
          return (
            document.activeElement === button &&
            edge > 0 &&
            rect.left - edge >= box.left &&
            rect.bottom + edge <= box.bottom
          );
        }),
        'Play focus ring fits inside its scroll container at ' + width
      );
    }
    await tv.screenshot({ path: 'artifacts/detail.png' });
    await tv.keyboard.press('Escape');
    await tv.getByText('Shows', { exact: true }).click();
    await tv.locator('.card').filter({ hasText: 'Beacon' }).first().waitFor();
    await tv.keyboard.press('Enter');
    await tv
      .locator('.card')
      .filter({ hasText: /season 1/i })
      .first()
      .waitFor();
    await tv.keyboard.press('Enter');
    await tv.locator('.card').filter({ hasText: 'Signal 1' }).first().waitFor();
    await tv.keyboard.press('ArrowRight');
    await tv.keyboard.press('Enter');
    await tv.locator('.detail').filter({ hasText: 'Signal 2' }).waitFor();
    await tv.keyboard.press('Escape');
    await tv.getByText('Queues', { exact: true }).first().click();
    await tv.locator('.card').filter({ hasText: 'Weeknight' }).click();
    await tv.locator('.card').nth(2).waitFor();
    assert.equal(await tv.locator('.card').count(), 3);
    await tv.getByText('Films', { exact: true }).click();
    await tv.getByText('Next page').click();
    await tv.getByText('2 / 2').waitFor();
    // Let the first video end without another keypress. The next video should
    // dismiss its own controls even after the initial hide timer has expired.
    await send('play', { id: 'id2', positionMs: 38000, queue: { id: 'q1', index: 1 } });
    await tv.getByText(/Up next in/).waitFor();
    const saverAfterEnd = await tv.evaluate(() => window.screenSaverChanges.at(-1));
    await tv.locator('.dock').getByText('Tidal light', { exact: true }).waitFor({ timeout: 30000 });
    await tv.waitForFunction(() => {
      const video = document.querySelector('video');
      return !video.paused && video.currentTime > 5.5 && video.currentTime < 20;
    });
    assert.equal(await tv.locator('.dock').count(), 0, 'Autoplay must dismiss the controls without input');
    assert.equal(saverAfterEnd, 1, 'End of video restores screen protection');
    assert.equal(
      await tv.evaluate(() => window.screenSaverChanges.at(-1)),
      0,
      'Playing suppresses the screensaver'
    );
    await send('stop');
    await tv.locator('header').waitFor();
    assert.equal(await tv.evaluate(() => window.screenSaverChanges.at(-1)), 1, 'Stop restores screen protection');
    await send('play', { id: 'id1', positionMs: 0 });
    await tv.waitForFunction(() => document.querySelector('video').currentTime > 0.5);
    host.stdin.write('prepare\n');
    await send('toggle');
    assert.equal(await tv.getByText('Installing the TV update…').count(), 0);
    assert.equal(await tv.locator('video').evaluate((v) => v.paused), true);
    await tv.waitForFunction(() => window.screenSaverChanges.at(-1) === 1);
    await send('subtitle', 0);
    const sign = tv.locator('.caption').filter({ hasText: 'Platform four' });
    const dialogue = tv.locator('.caption').filter({ hasText: 'Where are you going?' });
    assert.equal(await sign.textContent(), 'Platform four');
    assert.equal(await dialogue.textContent(), 'Where are you going?');
    const height = tv.viewportSize().height;
    assert.ok((await sign.boundingBox()).y < height * 0.2);
    assert.ok((await dialogue.boundingBox()).y > height * 0.5);
    const warning = tv.locator('.caption').filter({ hasText: 'Please wait behind the yellow line.' });
    const first = await dialogue.boundingBox();
    const second = await warning.boundingBox();
    assert.ok(
      first.y + first.height <= second.y || second.y + second.height <= first.y,
      'left and center subtitles in the same band must stack'
    );
    assert.equal(await warning.evaluate((el) => getComputedStyle(el).textAlign), 'left');
    await tv.screenshot({ path: 'artifacts/playing.png' });
    await send('subtitle', -1);
    assert.equal(await tv.locator('.caption').count(), 0, 'turning subtitles off clears all lines while paused');
    await send('seek', 18000);
    await send('toggle');
    await tv.waitForFunction(() => document.querySelector('video').currentTime > 18.3);
    await tv.waitForFunction(() => window.screenSaverChanges.at(-1) === 0);
    await phone.close();
    await tv.waitForFunction(() => document.querySelector('video').currentTime > 19.5);
    const savedAt = await tv.locator('video').evaluate((v) => v.currentTime * 1000);
    await tv.keyboard.press('Escape');
    await tv.locator('header').waitFor();
    const saved = () =>
      logs.some((m) => /^progress \d+ True/.test(m) && Math.abs(Number(m.split(' ')[1]) - savedAt) < 1000);
    for (let i = 0; !saved() && i < 40; i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(saved(), 'PC receives final position within one second of stop');
    await tv.getByText('Home', { exact: true }).first().click();
    await tv.getByText('Continue watching', { exact: true }).waitFor();
    await tv.locator('.card').filter({ hasText: 'Tidal light' }).first().click();
    await tv.getByText(/Resume ·/).click();
    await tv.waitForFunction(() => {
      const video = document.querySelector('video');
      return !video.paused && video.currentTime > 18;
    });
    await tv.keyboard.press('Escape');
    host.stdin.write('revoke\n');
    await tv.getByText('Change address').waitFor();
  }
);
