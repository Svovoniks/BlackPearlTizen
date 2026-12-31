import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

test('the .NET host verifies portable releases and rejects mismatches', (t) => {
  const stage = mkdtempSync(join(tmpdir(), 'bp-test-'));
  t.after(() => rmSync(stage, { force: true, recursive: true }));
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pub = join(stage, 'public.pem');
  const { version } = JSON.parse(readFileSync('package.json'));
  const bytes = readFileSync('artifacts/BlackPearlTizen-' + version + '-unsigned.zip');
  const zip = join(stage, 'BlackPearl-' + version + '-portable.zip');
  const feed = join(stage, 'portable.json');
  writeFileSync(pub, publicKey.export({ type: 'spki', format: 'pem' }));
  writeFileSync(zip, bytes);
  const verify = () => spawnSync('dotnet', ['test/Host/bin/Debug/net10.0/Host.dll', '--portable', feed, pub, zip]);
  const valid = {
    appId: 'BPearlTV01.BlackPearl',
    version,
    package: 'BlackPearl-' + version + '-portable.zip',
    channel: 'portable',
    encrypted: false,
    expires: '2099-01-01T00:00:00Z',
    minHost: '0.3.198',
    sha256: createHash('sha256').update(bytes).digest('hex')
  };
  function publish(change = {}) {
    const payload = Buffer.from(JSON.stringify({ ...valid, ...change }));
    const signed = {
      payload: payload.toString('base64'),
      signature: sign('sha256', payload, privateKey).toString('base64')
    };
    writeFileSync(feed, JSON.stringify(signed));
    return signed;
  }
  const signed = publish();
  assert.equal(verify().stdout.toString().trim(), valid.version);
  const reject = () => assert.equal(verify().status, 1);
  writeFileSync(zip, bytes.subarray(0, -1));
  reject();
  writeFileSync(zip, bytes);
  writeFileSync(feed, JSON.stringify({ ...signed, signature: Buffer.alloc(256).toString('base64') }));
  reject();
  for (const change of [
    { channel: 'private' },
    { encrypted: true },
    { appId: 'another.app' },
    { minHost: '9.9.9' },
    { expires: '2020-01-01T00:00:00Z' },
    { package: 'https://example.invalid/app.wgt' },
    { version: '9.8.7', package: 'BlackPearl-9.8.7-portable.zip' }
  ]) {
    publish(change);
    reject();
  }
});
