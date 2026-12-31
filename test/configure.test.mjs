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
  mkdirSync(capture);
  writeFileSync(
    join(temp, 'gh'),
    `#!/bin/bash
set -eu
case "$1 $2" in
  'api repos/Svovoniks/BlackPearlTizen/environments/tv-signing'*) echo "$POLICY";;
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
  assert.notEqual(run('false').status, 0);
  assert.deepEqual(readdirSync(capture), []);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.deepEqual(readdirSync(capture), ['TV_RELEASE_PEM']);
  assert.deepEqual(readdirSync(keys).sort(), ['release-key.pem', 'release-public.pem']);
  assert.doesNotMatch(first.stdout + first.stderr, /PRIVATE KEY/);
  const privatePath = join(keys, 'release-key.pem');
  const previous = readFileSync(join(capture, 'TV_RELEASE_PEM'));
  const validPrivate = readFileSync(privatePath);
  copyFileSync(join(keys, 'release-public.pem'), privatePath);
  assert.notEqual(run().status, 0);
  assert.deepEqual(readFileSync(join(capture, 'TV_RELEASE_PEM')), previous);
  assert.equal(previous.toString(), validPrivate.toString('base64'));
  rmSync(privatePath);
  assert.notEqual(run().status, 0);
  assert.equal(existsSync(privatePath), false);
  assert.deepEqual(readFileSync(join(capture, 'TV_RELEASE_PEM')), previous);
});
