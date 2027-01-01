import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import assert from 'node:assert/strict';
import { test } from 'node:test';

test('offline TV preview supports the remote, menus and a mixed slideshow', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 910 } });
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  p.setDefaultTimeout(5500);
  const preview = resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html');
  await p.goto(pathToFileURL(preview).href);
  const f = p.frameLocator('#tv');
  const control = (id) => f.locator('[data-focus="' + id + '"]');
  const visit = async (label) => {
    await p.locator('#jump').selectOption({ label });
  };
  const remote = (key) => p.locator('[data-key="' + key + '"]').click();
  await f.locator('main, .camera-viewer').first().waitFor();
  await visit('Camera roll');
  await f.locator('.camera-grid img').nth(6).waitFor();
  await control('camera-select').click();
  await remote('OK');
  await remote('Right');
  await remote('OK');
  await f.getByText('2 selected', { exact: true }).waitFor();
  await control('camera-settings').click();
  await remote('OK');
  await f.locator('.slide-menu').waitFor();
  await remote('Down');
  await remote('OK');
  assert.match(await control('slide-0').innerText(), /8 s/);
  await control('slide-0').click();
  await control('slide-value-1').click();
  await control('slide-1').click();
  await control('slide-value-2').click();
  await control('slide-2').click();
  assert.equal(await p.locator('#notes, textarea, #mark, #saved, #info').count(), 0);
  await f.locator('.slide-menu').waitFor();
  await remote('Back');
  await control('camera-start').click();
  await f.locator('.camera-viewer img').waitFor();
  assert.match(await f.locator('.camera-controls strong').innerText(), /1 \/ 6/);
  await remote('Right');
  await remote('Right');
  const video = f.locator('video');
  const waitForFrames = () =>
    p.waitForFunction(() => {
      const v = document.querySelector('#tv').contentDocument.querySelector('video');
      return (
        !v.hidden &&
        v.currentSrc.startsWith('data:video/webm;') &&
        v.videoWidth > 0 &&
        v.currentTime > 0.25 &&
        v.getVideoPlaybackQuality().totalVideoFrames > 2
      );
    });
  await waitForFrames();
  await remote('OK');
  await f.getByText('Play', { exact: true }).waitFor();
  const pausedAt = await video.evaluate((v) => {
    // Inspect the first animated frame, before the new photo covers the clip.
    document.addEventListener('animationstart', function sampleVideoTransition(event) {
      if (event.animationName !== 'slide-in' || !event.target.matches('.camera-viewer img')) return;
      // The next photo-to-photo transition has no canvas. Keep this first sample
      // even if the test driver reads it more than one photo interval later.
      document.removeEventListener('animationstart', sampleVideoTransition);
      const old = document.querySelector('canvas.camera-held-frame');
      const pixels = old?.getContext('2d').getImageData(old.width / 2, old.height / 2, 1, 1).data;
      v.dataset.overlap = String(!!pixels && pixels[0] + pixels[1] + pixels[2] > 0);
    });
    // Capture the native event before the slideshow clears the media source.
    v.addEventListener(
      'ended',
      (e) => {
        v.dataset.finished = String(e.isTrusted && v.ended);
        const ended = performance.now();
        // Sample from the media event itself. Querying the large preview iframe
        // from the test process can take most of the two-second hold.
        setTimeout(() => {
          v.dataset.holding = String(v.ended && !v.hidden && v.videoWidth > 0);
        }, 750);
        const observer = new MutationObserver(() => {
          if (v.hasAttribute('src')) return;
          v.dataset.heldMs = String(performance.now() - ended);
          observer.disconnect();
        });
        observer.observe(v, { attributeFilter: ['src'] });
      },
      { capture: true, once: true }
    );
    return v.currentTime;
  });
  await p.waitForTimeout(250);
  assert.equal(await video.evaluate((v) => v.currentTime), pausedAt);
  await remote('Down');
  await f.locator('video[data-holding="true"]').waitFor({ state: 'attached', timeout: 7500 });
  await f.locator('.camera-viewer img[alt="04 Evening light.jpg"]').waitFor();
  assert.ok(Number(await video.getAttribute('data-held-ms')) >= 2000);
  assert.equal(await video.getAttribute('data-finished'), 'true');
  await f.locator('video[data-overlap]').waitFor({ state: 'attached' });
  assert.equal(await video.getAttribute('data-overlap'), 'true');
  await f.locator('.camera-held-frame').waitFor({ state: 'detached' });
  assert.equal(await video.getAttribute('src'), null);
  await remote('Back');
  await f.locator('.camera-grid').waitFor();
  await visit('Slideshow settings');
  await control('slide-0').click();
  await control('slide-value-7').click();
  await p.reload();
  await f.locator('main, .camera-viewer').first().waitFor();
  await visit('Slideshow settings');
  assert.match(await control('slide-0').innerText(), /30 s/);
  await visit('Home');
  await f.locator('.home .card').first().waitFor();
  for (const label of ['Details', 'Series', 'Player', 'Setup', 'My Camera', 'Camera roll']) {
    await visit(label);
    await p.waitForTimeout(180);
    assert.ok((await f.locator('#app').innerText()).length > 0);
  }
  // Visiting the simulated movie player must leave native camera playback usable.
  await f.getByText('04 In the garden.webm', { exact: true }).click();
  await waitForFrames();
  await remote('Up');
  await f.locator('[data-focus="file-roll1"]:focus').waitFor();
  assert.equal(await video.getAttribute('src'), null);
  assert.deepEqual(errors, []);
});

test('player languages use normal remote controls and repeat stays icon-only at a fixed size', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 910 } });
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('#app').waitFor();
  const visit = (label) => p.locator('#jump').selectOption({ label });
  const key = (dir, delay = 35) => p.keyboard.press('Arrow' + dir, { delay });
  const select = () => p.keyboard.press('Enter');
  const focused = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  const audio = f.locator('#current-audio');
  const subtitles = f.locator('#current-subtitle');
  await visit('Player');
  await focused('toggle');
  assert.match(await audio.innerText(), /^Japanese\s+5\.1$/);
  assert.equal(await subtitles.innerText(), 'English');
  assert.ok(
    await audio
      .locator('span')
      .first()
      .evaluate((el) => el.scrollWidth <= el.clientWidth)
  );
  for (let i = 0; i < 3; i++) await key('Right');
  await focused('audio');
  // With shortcuts off, a long Right still navigates and never selects.
  await key('Right', 830);
  await focused('subtitle');
  assert.equal(await f.locator('.tray').count(), 0);
  await key('Left');
  await select();
  await focused('option');
  await key('Left', 830);
  await focused('option');
  await key('Down');
  await p.keyboard.press('Escape');
  await focused('audio');
  assert.match(await audio.innerText(), /^Japanese/);
  await select();
  await key('Down');
  await select();
  await focused('audio');
  assert.match(await audio.innerText(), /^English\s+Stereo$/);
  await key('Right');
  await focused('subtitle');
  await select();
  await key('Down');
  await select();
  await focused('subtitle');
  assert.match(await subtitles.innerText(), /^English\s+SDH$/);
  await select();
  await f.locator('.options button:focus[aria-pressed=true]').filter({ hasText: 'SDH' }).waitFor();
  await key('Up');
  await key('Up');
  await select();
  await focused('subtitle');
  assert.equal(await subtitles.innerText(), 'Off');
  assert.equal(await f.locator('.caption').count(), 0);

  const repeat = f.locator('[data-focus=loop]');
  const bounds = () => repeat.evaluate((button) => button.getBoundingClientRect().toJSON());
  const original = await bounds();
  const icons = new Set();
  const checkRepeat = async (mode) => {
    assert.equal(await repeat.innerText(), '');
    assert.equal(await repeat.getAttribute('aria-label'), 'Loop · ' + mode);
    assert.deepEqual(await bounds(), original);
    icons.add(await repeat.locator('path').getAttribute('d'));
  };
  await checkRepeat('Off');
  await key('Right');
  await key('Right');
  await focused('loop');
  await select();
  await checkRepeat('All');
  await repeat.click();
  await checkRepeat('One');
  assert.equal(icons.size, 3);
  await f.evaluate(() => window.TvReview.command({ controller: 'phone', request: 1, action: 'loop' }));
  await checkRepeat('Off');

  await visit('Controls');
  const shortcuts = f.locator('[data-focus=hold-actions]');
  assert.equal(await shortcuts.getAttribute('aria-checked'), 'false');
  await shortcuts.click();
  await visit('Subtitles');
  await key('Down');
  await key('Left', 830);
  await focused('subtitle');
  assert.equal(await subtitles.innerText(), 'English');
  await key('Right', 830);
  await f.locator('.options button').filter({ hasText: 'German' }).click();
  await focused('subtitle');
  assert.equal(await subtitles.innerText(), 'German');
});

test('four arrows cover recursive playback, settings and folder selection with default preferences', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(6000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  const preview = resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html');
  await p.goto(pathToFileURL(preview).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Camera roll' });
  const focused = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  const key = (dir, delay = 35) => p.keyboard.press('Arrow' + dir, { delay });
  const move = async (...dirs) => {
    for (const dir of dirs) await key(dir);
  };
  const select = () => key('Right', 850);
  const back = () => key('Left', 850);
  const count = async (i, total) =>
    f
      .locator('.camera-controls strong')
      .filter({ hasText: i + ' / ' + total })
      .waitFor();
  await focused('first');
  await move('Up', 'Right', 'Right', 'Right', 'Right', 'Right');
  await focused('camera-start');
  await select();
  await count(1, 15);
  const bar = f.locator('.camera-controls');
  for (const [dir, label] of Object.entries({ Up: 'Back', Left: 'Previous', Down: 'Pause', Right: 'Next' }))
    assert.equal(await bar.locator('[aria-keyshortcuts="Arrow' + dir + '"]').innerText(), label);
  await bar.waitFor({ state: 'hidden' });
  await key('Down');
  await bar.getByText('Play', { exact: true }).waitFor();
  await key('Down');
  await bar.getByText('Pause', { exact: true }).waitFor();
  await key('Right');
  await count(2, 15);
  await key('Left');
  await count(1, 15);
  await key('Up');
  await focused('camera-start');
  await key('Left');
  await select();
  await focused('slide-0');
  await select();
  await key('Down');
  await select();
  assert.match(await f.locator('[data-focus="slide-0"]').innerText(), /8 s/);
  await select();
  await key('Up');
  await back();
  await focused('slide-0');
  assert.match(await f.locator('[data-focus="slide-0"]').innerText(), /8 s/);
  await back();
  await focused('camera-settings');
  await key('Left');
  await select();
  await focused('first');
  await select();
  await key('Right');
  await select();
  await f.getByText('2 selected', { exact: true }).waitFor();
  await back();
  await focused('camera-select');
  await move('Right', 'Right');
  await select();
  await count(1, 6);
  await key('Left');
  await count(6, 6);
  await bar.getByText(/06 Ripples/).waitFor();
  await key('Up');
  await focused('camera-start');

  await p.locator('#jump').selectOption({ label: 'My Camera' });
  await focused('first');
  await move('Up', 'Right', 'Right', 'Right', 'Right');
  await focused('camera-start');
  await select();
  await count(1, 18 + 135); // Includes the long Road trip sample album.
  await key('Up');
  await p.locator('#jump').selectOption({ label: 'Camera roll' });
  await focused('first');
  await move('Right', 'Right', 'Right');
  await select();
  await count(1, 7);
  await key('Down');
  await count(1, 15);
  await bar.getByText(/03 At the lake/).waitFor();
  await key('Up');
  await focused('file-roll0');

  // Optional holds stay usable alongside the direct viewer arrows.
  await p.locator('#jump').selectOption({ label: 'Controls' });
  await f.locator('[data-focus="hold-actions"]').click();
  await p.locator('#jump').selectOption({ label: 'Slideshow' });
  await count(1, 6);
  await select();
  await bar.getByText('Play', { exact: true }).waitFor();
  await back();
  await f.locator('.camera-grid').waitFor();
  assert.deepEqual(errors, []);
});

test('Slide darkens the old picture as the new picture moves over it without black bars', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(6000);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Slideshow settings' });
  for (const [setting, value] of [
    [0, 1],
    [1, 2]
  ]) {
    await f.locator(`[data-focus="slide-${setting}"]`).click();
    await f.locator(`[data-focus="slide-value-${value}"]`).click();
  }
  await p.locator('#jump').selectOption({ label: 'Slideshow' });
  const overlap = await f.evaluate(
    () =>
      new Promise((resolve) => {
        const timeout = setTimeout(() => resolve(null), 5000);
        document.addEventListener('animationstart', (event) => {
          if (event.animationName !== 'slide-in') return;
          clearTimeout(timeout);
          const old = document.querySelector('img.camera-held-frame');
          const incoming = event.target;
          for (const layer of [old, incoming]) {
            for (const animation of layer.getAnimations()) {
              animation.currentTime = animation.effect.getTiming().duration / 2;
            }
          }
          resolve({
            dimming: getComputedStyle(old).filter,
            moving: incoming.getBoundingClientRect().left > 0,
            background: getComputedStyle(incoming).backgroundColor
          });
        });
      })
  );
  assert.deepEqual(overlap, { dimming: 'brightness(0.5)', moving: true, background: 'rgba(0, 0, 0, 0)' });
  await f.locator('.camera-held-frame').waitFor({ state: 'detached' });
});

test('camera sort works with arrows, retains focus and reuses previews when returning from a photo', async (t) => {
  const browser = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(5500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Camera roll' });
  const key = (dir, delay = 35) => p.keyboard.press('Arrow' + dir, { delay });
  const focus = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  const sort = f.locator('[data-focus=camera-sort]');
  const select = () => key('Right', 850);
  await f.locator('.camera-grid img').nth(6).waitFor();
  await f.evaluate(() => {
    const media = window.TvReview.host.media;
    const get = media.get.bind(media);
    window.reads = 0;
    media.get = (key, signal) => {
      if (key.endsWith('/thumb')) window.reads++;
      return get(key, signal);
    };
  });
  await key('Up');
  await key('Right');
  await focus('camera-sort');
  await select();
  await key('Down');
  await key('Left', 850);
  await focus('camera-sort');
  assert.match(await sort.innerText(), /Name A–Z/);
  await select();
  await focus('slide-value-1');
  await key('Down');
  await key('Down');
  await key('Down');
  await select();
  await focus('camera-sort');
  assert.match(await sort.innerText(), /Oldest first/);
  assert.match(await f.locator('.camera-grid strong').nth(3).innerText(), /09 Winter/);
  await key('Left');
  await key('Down');
  await focus('first');
  for (let i = 0; i < 3; i++) await key('Right');
  await select();
  await f.locator('.camera-viewer img[alt="09 Winter morning.jpg"]').waitFor();
  await key('Right');
  await f.locator('.camera-viewer img[alt="08 Footpath.jpg"]').waitFor();
  await key('Up');
  await focus('file-roll6');
  await f.locator('.camera-grid img').nth(6).waitFor();
  assert.equal(await f.evaluate(() => window.reads), 0);
  await sort.click();
  await f.getByRole('option', { name: 'Videos first' }).click();
  assert.match(await f.locator('.camera-grid strong').nth(3).innerText(), /garden.webm/);
  await sort.click();
  await f.locator('[data-focus=camera-settings]').click();
  await focus('slide-0');
  assert.match(await f.locator('[data-focus=slide-2]').innerText(), /Name/);
  await f.locator('[data-focus=camera-refresh]').click();
  await f.locator('.camera-grid').waitFor();
  assert.match(await sort.innerText(), /Videos first/);
});

test('without multi-folder support, starting a slideshow still uses its own order', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(5000);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Camera roll' });
  await f.evaluate(() => (window.TvReview.host.cameraFolders = false));
  await f.locator('[data-focus=camera-sort]').click();
  await f.getByRole('option', { name: 'Name Z–A' }).click();
  await f.getByText('07 Autumn walk.jpg', { exact: true }).click();
  await f.locator('.camera-viewer img[alt="07 Autumn walk.jpg"]').waitFor();
  await p.keyboard.press('ArrowDown');
  await f.locator('.camera-controls').getByText('1 / 7').waitFor();
  await p.keyboard.press('ArrowRight');
  await f.locator('.camera-viewer img[alt="08 Footpath.jpg"]').waitFor();
});

test('Back finds the folder after changing sort in a child, even beyond the first 60 tiles', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(5000);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Camera roll' });
  const key = (dir, delay = 35) => p.keyboard.press('Arrow' + dir, { delay });
  const select = () => key('Right', 850);
  const focus = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  await focus('first');
  await select();
  await focus('first');
  await key('Up');
  await key('Right');
  await focus('camera-sort');
  await select();
  await key('Down');
  await select();
  await key('Left', 850);
  await f.locator('.camera-title').filter({ hasText: 'Camera roll' }).waitFor();
  assert.equal(await f.locator('.camera-grid :focus strong').innerText(), 'Along the shore');

  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host);
    const folders = Array.from({ length: 120 }, (_, i) => ({
      id: 'folder' + i,
      title: 'Folder ' + String(i).padStart(3, '0'),
      level: 'folder'
    }));
    host.ask = async (kind, args) =>
      kind === 'camera' && args.folder === 'roll'
        ? { total: folders.length, entries: folders.slice(args.offset, args.offset + 100) }
        : ask(kind, args);
  });
  await f.locator('[data-focus=camera-refresh]').click();
  await f.getByText('Folder 119', { exact: true }).waitFor();
  await f.locator('[data-focus=camera-sort]').click();
  await f.getByRole('option', { name: 'Name A–Z' }).click();
  const enterFolder = async () => {
    await key('Left');
    await key('Down');
    await focus('first');
    for (let i = 0; i < 8; i++) await key('Down');
    await key('Right');
    await key('Right');
    await focus('file-folder42');
    await select();
    await focus('camera-up');
  };
  await enterFolder();
  await key('Left', 850);
  await focus('file-folder42');
  for (let i = 0; i < 9; i++) await key('Up');
  await key('Left');
  await focus('camera-sort');
  await select();
  await key('Down');
  await select();
  await key('Right');
  await focus('camera-refresh');
  await select();
  await f.getByText('Folder 119', { exact: true }).waitFor();
  await focus('camera-refresh');
  assert.equal(await f.locator('main.library').evaluate((main) => main.scrollTop), 0);
  await key('Left');
  await select();
  await key('Up');
  await select();
  await enterFolder();
  await key('Right');
  await focus('camera-sort');
  await select();
  await key('Down');
  await select();
  await key('Left', 850);
  await focus('file-folder42');
  await f.waitForFunction(() => {
    const rect = document.activeElement.getBoundingClientRect();
    return rect.top >= 0 && rect.bottom <= window.innerHeight;
  });
  assert.equal(await f.locator('.camera-grid :focus').getAttribute('data-slot'), '77');
});

test('Down from each camera header button visits the open settings before selection and files', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(5000);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  const key = (dir) => p.keyboard.press('Arrow' + dir);
  const byId = (id) => f.locator('[data-focus="' + id + '"]');
  const header = f.locator('.camera-heading button');
  const checkRow = async () => {
    for (const button of await header.all()) {
      const id = await button.getAttribute('data-focus');
      await button.focus();
      await key('Down');
      assert.equal(await f.locator('.slide-options button:focus').count(), 1, id);
      await key('Up');
      assert.equal(await f.locator('.camera-heading button:focus').count(), 1, id);
    }
  };
  await p.locator('#jump').selectOption({ label: 'Slideshow settings' });
  await byId('slide-0').waitFor();
  assert.equal(await header.count(), 6);
  await checkRow();
  await byId('camera-select').click();
  await checkRow();
  assert.doesNotMatch(await f.locator('main').innerText(), /Hold ←|Hold →|Subfolders are included/);
  await byId('camera-start').focus();
  await key('Down');
  await key('Down');
  await f.locator('[data-focus="camera-here"]:focus').waitFor();
  await p.keyboard.press('ArrowRight', { delay: 850 });
  await f.getByText('1 selected', { exact: true }).waitFor();
  await checkRow();
  await p.locator('#jump').selectOption({ label: 'My Camera' });
  await byId('camera-settings').click();
  await byId('slide-0').waitFor();
  assert.equal(await header.count(), 5);
  await checkRow();
});

test('phone movies and leaving My Camera take priority over a pending slideshow', async (t) => {
  const browser = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => browser.close());
  const p = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  const visit = (label) => p.locator('#jump').selectOption({ label });
  const phoneMovie = (request) =>
    f.evaluate(
      (request) =>
        window.TvReview.command({
          action: 'play',
          value: { id: 'a0' },
          controller: 'phone',
          request
        }),
      request
    );
  await t.test('a hidden dropdown cannot consume movie keys or Back', async () => {
    await visit('Slideshow settings');
    await f.locator('[data-focus=camera-select]').click();
    await f.locator('[data-focus=slide-0]').click();
    await f.locator('.slide-menu').waitFor();
    await phoneMovie(1);
    await f.locator('.toggle:focus').waitFor();
    await p.keyboard.press('ArrowUp');
    await f.locator('.timeline:focus').waitFor();
    await p.keyboard.press('ArrowDown');
    await f.evaluate(() => window.TvReview.input('Pause'));
    await f.locator('.toggle[aria-label="Play"]').waitFor();
    await f.evaluate(() => window.TvReview.input('Back'));
    await f.locator('[data-focus=slide-0]:focus').waitFor();
    assert.equal(await f.locator('.slide-menu').count(), 0);
  });

  await t.test('returning from a phone movie keeps Show more in view and actionable', async () => {
    await visit('Camera roll');
    await f.evaluate(() => {
      const { host } = window.TvReview;
      const ask = host.ask.bind(host);
      host.ask = async (type, fields) => {
        if (type !== 'camera' || fields.folder !== 'roll' || fields.folders) return ask(type, fields);
        const entries = Array.from({ length: 125 }, (_, i) => {
          const id = 'large-' + i;
          window.fixture.images[id] = window.fixture.images.roll0;
          return { id, title: id + '.jpg', level: 'photo' };
        });
        return { total: entries.length, entries: entries.slice(fields.offset, fields.offset + 100) };
      };
    });
    await f.locator('[data-focus=camera-refresh]').click();
    const more = f.getByRole('button', { name: 'Show more' });
    await more.focus();
    await more.scrollIntoViewIfNeeded();
    await phoneMovie(3);
    await f.locator('.toggle:focus').waitFor();
    await f.evaluate(() => window.TvReview.input('Back'));
    await more.waitFor();
    assert.ok(
      await more.evaluate((button) => {
        const rect = button.getBoundingClientRect();
        return button === document.activeElement && rect.top >= 0 && rect.bottom <= innerHeight;
      })
    );
    await p.keyboard.press('ArrowRight', { delay: 850 });
    await f.locator('[data-focus=file-large-60]:focus').waitFor();
  });

  // Delay only recursive listings, allowing the gallery itself to load normally.
  await f.evaluate(() => {
    const { host } = window.TvReview;
    const ask = host.ask.bind(host);
    host.ask = async (type, fields) => {
      if (type === 'camera' && fields.folders) await new Promise((resolve) => (window.finishListing = resolve));
      return ask(type, fields);
    };
  });
  for (const movie of [true, false]) {
    await t.test(movie ? 'a phone movie supersedes a scan' : 'holding Left leaves a root scan', async () => {
      await visit('My Camera');
      await f.locator('[data-focus=camera-start]').click();
      await f.waitForFunction(() => !!window.finishListing);
      if (movie) await phoneMovie(2);
      else await p.keyboard.press('ArrowLeft', { delay: 850 });
      await f.evaluate(async () => {
        window.finishListing();
        delete window.finishListing;
        await new Promise((resolve) => setTimeout(resolve, 0));
      });
      assert.equal(await f.locator('.camera-viewer').count(), 0);
      await f.locator(movie ? '.dock' : 'nav :focus').waitFor();
    });
  }
});

test('the camera scrollbar pages and drags through prefetched photos, then arrows resume there', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(5500);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  const visit = (label) => p.locator('#jump').selectOption({ label });
  await visit('Camera roll');
  const bar = f.locator('.camera-scroll');
  await f.locator('.camera-grid').waitFor();
  await bar.waitFor({ state: 'hidden' });
  await f.evaluate(() => {
    const media = window.TvReview.host.media;
    const get = media.get.bind(media);
    window.reads = [];
    window.peak = window.backgroundPeak = window.busyReads = 0;
    media.get = async (key, signal) => {
      if (!key.startsWith('camera/travel') || !key.endsWith('/thumb')) return get(key, signal);
      window.reads.push(key);
      window.peak = Math.max(window.peak, ++window.busyReads);
      if (window.reads.length > 20) window.backgroundPeak = Math.max(window.backgroundPeak, window.busyReads);
      try {
        await new Promise((done) => setTimeout(done, 10));
        return await get(key, signal);
      } finally {
        window.busyReads--;
      }
    };
  });
  await visit('Road trip');
  await bar.waitFor();
  const thumb = bar.locator('i');
  const track = await bar.boundingBox();
  const x = track.x + track.width / 2;
  const firstPage = await thumb.boundingBox();
  assert.ok(firstPage.height > 0 && firstPage.height < track.height / 2);
  await f.waitForFunction(() => document.querySelector('[data-slot="39"] img')?.naturalWidth);
  assert.ok(await f.evaluate(() => window.peak <= 20 && window.backgroundPeak <= 2 && window.reads.length <= 60));
  assert.equal(await f.locator('main').evaluate((el) => el.scrollTop), 0);
  await p.mouse.move(x, track.y + track.height / 2);
  await p.mouse.wheel(0, 240);
  await f.waitForFunction(() => document.querySelector('main').scrollTop >= 200);
  await p.mouse.wheel(0, -240);
  await f.waitForFunction(() => document.querySelector('main').scrollTop === 0);
  await p.mouse.click(x, track.y + track.height / 2);
  await f.waitForFunction(() => document.querySelector('main').scrollTop > 1000);
  assert.ok(
    await f.evaluate(() =>
      [...document.querySelectorAll('.camera-grid .card')].every((tile) => {
        const r = tile.getBoundingClientRect();
        return r.bottom <= 0 || r.top >= innerHeight || tile.querySelector('img').naturalWidth;
      })
    )
  );
  // scrollTop changes on pointerdown. The browser delivers the scroll
  // event (which moves the thumb) at the start of the next frame.
  await f.evaluate(() => new Promise(requestAnimationFrame));
  const grip = await thumb.boundingBox();
  assert.ok(grip.y > firstPage.y);
  await p.mouse.move(x, grip.y + grip.height / 2);
  await p.mouse.down();
  await p.mouse.move(x, track.y + track.height - 3, { steps: 9 });
  await p.mouse.up();
  await f.waitForFunction(() => {
    const main = document.querySelector('main');
    return main.scrollTop + main.clientHeight >= main.scrollHeight - 1;
  });
  const focusedSlot = () => f.locator('.camera-grid :focus').getAttribute('data-slot').then(Number);
  const slot = await focusedSlot();
  assert.ok(slot >= 40);
  await p.keyboard.press('ArrowRight', { delay: 40 });
  assert.equal(await focusedSlot(), slot + 1);
  await f.waitForFunction(() => window.reads.includes('camera/travel65/thumb') && !window.busyReads);
  await f.locator('[data-focus=camera-more]').click();
  await f.locator('[data-slot="65"] img').waitFor();
  assert.equal(await f.evaluate(() => window.reads.filter((k) => k === 'camera/travel65/thumb').length), 1);
  await f.waitForFunction(() => !document.querySelector('[data-slot="0"] img').hasAttribute('src'));
  await p.keyboard.press('ArrowRight', { delay: 850 });
  await f.locator('.camera-viewer img').waitFor();
  await p.keyboard.press('ArrowUp');
  await f.locator('[data-slot="60"]:focus img').waitFor();
  await p.keyboard.press('ArrowLeft', { delay: 850 });
  await f.locator('.camera-title').filter({ hasText: 'My Camera' }).waitFor();
  await bar.waitFor({ state: 'hidden' });
  assert.deepEqual(errors, []);
});

test('an idle camera grid warms the PC beyond Show more and yields to scrolling and playback', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(8000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  const visit = (label) => p.locator('#jump').selectOption({ label });
  await visit('Camera roll');
  await f.locator('.camera-grid').waitFor();
  await f.evaluate(() => {
    const host = window.TvReview.host;
    host.cameraWarm = false;
    const get = host.media.get.bind(host.media);
    window.warm = [];
    window.thumbs = [];
    window.cancelled = 0;
    host.media.get = async (key, signal) => {
      if (key.endsWith('/thumb')) window.thumbs.push(key);
      if (!key.endsWith('/warm')) return get(key, signal);
      window.warm.push(key);
      if (window.warm.length === 1) return new Uint8Array([2]).buffer;
      if (window.warm.length === 2 || window.hold) {
        return new Promise((_, reject) =>
          signal.addEventListener('abort', () => {
            window.cancelled++;
            reject(Error('cancelled'));
          })
        );
      }
      return get(key, signal);
    };
  });
  await visit('Road trip');
  await f.waitForFunction(() => document.querySelector('[data-slot="39"] img')?.naturalWidth);
  await p.waitForTimeout(1450);
  assert.deepEqual(await f.evaluate(() => window.warm), []);
  await f.evaluate(() => (window.TvReview.host.cameraWarm = true));
  await f.locator('[data-focus=camera-refresh]').click();
  await f.waitForFunction(() => window.warm.length === 2);
  assert.ok(
    await f.evaluate(
      () => window.warm[0] === window.warm[1] && !window.thumbs.includes(window.warm[0].replace('/warm', '/thumb'))
    )
  );
  await f.locator('main').evaluate((main) => (main.scrollTop += main.clientHeight));
  await f.waitForFunction(() => window.cancelled === 1);
  await p.waitForTimeout(500);
  assert.equal(await f.evaluate(() => window.warm.length), 2);
  await f.waitForFunction(() => window.warm.includes('camera/travel134/warm'));
  assert.ok(await f.evaluate(() => !window.thumbs.includes('camera/travel134/thumb')));
  assert.equal(await f.locator('.camera-grid .card').count(), 60);
  await f.evaluate(() => (window.hold = true));
  const count = await f.evaluate(() => window.warm.length);
  await f.locator('[data-focus=camera-refresh]').click();
  await f.waitForFunction((n) => window.warm.length > n, count);
  await f.locator('[data-slot="0"]').click();
  await f.locator('.camera-viewer img').waitFor();
  await f.waitForFunction(() => window.cancelled === 2);
  assert.deepEqual(errors, []);
});

test('camera scrollbar dismisses a picker without pulling focus back to the heading', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(3500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Road trip' });
  const track = await f.locator('.camera-scroll').boundingBox();
  const x = track.x + track.width / 2,
    y = track.y + track.height * 0.7;
  const sort = f.locator('[data-focus=camera-sort]');
  const slot = () => f.locator('.camera-grid :focus').getAttribute('data-slot').then(Number);
  for (const action of ['wheel', 'page']) {
    await f.locator('main').evaluate((el) => (el.scrollTop = 0));
    await sort.click();
    await f.locator('.slide-menu').waitFor();
    await p.mouse.move(x, y);
    if (action === 'wheel') await p.mouse.wheel(0, 1460);
    else await p.mouse.click(x, y);
    await f.locator('.slide-menu').waitFor({ state: 'hidden' });
    // Allow any competing focus animation to finish.
    await p.waitForTimeout(350);
    assert.ok(await f.locator('main').evaluate((el) => el.scrollTop >= el.clientHeight));
    const start = await slot();
    await p.keyboard.press('ArrowRight', { delay: 40 });
    assert.equal(await slot(), start + 1);
  }
});

test('failed camera thumbnails retry when entering view without repeated offscreen reads', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(3500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Road trip' });
  await f.locator('.camera-grid').waitFor();
  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host),
      get = host.media.get.bind(host.media);
    // Give two thumbnails fresh IDs even if the preview started in this folder.
    host.ask = async (kind, args) => {
      const result = await ask(kind, args);
      if (kind === 'camera' && !args.offset) for (const i of [0, 33]) result.entries[i].id = 'retry' + i;
      return result;
    };
    window.attempts = { 0: 0, 33: 0 };
    host.media.get = async (key, signal) => {
      const match = key.match(/^camera\/retry(0|33)\/thumb$/);
      if (!match) return get(key, signal);
      if (++window.attempts[match[1]] === 1) throw Error('temporary failure');
      return get(key.replace('retry', 'travel'), signal);
    };
  });
  await f.locator('[data-focus=camera-refresh]').click();
  await f.waitForFunction(() => window.attempts[33] > 0);
  const scroll = async (y) => {
    await f.locator('main').evaluate((el, top) => (el.scrollTop = top), y);
    await f.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  };
  await scroll(85);
  await scroll(175);
  assert.deepEqual(await f.evaluate(() => window.attempts), { 0: 1, 33: 1 });
  await scroll(1080);
  await f.waitForFunction(() => document.querySelector('[data-slot="33"] img')?.naturalWidth);
  await scroll(0);
  await f.waitForFunction(() => document.querySelector('[data-slot="0"] img')?.naturalWidth);
  assert.deepEqual(await f.evaluate(() => window.attempts), { 0: 2, 33: 2 });
});

test('Up taps stay quiet and the optional hold jumps once, even on a repeating remote', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(5500);
  const start = Date.now();
  await p.clock.install({ time: start });
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Controls' });
  const shortcut = f.locator('[data-focus="hold-top"]');
  assert.equal(await shortcut.getAttribute('aria-checked'), 'false');
  await shortcut.click();
  await p.locator('#offer').click();
  const last = f.locator('.home section:last-of-type .card:focus');
  await last.waitFor();
  await p.clock.pauseAt(start + 30000);
  const hint = f.locator('.hold-help');
  await p.keyboard.down('ArrowUp');
  await p.clock.runFor(400);
  assert.equal(await hint.count(), 0);
  assert.equal(await last.count(), 1);
  await p.keyboard.up('ArrowUp');
  assert.equal(await f.locator('.home section:nth-last-of-type(2) .card:focus').count(), 1);
  await p.keyboard.press('ArrowDown');
  assert.equal(await last.count(), 1);

  // Another direction cancels a pending jump. Releasing Up cannot also move one row.
  await p.keyboard.down('ArrowUp');
  await p.clock.runFor(550);
  assert.equal(await hint.textContent(), 'Hold to jump to top');
  await p.keyboard.press('ArrowDown');
  await p.keyboard.up('ArrowUp');
  await p.clock.runFor(300);
  assert.equal(await last.count(), 1);
  assert.equal(await hint.count(), 0);

  await p.keyboard.down('ArrowUp');
  await p.clock.runFor(550);
  await p.keyboard.down('ArrowUp');
  await p.clock.runFor(220);
  assert.equal(await f.locator('.hero button:focus').count(), 1);
  assert.equal(await hint.count(), 0);
  await p.keyboard.up('ArrowUp');
  await p.clock.runFor(300);
  assert.equal(await f.locator('main').evaluate((main) => main.scrollTop), 0);
  await p.keyboard.down('ArrowUp');
  await p.clock.runFor(550);
  assert.equal(await hint.count(), 0, 'No prompt when the library is already at the top');
  await p.keyboard.up('ArrowUp');
});

test('Mystery pick counts the initial title, keeps history across visits and starts fresh on filter changes', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.waitForSelector('main');
  await p.locator('#jump').selectOption({ label: 'Mystery pick' });
  const control = (id) => f.locator('[data-focus="' + id + '"]');
  const focused = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  const remote = (key) => p.locator('[data-key="' + key + '"]').click();
  const title = () => f.locator('.mystery:not(.drawing) h1').innerText();
  // Always choose the first eligible title on the first page.
  await f.evaluate(() => (Math.random = () => 0));
  await focused('draw');
  const seed = await title();
  await p.locator('#expand').click();
  await p.waitForFunction(() => document.fullscreenElement?.id === 'screen');
  await focused('draw');
  await p.evaluate(() => document.exitFullscreen());
  await remote('Right');
  await remote('Right');
  await focused('pickDetails');
  await remote('OK');
  await focused('play');
  assert.equal(await control('find-subtitles').count(), 0);
  await remote('Right');
  await focused('watch');
  await remote('Right');
  await focused('return');
  await remote('OK');
  await focused('pickDetails');
  assert.equal(await title(), seed);

  await control('draw').click();
  const second = await title();
  assert.notEqual(second, seed);
  await control('nav-Home').click();
  await f.locator('main.home').waitFor();
  await control('nav-Mystery pick').click();
  assert.equal(await title(), second);
  await control('draw').click();
  const third = await title();
  assert.equal(new Set([seed, second, third]).size, 3);
  await remote('OK');
  assert.equal(new Set([seed, second, third, await title()]).size, 4);
  await control('kind').click();
  assert.equal(await title(), second, 'Films can draw the first film again');
  await control('draw').click();
  assert.equal(await title(), seed);
});

test('Mystery pick restores the filters, result and focus across sections and ignores late draws', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(4000);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Mystery pick' });
  const control = (id) => f.locator('[data-focus="' + id + '"]');
  const press = (key) => p.keyboard.press('Arrow' + key);
  const result = () => f.locator('.mystery:not(.drawing) .mystery-copy').innerText();
  await control('pool').click();
  await control('kind').click();
  const film = await result();
  assert.match(film, /Unwatched/);
  assert.match(film, /Films/);
  assert.doesNotMatch(film, /Nothing matches/);
  // Leave and return using just the arrows. The selected filters and the
  // specific draw should survive even if Home suggests a different film.
  await press('Left');
  await press('Left');
  await press('Up');
  await press('Right');
  await f.locator('.queue:focus').waitFor();
  await press('Left');
  await press('Down');
  await press('Right');
  await f.locator('[data-focus="pool"]:focus').waitFor();
  assert.equal(await result(), film);

  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host);
    host.ask = async (type, args) => {
      if (type === 'browse' && args.unwatched && !window.releaseDraw)
        await new Promise((done) => (window.releaseDraw = done));
      return ask(type, args);
    };
  });
  await control('kind').click();
  await f.locator('.mystery.drawing').waitFor();
  await control('nav-Home').click();
  await f.locator('main.home').waitFor();
  await control('nav-Mystery pick').click();
  await f.evaluate(() => window.releaseDraw());
  assert.equal(await result(), film);
  // Marking the result can remove it from Unwatched, but leaves the filters alone.
  await control('pickDetails').click();
  await control('watch').click();
  await control('return').click();
  assert.match(await result(), /Unwatched[\s\S]*Films[\s\S]*Watch status changed/);
  // No sample film is 30 minutes or shorter.
  await control('length').click();
  const empty = await result();
  assert.match(empty, /Nothing matches/);
  await control('nav-Films').click();
  await control('nav-Mystery pick').click();
  assert.equal(await result(), empty);

  await p.locator('#jump').selectOption({ label: 'Change address' });
  await control('pc-draft').fill('192.168.1.77:47830');
  await f.locator('form button[type=submit]').click();
  await f.locator('main.home').waitFor();
  await control('nav-Mystery pick').click();
  assert.match(await result(), /Any type/);
  assert.doesNotMatch(await result(), /Nothing matches/);
});

test('detail artwork waits for the episode and orientation, falls back and drops stale reads', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  const visit = (label) => p.locator('#jump').selectOption({ label });
  await visit('Films');
  await f.locator('.grid .card').first().waitFor();
  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host),
      get = host.media.get.bind(host.media);
    window.reads = [];
    window.untilReady = [];
    document.addEventListener(
      'load',
      (ev) => {
        if (ev.target.matches?.('.detail .backdrop img'))
          window.untilReady.push(getComputedStyle(ev.target).visibility);
      },
      true
    );
    host.ask = async (type, args) => {
      if (type === 'browse' && args.season && !window.releaseSeason)
        await new Promise((done) => (window.releaseSeason = done));
      return ask(type, args);
    };
    host.media.get = async (key, signal) => {
      if (!key.endsWith('/1120')) return get(key, signal);
      window.reads.push(key);
      if (window.corrupt) {
        window.corrupt = false;
        return new ArrayBuffer(3);
      }
      if (window.delay) {
        window.delay = false;
        window.stale = signal;
        await new Promise((done) => (window.releaseImage = done));
      }
      return get(key, signal);
    };
  });
  await visit('Series');
  await f.waitForFunction(() => !!window.releaseSeason);
  await f.locator('.detail .hero h1').waitFor();
  assert.equal(await f.locator('.detail .backdrop img, .detail .backdrop b').count(), 0);
  await f.evaluate(() => window.releaseSeason());
  const portrait = f.locator('.detail .backdrop .portrait img.ready');
  await f.locator('.detail .backdrop img.ready.landscape').waitFor();
  assert.deepEqual(await f.evaluate(() => window.reads), ['art/a18-1-3/1120']);
  assert.deepEqual(await f.evaluate(() => window.untilReady), ['hidden']);
  await f.locator('[data-focus="episode0"]').click();
  await portrait.waitFor();
  await f.evaluate(() => (window.corrupt = true));
  await f.locator('[data-focus="episode2"]').click();
  await f.waitForFunction(() => window.reads.length === 4);
  await portrait.waitFor();
  assert.deepEqual(await f.evaluate(() => window.reads.slice(-2)), ['art/a18-1-3/1120', 'art/a18/1120']);
  await f.evaluate(() => (window.delay = true));
  await f.locator('[data-focus="episode0"]').click();
  await f.waitForFunction(() => !!window.releaseImage);
  await visit('Details');
  await portrait.waitFor();
  const url = await portrait.getAttribute('src');
  assert.ok(await f.evaluate(() => window.stale.aborted));
  await f.evaluate(() => window.releaseImage());
  assert.equal(await portrait.getAttribute('src'), url);
});

test('Home and Mystery prepare only the focused Play action and cancel on departure', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Films' });
  await f.locator('.grid .card:focus').waitFor();
  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host),
      get = host.media.get.bind(host.media);
    host.streamV1 = true;
    window.events = [];
    host.send = (m) => {
      if (m.type === 'discard-stream') window.events.push(m.type);
    };
    host.ask = async (type, args) => {
      if (type !== 'prepare-stream') return ask(type, args);
      window.events.push(type);
      return { kind: 'hls', streamId: args.id, durationMs: 60000, positionMs: 12000, segmentMs: 4000 };
    };
    host.media.get = async (key, signal) => {
      if (!key.startsWith('stream/')) return get(key, signal);
      window.events.push(key);
      return new ArrayBuffer(1);
    };
  });
  await p.locator('#jump').selectOption({ label: 'Home' });
  await f.locator('.hero .primary:focus').waitFor();
  await p.keyboard.press('ArrowDown');
  await p.waitForTimeout(400);
  assert.deepEqual(await f.evaluate(() => window.events), []);
  await p.keyboard.press('ArrowUp');
  await f.waitForFunction(() => window.events.length === 2);
  await p.keyboard.press('ArrowRight');
  assert.deepEqual(await f.evaluate(() => window.events), [
    'prepare-stream',
    'stream/a18-1-3/3',
    'discard-stream'
  ]);
  await f.locator('[data-focus="nav-Mystery pick"]').click();
  await f.locator('[data-focus="draw"]:focus').waitFor();
  await p.keyboard.press('ArrowRight');
  await f.waitForFunction(() => window.events.length === 5);
  await p.keyboard.press('ArrowLeft');
  assert.deepEqual(await f.evaluate(() => window.events.slice(3)), [
    'prepare-stream',
    'stream/a10/3',
    'discard-stream'
  ]);
});

test('watched menu uses normal focus, safe confirmations and one PC request per scope', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  const visit = (label) => p.locator('#jump').selectOption({ label });
  const control = (id) => f.locator('[data-focus="' + id + '"]');
  const focused = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  const arrow = (dir, delay = 40) => p.keyboard.press('Arrow' + dir, { delay });
  const select = () => arrow('Right', 830);
  const remote = (key) => p.locator('[data-key="' + key + '"]').click();
  const marks = () => f.evaluate(() => window.marks);
  const current = f.locator('.episodes .current .watch-state');
  const menu = async (target) => {
    await focused('watch-episode');
    assert.equal(await control('watch').innerText(), 'Mark ' + target);
    assert.equal(await f.locator('#watch-title').innerText(), 'Mark as ' + target);
    assert.deepEqual(await f.locator('.watch-menu > button').allInnerTexts(), [
      'This episode',
      'Season 1',
      'Entire show'
    ]);
  };
  await visit('Series');
  await focused('play');
  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host);
    window.marks = [];
    host.ask = async (type, args) => {
      if (type === 'mark-watched') {
        window.marks.push(args);
        if (window.refuse) throw Error('Permission denied');
        if (window.delayMark) await new Promise((resolve) => (window.save = resolve));
      }
      return ask(type, args);
    };
  });
  // Use just four arrows with the global shortcuts off. A tap never selects or dismisses.
  await arrow('Right');
  await arrow('Right');
  await focused('watch');
  await select();
  await menu('watched');
  assert.equal(await f.locator('.watch-menu footer, .watch-menu p, .watch-menu small').count(), 0);
  await arrow('Left');
  await arrow('Right');
  await focused('watch-episode');
  await arrow('Down');
  await select();
  await focused('watch-cancel');
  await select();
  await focused('watch-season');
  await arrow('Up');
  await arrow('Up');
  await focused('watch-close');
  await select();
  await focused('watch');
  assert.deepEqual(await marks(), []);
  await select();
  await arrow('Down');
  await select();
  await arrow('Down');
  await focused('watch-confirm');
  await f.evaluate(() => (window.delayMark = true));
  await p.keyboard.down('ArrowRight');
  await p.waitForTimeout(820);
  await p.keyboard.down('ArrowRight');
  await p.keyboard.up('ArrowRight');
  await focused('watch');
  assert.equal(await current.innerText(), 'In progress');
  assert.equal(await control('watch').innerText(), 'Mark watched');
  assert.equal(await control('watch').getAttribute('aria-busy'), 'true');
  await remote('OK');
  assert.deepEqual(await marks(), [{ id: 'a18-1-3', level: 'season', season: 1, watched: true }]);
  await f.evaluate(() => {
    window.delayMark = false;
    window.save();
  });
  await current.filter({ hasText: /^Watched$/ }).waitFor();
  assert.ok((await f.locator('.episodes .watch-state').allInnerTexts()).every((s) => s === 'Watched'));
  assert.match(await f.locator('.story .facts').innerText(), /In Perpetuity/);
  // With only one season watched, the selected episode still determines the whole-show action.
  for (const watched of [false, true]) {
    const target = watched ? 'watched' : 'unwatched';
    await focused('watch');
    await select();
    await menu(target);
    await arrow('Down');
    await arrow('Down');
    await select();
    await focused('watch-cancel');
    assert.equal(await f.locator('#watch-title').innerText(), 'Mark the entire show as ' + target + '?');
    assert.equal(await control('watch-confirm').innerText(), 'Mark ' + target);
    await arrow('Down');
    await select();
    await focused('watch');
    assert.deepEqual((await marks()).at(-1), { id: 'a18-1-3', level: 'series', watched });
    assert.equal(await f.locator('.toast').innerText(), 'Entire show marked as ' + target + '.');
    assert.equal(await current.innerText(), watched ? 'Watched' : 'Unwatched');
  }
  await control('season2').click();
  await focused('episode0');
  assert.ok((await f.locator('.episodes .watch-state').allInnerTexts()).every((s) => s === 'Watched'));

  // Back unwinds one step. A failed edit leaves the episode watched and can be retried.
  await visit('Watch menu');
  await menu('unwatched');
  await control('watch-series').click();
  await remote('Back');
  await focused('watch-series');
  await remote('Back');
  await focused('watch');
  await remote('OK');
  await f.evaluate(() => (window.refuse = true));
  await control('watch-episode').click();
  await f.getByText('Permission denied').waitFor();
  await focused('watch');
  assert.equal(await current.innerText(), 'Watched');
  await f.evaluate(() => (window.refuse = false));
  await control('watch').click();
  await control('watch-episode').click();
  assert.equal(await current.innerText(), 'Unwatched');
  assert.equal((await marks()).length, 5);
  await visit('Controls');
  assert.equal(await control('hold-actions').getAttribute('aria-checked'), 'false');
  await control('hold-actions').click();
  await visit('Watch menu');
  await menu('watched');
  await arrow('Down');
  await select();
  await arrow('Left', 830);
  await focused('watch-season');
  await arrow('Left', 830);
  await focused('watch');
  assert.equal((await marks()).length, 5);
});

test('clearing a partially watched season preserves unfinished episodes and the selected episode', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage({ viewport: { width: 1550, height: 960 } });
  p.setDefaultTimeout(4500);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.locator('main, .camera-viewer').first().waitFor();
  await p.locator('#jump').selectOption({ label: 'Watch menu' });
  const states = async () => (await f.locator('.episodes .watch-state').allInnerTexts()).slice(0, 4);
  const hold = () => p.keyboard.press('ArrowRight', { delay: 830 });
  await f.locator('[data-focus=watch-episode]:focus').waitFor();
  assert.deepEqual(await states(), ['Watched', 'Watched', 'In progress', 'Unwatched']);
  await p.keyboard.press('ArrowDown');
  await hold();
  await f.locator('[data-focus=watch-cancel]:focus').waitFor();
  assert.equal(await f.locator('#watch-title').innerText(), 'Mark Season 1 as unwatched?');
  await p.keyboard.press('ArrowDown');
  await hold();
  await f.locator('[data-focus=watch]:focus').waitFor();
  assert.deepEqual(await states(), ['Unwatched', 'Unwatched', 'In progress', 'Unwatched']);
  assert.equal(await f.locator('.episodes .current').getAttribute('data-slot'), '0');
  assert.equal(await f.locator('.toast').innerText(), 'Season 1 marked as unwatched.');
  await hold();
  assert.equal(await f.locator('#watch-title').innerText(), 'Mark as watched');
  await hold();
  await f.locator('[data-focus=watch]:focus').waitFor();
  assert.deepEqual(await states(), ['Watched', 'Unwatched', 'In progress', 'Unwatched']);
  await hold();
  await hold();
  await f.locator('[data-focus=watch]:focus').waitFor();
  assert.deepEqual(await states(), ['Unwatched', 'Unwatched', 'In progress', 'Unwatched']);
});

test('Home and detail navigation commit once, including reversals, pointer and reduced motion', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(5000);
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.waitForSelector('.home .hero');
  for (const screen of ['Home', 'Series', 'Details']) {
    if (screen !== 'Home') await p.locator('#jump').selectOption({ label: screen });
    await f.waitForSelector('.hero .primary:focus');
    const transition = await f.evaluate(async () => {
      const main = document.querySelector('main');
      const key = window.TvReview.input;
      if (main.matches('.home')) key('Down');
      const positions = new Set();
      main.addEventListener('scroll', () => positions.add(main.scrollTop));
      key('Down');
      const dest = main.scrollTop;
      const rect = document.activeElement.getBoundingClientRect();
      const effect = main.getAnimations()[0]?.effect;
      const duration = effect?.getTiming().duration;
      await new Promise((resolve) => setTimeout(resolve, 240));
      const settled = main.scrollTop;
      const count = positions.size;
      key('Up');
      key('Down');
      key('Up');
      if (main.matches('.home')) key('Up');
      await new Promise((resolve) => setTimeout(resolve, 220));
      return {
        dest,
        settled,
        duration,
        count,
        visible: rect.top >= 0 && rect.bottom <= innerHeight,
        restored: main.scrollTop === 0 && document.activeElement.matches('.hero .primary')
      };
    });
    assert.ok(transition.dest > 0 && transition.dest === transition.settled, screen);
    assert.ok(
      transition.count <= 1 && transition.duration <= 120 && transition.visible && transition.restored,
      screen
    );
  }
  await p.emulateMedia({ reducedMotion: 'reduce' });
  await f.locator('.jump').click();
  assert.ok(
    await f.evaluate(
      () =>
        document.activeElement.matches('.chapters .card') &&
        document.querySelector('.chapters').getBoundingClientRect().top === 0 &&
        !document.querySelector('main').getAnimations().length
    )
  );
  await p.keyboard.press('Escape');
  await f.locator('.home .hero .primary:focus').waitFor();
  await p.keyboard.press('ArrowDown');
  const origin = await f.locator('.rail button:focus').getAttribute('data-focus');
  await p.keyboard.press('Enter');
  await f.locator('.detail .hero .primary:focus').waitFor();
  await p.keyboard.press('Escape');
  await f.locator('.rail [data-focus="' + origin + '"]:focus').waitFor();
});

test('online subtitles use the chosen movie or episode, restore focus and switch tracks while paused', async (t) => {
  const b = await chromium.launch(process.env.CHROME_CHANNEL ? { channel: process.env.CHROME_CHANNEL } : {});
  t.after(() => b.close());
  const p = await b.newPage();
  p.setDefaultTimeout(5000);
  const errors = [];
  p.on('pageerror', (e) => errors.push(e.message));
  p.on('request', (r) => {
    if (/^https?:/.test(r.url())) errors.push(r.url());
  });
  await p.goto(pathToFileURL(resolve(process.env.TV_PREVIEW || 'artifacts/BlackPearl-TV-Test.html')).href);
  const f = p.frames()[1];
  await f.waitForSelector('main');
  const visit = (label) => p.locator('#jump').selectOption({ label });
  const remote = (key) => p.locator('[data-key="' + key + '"]').click();
  const control = (id) => f.locator('[data-focus="' + id + '"]');
  const focused = (id) => f.locator('[data-focus="' + id + '"]:focus').waitFor();
  await visit('Subtitles');
  await remote('Up');
  await remote('Up');
  await focused('find-subtitles');
  await remote('OK');
  await focused('sub-result0');
  await remote('Up');
  await remote('OK');
  await focused('sub-lang0');
  await remote('Down');
  await remote('Back');
  await focused('sub-language');
  await remote('Back');
  await focused('find-subtitles');
  await remote('Back');
  await focused('subtitle');
  await remote('OK');
  await control('find-subtitles').click();
  await control('sub-query').fill('Different title');
  await control('sub-query').press('Enter');
  await focused('sub-result0');
  assert.match(await control('sub-result0').innerText(), /Different.title/);
  await control('sub-language').click();
  await f.getByRole('button', { name: 'Spanish', exact: true }).click();
  await focused('sub-result0');
  for (let i = 0; i < 5; i++) await p.keyboard.press('ArrowDown');
  await focused('sub-result5');
  assert.ok(
    await control('sub-result5').evaluate(
      (el) => el.getBoundingClientRect().bottom <= el.parentElement.getBoundingClientRect().bottom + 1
    )
  );
  await remote('OK');
  await focused('subtitle');
  assert.match(await f.locator('#current-subtitle').innerText(), /Spanish\s+Downloaded/);
  assert.ok(await f.locator('video').evaluate((v) => v.paused && v.currentTime === 1368));
  await remote('OK');
  await f.locator('.options button:focus').filter({ hasText: 'Downloaded' }).waitFor();
  for (let i = 0; i < 7; i++) await p.keyboard.press('ArrowUp');
  await focused('find-subtitles');
  await remote('Down');
  await remote('OK');
  assert.equal(await f.locator('.caption').count(), 0);
  await visit('Series');
  await focused('play');
  assert.equal(await control('find-subtitles').count(), 0);
  await remote('Right');
  await remote('Right');
  await focused('watch');
  await remote('Right');
  await focused('return');
  await control('play').click();
  await control('subtitle').click();
  await remote('Up');
  await focused('find-subtitles');
  await remote('OK');
  await focused('sub-result0');
  assert.match(await control('sub-query').inputValue(), /S01E03/);
  await remote('OK');
  await focused('subtitle');
  assert.match(await f.locator('#current-subtitle').innerText(), /Downloaded/);
  await f.evaluate(() => window.TvReview.command({ controller: 'phone', request: 33, action: 'next' }));
  assert.equal(await f.locator('#current-subtitle').innerText(), 'Off');
  await visit('Download subtitles');
  await focused('sub-result0');
  await f.evaluate(() => {
    const host = window.TvReview.host;
    const ask = host.ask.bind(host);
    host.ask = (type, m) =>
      type === 'tv-subtitle-download'
        ? new Promise((resolve) => {
            window.finish = () => resolve({ subtitleKey: 'late', message: 'Too late' });
          })
        : ask(type, m);
  });
  await remote('OK');
  await focused('sub-back');
  await remote('Back');
  await focused('find-subtitles');
  await f.evaluate(() => window.finish());
  await focused('find-subtitles');
  assert.equal(await f.locator('.toast').count(), 0);
  await f.evaluate(() => {
    window.TvReview.host.ask = async () => ({ query: 'Sample', languages: ['fr'], results: [] });
  });
  await remote('OK');
  await f.getByText(/No subtitles found/).waitFor();
  await focused('sub-search');
  await f.evaluate(() => {
    window.TvReview.host.ask = async () => {
      throw Error('Download allowance used.');
    };
  });
  await remote('OK');
  await f.getByText('Download allowance used.').waitFor();
  await remote('Back');
  await focused('find-subtitles');
  assert.deepEqual(errors, []);
});
