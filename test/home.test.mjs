import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { resolve } from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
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
      '0:a:0',
      '-map',
      '1',
      '-c',
      'copy',
      '-metadata:s:a:0',
      'language=jpn',
      '-metadata:s:a:1',
      'language=rus',
      '-metadata:s:s:0',
      'language=eng',
      '-metadata:s:s:0',
      'title=Full',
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
    const host = spawn(
      'dotnet',
      ['test/Host/bin/Debug/net10.0/Host.dll', resolve('artifacts/reel.mkv'), resolve('artifacts/poster.jpg')],
      {
        env: {
          ...process.env,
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
    const pageErrors = [];
    tv.on('pageerror', (e) => pageErrors.push(e.message));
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
      const start = logs.length;
      host.stdin.write(action + '\n');
      for (let i = 0; i < 40 && !logs.includes(action, start); i++) await new Promise((r) => setTimeout(r, 50));
      assert.ok(logs.includes(action, start));
    };
    await hostCommand('deny');
    await assert.rejects(ask('tv-enroll', { code }));
    await assert.rejects(ask('tv-targets'));
    await hostCommand('allow');
    await ask('tv-enroll', { code });
    await tv.getByText('Studio', { exact: true }).waitFor();
    await tv.locator('.art img').first().waitFor();
    await tv.screenshot({ path: 'artifacts/home.png' });
    const section = async (name) => tv.locator('nav').getByRole('button', { name, exact: true }).click();
    const targets = async () => (await ask('tv-targets')).targets;
    const actionsSwitch = tv.locator('[data-focus="hold-actions"]');
    const topSwitch = tv.locator('[data-focus="hold-top"]');
    await section('Settings');
    await tv.keyboard.press('ArrowRight');
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus="hold-actions"]:focus').waitFor();
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'false');
    assert.equal(await topSwitch.getAttribute('aria-checked'), 'false');
    // Moving right at the edge must never enable a disabled shortcut.
    await tv.keyboard.press('ArrowRight');
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'false');
    await tv.keyboard.press('ArrowRight', { delay: 850 });
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'false');
    // An arrow-only remote can use the phone's OK to opt in.
    const [paired] = await targets();
    await ask('tv-command', { id: paired.id, session: paired.session, action: 'key', value: 'OK' });
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'true');
    assert.equal(await topSwitch.getAttribute('aria-checked'), 'false');
    await tv.reload();
    await tv.getByText('Studio', { exact: true }).waitFor();
    await section('Settings');
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'true');
    assert.equal(await topSwitch.getAttribute('aria-checked'), 'false');
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus="address"]:focus').waitFor();
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('ArrowUp', { delay: 850 });
    await tv.locator('[data-focus="remote"]:focus').waitFor();
    await tv.keyboard.press('ArrowUp');
    await tv.keyboard.press('ArrowRight');
    await tv.keyboard.press('ArrowRight', { delay: 850 });
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'false');
    await tv.keyboard.press('ArrowRight');
    assert.equal(await actionsSwitch.getAttribute('aria-checked'), 'false');
    await tv.keyboard.press('Enter');
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('ArrowRight', { delay: 850 });
    assert.equal(await topSwitch.getAttribute('aria-checked'), 'true');
    await section('Home');
    await tv.locator('.hero').waitFor();
    const [target] = await targets();
    assert.ok(target.session);
    const send = (action, value) => ask('tv-command', { id: target.id, session: target.session, action, value });
    await assert.rejects(ask('tv-command', { id: target.id, session: 'stale', action: 'toggle' }));
    // Automatic preparation still needs the full idle period.
    const installing = tv.getByText('Installing the TV update…');
    await tv.evaluate(() => {
      const clock = Date.now;
      Date.now = () => clock() + 100000;
    });
    await hostCommand('prepare');
    await installing.waitFor();
    host.stdin.write('resume\n');
    await installing.waitFor({ state: 'hidden' });
    // Reset the idle timer with fresh input. Only the desktop click can
    // proceed now, without advancing the clock again.
    await send('key', 'Down');
    await hostCommand('prepare');
    await send('key', 'Up');
    assert.equal(await installing.count(), 0);
    // The desktop receives a fresh TV state and prompts for Manage TV without
    // using the old settings. The same TV session remains available for control.
    await hostCommand('check-without-profile');
    const prompted = () => logs.some((line) => line.startsWith('update Choose Manage TV'));
    for (let i = 0; i < 100 && !prompted(); i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(prompted());
    assert.equal((await targets())[0].session, target.session);
    assert.equal(await installing.count(), 0);
    await hostCommand('manual-prepare');
    await installing.waitFor({ timeout: 10000 });
    await assert.rejects(send('play', { id: 'id1' }));
    host.stdin.write('resume\n');
    await installing.waitFor({ state: 'hidden' });
    await tv.getByText('Update deferred.').waitFor();
    await tv.getByRole('button', { name: 'Search', exact: true }).click();
    const query = tv.getByRole('textbox', { name: 'Search' });
    // Live results should never dismiss the keyboard or replace the input.
    const original = await query.elementHandle();
    await query.pressSequentially('Cinema 4');
    await tv.locator('.card').filter({ hasText: 'Cinema 49' }).waitFor();
    await query.press('2');
    await tv.waitForFunction(() => document.querySelectorAll('.card').length === 1);
    await tv.locator('.card').filter({ hasText: 'Cinema 42' }).waitFor();
    assert.ok(await original.evaluate((e) => e === document.activeElement && e.selectionStart === 9));
    await tv.keyboard.press('ArrowDown');
    await tv.locator('.card:focus').waitFor();
    await tv.keyboard.press('ArrowUp');
    assert.ok(await original.evaluate((e) => e === document.activeElement));
    await query.fill('');
    assert.equal(await tv.locator('.card').count(), 0);
    await query.fill('Nonexistent title');
    await tv.getByText(/No matching titles/).waitFor();
    await query.fill('Cinema 42');
    await ime(65385);
    assert.equal(await tv.locator('form button').evaluate((e) => e === document.activeElement), true);
    await query.focus();
    await ime(65376);
    await tv.locator('.card').filter({ hasText: 'Cinema 42' }).waitFor();
    await send('search', 'Tidal light');
    await tv.getByText('Tidal light', { exact: true }).first().waitFor();
    await tv.keyboard.press('Enter');
    await tv.locator('.detail .backdrop img').waitFor();
    await hostCommand('manual-prepare');
    await send('key', 'Up');
    assert.equal(await installing.count(), 0);
    await tv.waitForFunction(
      () =>
        getComputedStyle(document.querySelector('.detail [data-focus=play]')).backgroundColor ===
        'rgb(244, 196, 121)'
    );
    const atTop = () => tv.waitForFunction(() => document.querySelector('main.library')?.scrollTop === 0);
    async function checkTitleScreen() {
      await tv.locator('.jump').waitFor();
      await atTop();
      // Measure once the sidebar and the down cue have settled after resizing or navigating.
      await tv.waitForFunction(() =>
        ['nav', 'main.library', '.jump', '.jump svg', '.story'].every(
          (q) => !document.querySelector(q).getAnimations().length
        )
      );
      assert.ok(
        await tv.evaluate(() => {
          const rect = (selector) => document.querySelector(selector).getBoundingClientRect();
          const title = rect('.detail .hero'),
            arrow = rect('.jump svg');
          return (
            Math.abs(title.left - rect('nav').right) < 1 &&
            title.top === 0 &&
            title.right === innerWidth &&
            title.bottom === innerHeight &&
            rect('.chapters').top >= innerHeight &&
            rect('nav').left === 0 &&
            rect('nav').width > 0 &&
            rect('nav').bottom === innerHeight &&
            Math.abs((arrow.left + arrow.right) / 2 - innerWidth / 2) < 1 &&
            arrow.top > innerHeight * 0.85 &&
            arrow.bottom < innerHeight
          );
        }),
        'The title fills the first screen alongside the visible sidebar, with Down centered on the TV.'
      );
    }
    async function toggleWatch(expected, episode) {
      const action = tv.locator('[data-focus=watch]');
      await tv.keyboard.press('Enter');
      if (episode) {
        await tv.locator('[data-focus=watch-episode]:focus').waitFor();
        await tv.keyboard.press('Enter');
      }
      const state = tv.locator('.story .watch-state');
      await state.filter({ hasText: new RegExp('^' + expected + '$') }).waitFor();
      assert.equal(await action.evaluate((button) => document.activeElement === button), true);
      assert.equal(await action.innerText(), expected === 'Watched' ? 'Mark unwatched' : 'Mark watched');
      if (episode) {
        assert.match(await tv.locator('.story .facts').innerText(), episode);
        assert.match(await tv.locator('.episodes .current strong').innerText(), episode);
        assert.equal(await tv.locator('.episodes .current .watch-state').innerText(), expected);
      } else assert.equal(await tv.locator('.story h1').innerText(), 'Tidal light');
      // Verify the change independently through the phone's connection.
      const filters = episode ? { parentId: 'ep1', season: 1 } : { query: 'Tidal light' };
      const { entries } = await ask('browse', { ...filters, page: 0 });
      assert.equal(entries.find((e) => e.id === (episode ? 'ep2' : 'id1'))?.watched, expected === 'Watched');
      await checkTitleScreen();
    }
    for (const width of [1920, 1280]) {
      await tv.setViewportSize({ width, height: (width * 9) / 16 });
      await checkTitleScreen();
      assert.ok(
        await tv.locator('.detail [data-focus="play"]').evaluate((button) => {
          const css = getComputedStyle(button);
          const edge = parseFloat(css.outlineWidth);
          const rect = button.getBoundingClientRect(),
            box = button.parentElement.getBoundingClientRect();
          return (
            document.activeElement === button &&
            edge === 0 &&
            css.backgroundColor === 'rgb(244, 196, 121)' &&
            rect.left - edge >= box.left &&
            rect.bottom + edge <= box.bottom
          );
        }),
        'Play is highlighted without a white outline at ' + width
      );
    }
    await tv.screenshot({ path: 'artifacts/detail.png' });
    await tv.keyboard.press('ArrowLeft');
    await tv.locator('nav [data-section=Search]:focus').waitFor();
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus=play]:focus').waitFor();
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus=watch]:focus').waitFor();
    await toggleWatch('Watched');
    await toggleWatch('Unwatched');
    await tv.emulateMedia({ reducedMotion: 'no-preference' });
    await tv.evaluate(() => {
      const main = document.querySelector('main');
      main.addEventListener('scroll', function record() {
        if (main.scrollTop > 0 && main.scrollTop < innerHeight) window.movedBetweenScreens = true;
        if (main.scrollTop === innerHeight) main.removeEventListener('scroll', record);
      });
    });
    await tv.keyboard.press('ArrowDown');
    await tv.locator('[data-focus=related0]:focus').waitFor();
    await tv.waitForFunction(() => document.querySelector('.chapters').getBoundingClientRect().top === 0);
    assert.ok(
      !(await tv.evaluate(() => window.movedBetweenScreens)),
      'Down commits without painting intermediate rows'
    );
    // Reverse in flight. No stale animation may move focus or finish on the wrong section.
    await tv.keyboard.press('ArrowUp');
    await tv.waitForFunction(() => document.querySelector('main').scrollTop < innerHeight);
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('ArrowUp');
    await tv.locator('[data-focus=play]:focus').waitFor();
    await checkTitleScreen();
    await tv.emulateMedia({ reducedMotion: 'reduce' });
    await tv.locator('.jump').click();
    await tv.locator('[data-focus=related0]:focus').waitFor();
    assert.equal(await tv.locator('.chapters').evaluate((e) => e.getBoundingClientRect().top), 0);
    await tv.keyboard.press('ArrowUp');
    assert.equal(await tv.locator('main').evaluate((e) => e.scrollTop), 0);
    await checkTitleScreen();
    await tv.emulateMedia({ reducedMotion: 'no-preference' });
    await tv.keyboard.press('Escape');
    await tv.locator('.card:focus').filter({ hasText: 'Tidal light' }).waitFor();
    await tv.locator('nav [data-section=Shows]').click();
    await tv.locator('.card').filter({ hasText: 'Beacon' }).first().waitFor();
    await tv.keyboard.press('Enter');
    await tv
      .locator('.seasons button')
      .filter({ hasText: /season 1/i })
      .first()
      .waitFor();
    await tv.locator('.card').filter({ hasText: 'Signal 1' }).first().waitFor();
    await tv.keyboard.press('ArrowDown');
    const season = tv.locator('[data-focus="season1"]:focus');
    await season.waitFor();
    assert.ok(
      await season.evaluate((button) => {
        const row = button.parentElement.getBoundingClientRect(),
          b = button.getBoundingClientRect();
        return (
          b.top - row.top > innerWidth * 0.015 &&
          row.bottom - b.bottom > innerWidth * 0.02 &&
          b.left - row.left > innerWidth * 0.015
        );
      }),
      'Season glow and bevel fit inside the scroll area'
    );
    assert.equal(await tv.locator('.episodes .current .watch-state').innerText(), 'Unwatched');
    await tv.keyboard.press('ArrowUp');
    await checkTitleScreen();
    await tv.keyboard.press('ArrowDown');
    await season.waitFor();
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('ArrowRight');
    await tv.keyboard.press('Enter');
    await tv.locator('.story').filter({ hasText: 'Signal 2' }).waitFor();
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus=watch]:focus').waitFor();
    await toggleWatch('Watched', /Signal 2/);
    await toggleWatch('Unwatched', /Signal 2/);
    // Read both seasons over a separate connection. The TV has only loaded season one.
    for (const [scope, firstWatched, secondWatched] of [
      ['series', true, true],
      ['season', false, true],
      ['season', true, true],
      ['series', false, false]
    ]) {
      const target = firstWatched ? 'watched' : 'unwatched';
      assert.equal(await tv.locator('[data-focus=watch]').innerText(), 'Mark ' + target);
      await tv.keyboard.press('Enter');
      assert.equal(await tv.locator('#watch-title').innerText(), 'Mark as ' + target);
      await tv.keyboard.press('ArrowDown');
      if (scope === 'series') await tv.keyboard.press('ArrowDown');
      await tv.locator('[data-focus=watch-' + scope + ']:focus').waitFor();
      await tv.keyboard.press('Enter');
      await tv.locator('[data-focus=watch-cancel]:focus').waitFor();
      const subject = scope === 'series' ? 'the entire show' : 'Season 1';
      assert.equal(await tv.locator('#watch-title').innerText(), 'Mark ' + subject + ' as ' + target + '?');
      assert.equal(await tv.locator('[data-focus=watch-confirm]').innerText(), 'Mark ' + target);
      await tv.keyboard.press('ArrowDown');
      await tv.keyboard.press('Enter');
      await tv.locator('[data-focus=watch][aria-busy=false]:focus').waitFor();
      assert.match(await tv.locator('.episodes .current strong').innerText(), /Signal 2/);
      const state = firstWatched ? 'Watched' : 'Unwatched';
      assert.deepEqual(await tv.locator('.episodes .watch-state').allInnerTexts(), [state, state]);
      for (const season of [1, 2]) {
        const { entries } = await ask('browse', { parentId: 'ep1', season, page: 0 });
        assert.equal(entries.length, 2);
        for (const entry of entries) assert.equal(entry.watched, season === 1 ? firstWatched : secondWatched);
      }
    }
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus="season2"]:focus').waitFor();
    await tv.keyboard.press('Enter');
    await tv.locator('.card').filter({ hasText: 'Signal 3' }).waitFor();
    assert.deepEqual(await tv.locator('.episodes .watch-state').allInnerTexts(), ['Unwatched', 'Unwatched']);
    await tv.keyboard.press('Escape');
    await section('Settings');
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus="address"]:focus').waitFor();
    await tv.keyboard.press('Enter');
    const draft = tv.getByRole('textbox', { name: 'PC address' });
    assert.equal(await draft.inputValue(), address);
    await draft.fill('invalid');
    await tv.keyboard.press('Enter');
    await tv.locator('[role="alert"]').waitFor();
    await tv.keyboard.press('ArrowDown');
    await tv.locator('[data-focus="address-back"]:focus').waitFor();
    await tv.keyboard.press('ArrowRight', { delay: 850 });
    await tv.locator('[data-focus="address"]:focus').waitFor();
    assert.equal((await targets())[0].session, target.session, 'Editing keeps the current PC session');
    await tv.keyboard.press('Enter');
    assert.equal(await draft.inputValue(), address);
    await draft.fill('127.0.0.1:47839');
    await ime(65385);
    await tv.locator('[data-focus="address"]:focus').waitFor();
    await tv.keyboard.press('Enter');
    assert.equal(await draft.inputValue(), address);
    await ime(65376);
    await tv.locator('.edit-address button[type="submit"]:focus').waitFor();
    await tv.keyboard.press('Escape');
    await tv.locator('[data-focus="address"]:focus').waitFor();
    await tv.keyboard.press('ArrowDown');
    await tv.keyboard.press('Enter');
    await tv.locator('[data-modal]').waitFor();
    await tv.keyboard.press('Escape');
    await tv.locator('[data-focus="remote"]:focus').waitFor();
    // No mouse, OK or Back keys are needed to reach and change a theme.
    await tv.keyboard.press('ArrowLeft');
    await tv.keyboard.press('ArrowDown');
    await tv.locator('[data-focus="theme-Amber"]:focus').waitFor();
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus="theme-Lagoon"]:focus').waitFor();
    await tv.keyboard.down('ArrowRight');
    await tv.locator('.hold-help').waitFor();
    await tv.keyboard.down('ArrowRight');
    await tv.waitForTimeout(810);
    await tv.keyboard.up('ArrowRight');
    assert.equal(await tv.evaluate(() => document.documentElement.dataset.theme), 'Lagoon');
    assert.equal(await tv.evaluate(() => JSON.parse(localStorage.getItem('tv-preferences')).theme), 'Lagoon');
    await tv.keyboard.press('ArrowLeft');
    await tv.keyboard.press('Enter');
    await section('Mystery pick');
    const pick = tv.locator('.mystery h1');
    await pick.waitFor();
    const title = await pick.textContent();
    await tv.keyboard.press('Enter');
    await tv.waitForFunction((old) => document.querySelector('.mystery h1').textContent !== old, title);
    await section('Queues');
    await tv.locator('.card').filter({ hasText: 'Weeknight' }).click();
    await tv.locator('.card').nth(2).waitFor();
    assert.equal(await tv.locator('.card').count(), 3);
    await section('Films');
    await tv.locator('.card').nth(39).waitFor();
    assert.equal(await tv.locator('footer').count(), 0);
    for (let i = 0; i < 6; i++) await tv.keyboard.press('ArrowDown');
    await tv.locator('.card').nth(53).waitFor();
    await tv.keyboard.press('ArrowDown');
    await tv.locator('[data-focus="entry42"]:focus').waitFor();
    await tv.keyboard.press('Escape');
    await tv.locator('nav [data-section="Films"]:focus').waitFor();
    await tv.keyboard.press('ArrowRight');
    await tv.locator('[data-focus="entry42"]:focus').waitFor();
    await tv.keyboard.press('ArrowUp');
    await tv.locator('[data-focus="entry36"]:focus').waitFor();
    await tv.keyboard.down('ArrowUp');
    const jumpHint = tv.getByText('Hold to jump to top', { exact: true });
    // The prompt appears only during the last part of a deliberate hold.
    const waitForJumpHint = () =>
      tv.waitForFunction(() => document.querySelector('.hold-help')?.textContent === 'Hold to jump to top');
    await waitForJumpHint();
    await tv.keyboard.down('ArrowUp');
    assert.equal(await tv.locator('[data-focus="entry36"]:focus').count(), 1);
    await tv.locator('[data-focus="first"]:focus').waitFor();
    await tv.keyboard.up('ArrowUp');
    await atTop();
    await tv.keyboard.press('ArrowDown');
    await tv.locator('[data-focus="entry6"]:focus').waitFor();
    // Let the first video end without another keypress. The next video should
    // dismiss its own controls even after the initial hide timer has expired.
    await send('play', { id: 'id2', positionMs: 38000, queue: { id: 'q1', index: 1 } });
    await tv.getByText(/Up next in/).waitFor();
    await tv.locator('.up-next [data-focus="play-next"]:focus').waitFor();
    assert.equal(await tv.locator('.up-next h2').innerText(), 'Tidal light');
    const saverAfterEnd = await tv.evaluate(() => window.screenSaverChanges.at(-1));
    await tv.locator('.dock .now').getByText('Tidal light', { exact: true }).waitFor({ timeout: 30000 });
    await tv.waitForFunction(() => {
      const video = document.querySelector('video');
      return !video.paused && video.currentTime > 5.5 && video.currentTime < 20;
    });
    assert.equal(await tv.locator('.dock').count(), 0, 'Autoplay must dismiss the controls without input');
    const timeline = tv.getByRole('slider', { name: 'Playback position' });
    await tv.keyboard.press('ArrowUp');
    await tv.locator('.timeline:focus').waitFor();
    await tv.keyboard.press('ArrowDown');
    await tv.locator('.toggle:focus').waitFor();
    assert.equal(saverAfterEnd, 1, 'End of video restores screen protection');
    assert.equal(
      await tv.evaluate(() => window.screenSaverChanges.at(-1)),
      0,
      'Playing suppresses the screensaver'
    );
    await send('stop');
    await tv.locator('nav').waitFor();
    assert.equal(await tv.evaluate(() => window.screenSaverChanges.at(-1)), 1, 'Stop restores screen protection');
    await send('play', { id: 'ep1', positionMs: 38000 });
    await tv.locator('.up-next [data-focus="play-next"]:focus').waitFor();
    assert.equal(await tv.locator('.up-next h2').innerText(), 'Beacon · S01 E02');
    assert.equal(await tv.locator('.up-next p').innerText(), 'Signal 2');
    await tv.keyboard.press('ArrowRight', { delay: 850 });
    await tv.locator('.now h2').filter({ hasText: 'Beacon · S01 E02' }).waitFor();
    await send('seek', 38000);
    await tv.locator('.up-next [data-focus="play-next"]:focus').waitFor();
    assert.equal(await tv.locator('.up-next h2').innerText(), 'Beacon · S02 E01');
    await tv.keyboard.press('ArrowRight');
    await tv.locator('.up-next button:focus').filter({ hasText: 'Cancel' }).waitFor();
    await tv.keyboard.press('Enter');
    await tv.locator('nav').waitFor();
    await send('play', { id: 'id1', positionMs: 0 });
    await tv.waitForFunction(() => document.querySelector('video').currentTime > 0.5);
    await hostCommand('manual-prepare');
    await send('toggle');
    assert.equal(await installing.count(), 0);
    assert.equal(await tv.locator('video').evaluate((v) => v.paused), true);
    await tv.waitForFunction(() => window.screenSaverChanges.at(-1) === 1);
    await hostCommand('manual-prepare');
    await send('subtitle', 0);
    assert.equal(await installing.count(), 0);
    assert.match(await tv.locator('#current-audio').innerText(), /^Japanese/);
    assert.match(await tv.locator('#current-subtitle').innerText(), /^English\s+Full$/);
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
    // Audio switches reopen the stream. Keep both labels and restore the originating button.
    await tv.locator('[data-focus="audio"]').click();
    await tv.locator('.options button').filter({ hasText: 'Russian' }).click();
    await tv.locator('[data-focus="audio"]:focus').filter({ hasText: 'Russian' }).waitFor();
    assert.match(await tv.locator('#current-subtitle').innerText(), /^English\s+Full$/);
    await tv.locator('[data-focus="subtitle"]').click();
    const tray = await tv.locator('.tray').boundingBox();
    const dock = await tv.locator('.transport').boundingBox();
    assert.ok(tray.y + tray.height > height * 0.7 && tray.y + tray.height < dock.y);
    await tv.keyboard.press('Escape');
    await tv.locator('[data-focus="subtitle"]:focus').waitFor();
    await send('subtitle', -1);
    assert.equal(await tv.locator('#current-subtitle').innerText(), 'Off');
    assert.equal(await tv.locator('.caption').count(), 0, 'turning subtitles off clears all lines while paused');
    // The slider takes both short and long horizontal presses. Do not trigger
    // the normal four-arrow shortcuts or seek the underlying stream mid-drag.
    const clock = () => tv.locator('video').evaluate((v) => v.currentTime);
    const beforeSeek = await clock();
    await tv.keyboard.press('ArrowUp');
    await tv.locator('.timeline:focus').waitFor();
    await tv.keyboard.press('ArrowRight');
    assert.ok(Math.abs((await clock()) - beforeSeek - 10) < 0.1);
    await tv.keyboard.down('ArrowRight');
    await tv.waitForFunction(() => Number(document.querySelector('.timeline').ariaValueNow) >= 26);
    assert.equal(await tv.locator('.hold-help').count(), 0);
    assert.ok(Math.abs((await clock()) - beforeSeek - 10) < 0.1);
    await tv.keyboard.up('ArrowRight');
    assert.ok((await clock()) >= 26);
    await tv.keyboard.press('ArrowDown');
    await tv.locator('[data-focus="subtitle"]:focus').waitFor();
    const bar = await timeline.boundingBox();
    const dragTo = (ratio) => tv.mouse.move(bar.x + bar.width * ratio, bar.y + bar.height / 2);
    await dragTo(0.75);
    await tv.mouse.down();
    await dragTo(0.25);
    await tv.waitForFunction(() => Math.abs(Number(document.querySelector('.timeline').ariaValueNow) - 10) <= 1);
    assert.ok((await clock()) >= 26);
    await tv.mouse.up();
    assert.ok(Math.abs((await clock()) - 10) < 0.15);
    assert.equal(await tv.locator('video').evaluate((v) => v.paused), true);
    await tv.keyboard.down('ArrowLeft');
    await tv.keyboard.press('Escape');
    await tv.keyboard.up('ArrowLeft');
    assert.ok(Math.abs((await clock()) - 10) < 0.15, 'Cancelling a scan keeps the previous position');
    await tv.locator('.transport button:focus').waitFor();
    await send('seek', 18000);
    await send('toggle');
    await tv.waitForFunction(() => document.querySelector('video').currentTime > 18.3);
    await tv.waitForFunction(() => window.screenSaverChanges.at(-1) === 0);
    await phone.close();
    await tv.waitForFunction(() => document.querySelector('video').currentTime > 19.5);
    const savedAt = await tv.locator('video').evaluate((v) => v.currentTime * 1000);
    await tv.keyboard.press('Escape');
    await tv.locator('nav').waitFor();
    const saved = () =>
      logs.some((m) => /^progress \d+ True/.test(m) && Math.abs(Number(m.split(' ')[1]) - savedAt) < 1000);
    for (let i = 0; !saved() && i < 40; i++) await new Promise((r) => setTimeout(r, 50));
    assert.ok(saved(), 'PC receives final position within one second of stop');
    await section('Home');
    await tv.getByText('Continue watching', { exact: true }).waitFor();
    await tv.locator('.hero h1').filter({ hasText: 'Tidal light' }).waitFor();
    const heroArt = await tv.locator('.hero img.ready').elementHandle();
    assert.equal(await tv.locator('.home .mystery').count(), 0);
    const shelves = await tv.locator('.home .rail').count();
    assert.ok(shelves >= 2);
    await tv.locator('.hero .primary:focus').waitFor();
    await tv.mouse.move(600, 450);
    await tv.mouse.wheel(0, 450);
    await tv.waitForFunction(() => document.querySelector('.home').scrollTop > 0);
    await tv.keyboard.press('ArrowUp');
    await atTop();
    const row = tv
      .locator('.home .rail')
      .filter({ has: tv.locator('.card + .card') })
      .first();
    const offsets = () => row.locator('.card').evaluateAll((cards) => cards.map((c) => c.offsetLeft));
    const rest = await offsets();
    await row.locator('.card').nth(1).hover();
    assert.deepEqual(await offsets(), rest, 'Hover must preserve the gap before each poster');
    await tv.mouse.move(0, 0);
    await tv.keyboard.press('ArrowUp');
    await atTop();
    for (let i = 0; i < shelves; i++) {
      await tv.keyboard.press('ArrowDown');
      assert.equal(await tv.locator('.home .rail').nth(i).locator('button:focus').count(), 1);
    }
    await tv.waitForFunction(() => document.querySelector('.home').scrollTop > 0);
    for (let i = 0; i < shelves; i++) await tv.keyboard.press('ArrowUp');
    await atTop();
    await tv.locator('.hero .primary:focus').waitFor();
    for (let i = 0; i < shelves; i++) await tv.keyboard.press('ArrowDown');
    await tv.waitForFunction(() => document.querySelector('.home').scrollTop > 0);
    // A short press keeps the current shelf focused until release, then moves once.
    await tv.keyboard.down('ArrowUp');
    await tv.waitForTimeout(330);
    assert.equal(await jumpHint.count(), 0);
    assert.equal(await tv.locator('.home .rail').last().locator('button:focus').count(), 1);
    await tv.keyboard.up('ArrowUp');
    assert.equal(
      await tv
        .locator('.home .rail')
        .nth(shelves - 2)
        .locator('button:focus')
        .count(),
      1
    );
    await tv.keyboard.press('ArrowDown');
    assert.equal(await tv.locator('.home .rail').last().locator('button:focus').count(), 1);
    await tv.keyboard.down('ArrowUp');
    await waitForJumpHint();
    assert.equal(await jumpHint.evaluate((hint) => getComputedStyle(hint, '::after').animationName), 'fill-hold');
    const startTop = await tv.locator('.home').evaluate((main) => main.scrollTop);
    assert.ok(startTop > 0);
    await tv.waitForFunction(() => {
      const main = document.querySelector('.home');
      return main.querySelector('.hero .primary:focus') && main.scrollTop === 0;
    });
    await tv.keyboard.up('ArrowUp');
    await atTop();
    assert.equal(await heroArt.evaluate((img) => img.isConnected), true, 'Keep the Home artwork across a jump');
    assert.equal(await jumpHint.count(), 0);
    await tv.locator('.hero .primary:focus').waitFor();
    await tv.keyboard.press('ArrowRight', { delay: 850 });
    await tv.waitForFunction(() => {
      const video = document.querySelector('video');
      return !video.paused && video.currentTime > 18;
    });
    await tv.keyboard.press('Escape');
    host.stdin.write('revoke\n');
    await tv.getByText('Change address').waitFor();
    await tv.evaluate(() => {
      window.tizen = { application: { getCurrentApplication: () => ({ exit: () => (window.exited = true) }) } };
    });
    await tv.getByText('Change address').click();
    await tv.locator('[data-focus="address"]').fill('invalid draft');
    await tv.screenshot({ path: 'artifacts/edit-offline.png' });
    await tv.getByRole('button', { name: 'Back', exact: true }).click();
    await tv.getByText('Change address').waitFor();
    await tv.screenshot({ path: 'artifacts/reconnecting.png' });
    await tv.keyboard.press('ArrowRight');
    await tv.keyboard.press('Enter');
    assert.equal(await tv.evaluate(() => window.exited), true);
    assert.deepEqual(pageErrors, []);
  }
);
