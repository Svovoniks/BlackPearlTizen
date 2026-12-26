import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { zipSync, strToU8 } from 'fflate';

// Run both real installers with a stub SDK. No Samsung certificate or TV is used.
for (const shell of ['bash', 'pwsh']) {
  const ps = shell === 'pwsh';
  const base = ps ? ['-NoProfile', '-File', 'install.ps1'] : ['install.sh'];
  const skip =
    process.platform === 'win32' || spawnSync(shell, ['--version']).error
      ? 'Requires a POSIX host with ' + shell
      : false;
  test(shell + ' installer handles prompts, arguments and SDK failures', { skip, timeout: 150000 }, (t) => {
    const work = mkdtempSync(join(tmpdir(), 'TV install test '));
    t.after(() => rmSync(work, { recursive: true, force: true }));
    const fixture = join(work, 'TV widget.wgt');
    const config = readFileSync('public/config.xml');
    const signatures = { 'author-signature.xml': strToU8('fixture'), 'signature1.xml': strToU8('fixture') };
    writeFileSync(fixture, zipSync({ 'config.xml': config, ...signatures }));
    const sdk = join(work, 'sample sdk');
    const bin = join(sdk, 'tools', 'ide', 'bin');
    mkdirSync(bin, { recursive: true });
    const sdb = join(sdk, 'tools', 'sdb');
    const tizen = join(bin, 'tizen');
    writeFileSync(
      sdb,
      '#!/bin/sh\n' +
        [
          'case "$1" in',
          'connect) test "$2" = 192.168.10.11:26101 ;;',
          'devices) echo "List of devices attached"; echo "192.168.10.12:26101 device Another"; echo "192.168.10.11:26101 $STATE Samsung" ;;',
          '*) exit 7 ;;',
          'esac'
        ].join('\n'),
      { mode: 0o755 }
    );
    writeFileSync(
      tizen,
      '#!/bin/sh\nset -eu\n' +
        [
          'case "$1" in',
          'package)',
          '  test "$#" = 7 && test "$2 $3 $4" = "-t wgt -s" && test "$5" = "TV Profile" && test "$6" = -- || exit 8',
          '  test -s "$7/tv.js" && test -s "$7/config.xml" || exit 9',
          '  cp "$FIXTURE" "$7/Generated.wgt" ;;',
          'install)',
          '  test "$#" = 7 && test "$2 $3 $4 $5 $6" = "-s 192.168.10.11:26101 -n BlackPearl.wgt --" || exit 10',
          '  cmp "$FIXTURE" "$7/BlackPearl.wgt"',
          '  echo installed >>"$LOG"; echo "$RESULT"; echo "$SDK_ERROR" >&2 ;;',
          '*) exit 11 ;;',
          'esac'
        ].join('\n'),
      { mode: 0o755 }
    );
    const log = join(work, 'calls');
    const flags = (args) =>
      ps ? args.map((s) => (s.startsWith('--') ? '-' + s.slice(2).replaceAll('-', '') : s)) : args;
    function run(args, input = '', overrides = {}) {
      const result = spawnSync(shell, [...base, ...flags(args)], {
        input,
        encoding: 'utf8',
        timeout: 90000,
        env: {
          ...process.env,
          // Always prefer the stubs, even on a workstation with a real TV SDK installed.
          PATH: [join(sdk, 'tools'), bin, process.env.PATH].join(':'),
          TMPDIR: work,
          TIZEN_STUDIO: sdk,
          FIXTURE: fixture,
          LOG: log,
          STATE: 'device',
          SDK_ERROR: '',
          RESULT: 'BlackPearl successfully installed.',
          ...overrides
        }
      });
      if (result.error) throw result.error;
      return { code: result.status, output: result.stdout + result.stderr };
    }
    const ok = (...args) => {
      const r = run(...args);
      assert.equal(r.code, 0, r.output);
      return r.output;
    };
    const reject = (args, reason, env) => {
      const r = run(args, '', env);
      assert.notEqual(r.code, 0, r.output);
      assert.match(r.output, reason);
    };
    const address = ['--address', '192.168.10.11', '--non-interactive'];
    const signed = [...address, '--widget', fixture, '--sdb', sdb, '--tizen', tizen];
    assert.match(ok(['--help']), /Samsung TV/);
    reject(['--non-interactive'], /address/i);
    reject(address, /profile/i);
    for (const invalid of ['8.8.8.8', '192.168.1.999', '10.1', '10.0.0.2:26101'])
      reject(['--address', invalid, '--non-interactive'], /IPv4/i);
    reject(signed, /offline/i, { STATE: 'offline' });
    const unsigned = join(work, 'unsigned.wgt');
    writeFileSync(unsigned, zipSync({ 'config.xml': config }));
    reject([...address, '--widget', unsigned], /signed widget/i);
    const wrong = join(work, 'wrong.wgt');
    writeFileSync(
      wrong,
      zipSync({
        'config.xml': strToU8(config.toString().replace('BPearlTV01.BlackPearl', 'Another.app')),
        ...signatures
      })
    );
    reject([...address, '--widget', wrong], /BlackPearl TV widget/i);
    reject(signed, /did not confirm/i, { RESULT: 'Install failed' });
    reject(signed, /did not confirm/i, { RESULT: 'Starting install...' });
    reject(signed, /did not confirm/i, { RESULT: 'app_id[BPearlTV01.BlackPearl] uninstall completed' });
    reject(signed, /did not confirm/i, { RESULT: 'Tizen application is not successfully installed.' });
    reject(signed, /did not confirm/i, {
      RESULT: 'install completed',
      SDK_ERROR: 'Failed to install Tizen application.'
    });
    assert.match(
      ok(signed, '', { RESULT: 'app_id[BPearlTV01.BlackPearl] install completed' }),
      /Installed\. Open BlackPearl/
    );
    assert.match(ok(signed), /Installed\. Open BlackPearl/);
    const prompted = ok([], '192.168.10.11\nTV Profile\n');
    assert.match(prompted, /profile name/i);
    assert.match(prompted, /TV IPv4 address/i);
    assert.match(prompted, /Installed\. Open BlackPearl/);
    assert.match(ok([...address, '--profile', 'TV Profile']), /Installed\. Open BlackPearl/);
    assert.equal(readFileSync(log, 'utf8').trim().split('\n').length, 9);
    assert.deepEqual(
      readdirSync(work).filter((x) => x.startsWith('BlackPearlTV')),
      []
    );
  });
}
