import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  rmSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  mkdirSync,
  existsSync,
  copyFileSync
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('provisioning with a fake GitHub CLI preserves keys and refuses an incomplete backup', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'tv-config-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const capture = join(temp, 'capture');
  const keys = join(temp, 'keys');
  const bundle = join(keys, 'BlackPearlTV-enrollment.json');
  mkdirSync(capture);
  writeFileSync(
    join(temp, 'gh'),
    `#!/bin/bash
set -eu
case "$1 $2" in
  'api repos/Svovoniks/BlackPearlTizen/environments/tv-signing'*) echo "$POLICY";;
  'secret list') if [[ -s "$CAPTURE/TV_RELEASE_PEM" ]]; then echo TV_RELEASE_PEM; fi;;
  'secret set') cat > "$CAPTURE/$3";;
  *) exit 1;;
esac
`,
    { mode: 0o700 }
  );
  const helper = join(temp, 'repo/tools/configure-ci.sh');
  mkdirSync(join(temp, 'repo/tools'), { recursive: true });
  copyFileSync('tools/configure-ci.sh', helper);
  copyFileSync('tools/release-public.pem', join(temp, 'repo/tools/release-public.pem'));
  assert.equal(spawnSync(process.execPath, ['tools/create-keys.mjs', keys]).status, 0);
  const args = [helper, '--keys', keys];
  for (const opt of ['author', 'distributor', 'author-password-file', 'distributor-password-file']) {
    const file = join(temp, opt);
    writeFileSync(file, 'fixture-' + opt);
    args.push('--' + opt, file);
  }
  const run = (policy = 'true') =>
    spawnSync('bash', args, {
      env: { PATH: temp + ':' + process.env.PATH, HOME: temp, CAPTURE: capture, POLICY: policy },
      encoding: 'utf8'
    });
  assert.notEqual(run('false').status, 0);
  assert.deepEqual(readdirSync(capture), []);
  assert.notEqual(run().status, 0);
  assert.deepEqual(readdirSync(capture), []);
  copyFileSync(join(keys, 'release-public.pem'), join(temp, 'repo/tools/release-public.pem'));
  const prepare = spawnSync('bash', [helper, '--prepare-keys', '--keys', keys], {
    env: { PATH: temp + ':' + process.env.PATH, HOME: temp, CAPTURE: capture, POLICY: 'true' },
    encoding: 'utf8'
  });
  assert.equal(prepare.status, 0, prepare.stderr);
  assert.deepEqual(readdirSync(capture).sort(), ['TV_FEED_KEY', 'TV_RELEASE_PEM']);
  const initial = JSON.parse(readFileSync(bundle, 'utf8'));
  assert.equal(
    initial.feed,
    'https://github.com/Svovoniks/BlackPearlTizen/releases/latest/download/manifest.json'
  );
  writeFileSync(
    bundle,
    JSON.stringify({
      ...initial,
      feed: 'https://raw.githubusercontent.com/Svovoniks/BlackPearlTizen/tv-feed/manifest.json'
    })
  );
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.equal(readdirSync(capture).length, 6);
  assert.doesNotMatch(first.stdout + first.stderr, /fixture-|PRIVATE KEY/);
  const original = readFileSync(bundle, 'utf8');
  assert.deepEqual(JSON.parse(original), initial);
  assert.deepEqual(Object.keys(JSON.parse(original)).sort(), ['feed', 'feedKey', 'publicKey']);
  assert.equal(readFileSync(join(capture, 'TV_FEED_KEY'), 'utf8'), JSON.parse(original).feedKey);
  assert.equal(run().status, 0);
  assert.equal(readFileSync(bundle, 'utf8'), original);
  const privatePath = join(keys, 'release-key.pem');
  const previous = readFileSync(join(capture, 'TV_RELEASE_PEM'));
  const validPrivate = readFileSync(privatePath);
  copyFileSync(join(keys, 'release-public.pem'), privatePath);
  assert.notEqual(run().status, 0);
  assert.deepEqual(readFileSync(join(capture, 'TV_RELEASE_PEM')), previous);
  writeFileSync(privatePath, validPrivate);
  rmSync(bundle);
  assert.notEqual(run().status, 0);
  assert.equal(existsSync(bundle), false);
});
