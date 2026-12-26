import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, sign } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { zipSync, strToU8 } from 'fflate';

test('the .NET host verifies staged private releases and rejects mismatches', (t) => {
  const stage = mkdtempSync(join(tmpdir(), 'bp-test-'));
  t.after(() => rmSync(stage, { force: true, recursive: true }));
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const pem = join(stage, 'key.pem'),
    pub = join(stage, 'public.pem');
  const dest = join(stage, 'feed'),
    zip = join(stage, 'fixture.wgt'),
    feed = join(dest, 'manifest.json');
  writeFileSync(pem, privateKey.export({ type: 'pkcs8', format: 'pem' }), { mode: 0o600 });
  writeFileSync(pub, publicKey.export({ type: 'spki', format: 'pem' }));
  const publish = () => execFileSync(process.execPath, ['tools/release.mjs', zip, pem, dest], { stdio: 'pipe' });
  const verify = () => spawnSync('dotnet', ['test/Host/bin/Debug/net10.0/Host.dll', '--verify', feed, pub, zip]);
  writeFileSync(zip, zipSync({ 'config.xml': readFileSync('dist/config.xml') }));
  assert.throws(publish);
  // These entries test presence only. Only a Samsung TV can confirm real SDK signatures.
  const bytes = zipSync({
    'config.xml': readFileSync('dist/config.xml'),
    'author-signature.xml': strToU8('fixture'),
    'signature1.xml': strToU8('fixture')
  });
  writeFileSync(zip, bytes);
  publish();
  const signed = JSON.parse(readFileSync(feed));
  const valid = JSON.parse(Buffer.from(signed.payload, 'base64'));
  assert.equal(verify().stdout.toString().trim(), valid.version);
  const reject = () => assert.equal(verify().status, 1);
  writeFileSync(zip, bytes.subarray(0, -1));
  reject();
  writeFileSync(zip, bytes);
  writeFileSync(feed, JSON.stringify({ ...signed, signature: Buffer.alloc(256).toString('base64') }));
  reject();
  for (const change of [
    { channel: 'other' },
    { appId: 'another.app' },
    { minHost: '9.9.9' },
    { expires: '2020-01-01T00:00:00Z' },
    { package: 'https://example.invalid/app.wgt' },
    { version: '1.2.3', package: 'BlackPearl-1.2.3.wgt' }
  ]) {
    const payload = Buffer.from(JSON.stringify({ ...valid, ...change }));
    writeFileSync(
      feed,
      JSON.stringify({
        payload: payload.toString('base64'),
        signature: sign('sha256', payload, privateKey).toString('base64')
      })
    );
    reject();
  }
});
