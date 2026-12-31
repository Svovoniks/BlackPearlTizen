import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, verify } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, zipSync } from 'fflate';

test('a portable release uses only the publisher key and ships only the app', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'tv-portable-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const { version } = JSON.parse(readFileSync('package.json'));
  const name = 'BlackPearlTizen-' + version + '-unsigned.zip';
  const input = join(dir, name),
    output = join(dir, 'out');
  const bytes = readFileSync(join('artifacts', name));
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const run = () =>
    spawnSync('dotnet', ['tools/Signing/bin/Release/net10.0/Signing.dll', '--portable', input, output], {
      env: {
        PATH: process.env.PATH,
        HOME: dir,
        TV_RELEASE_PEM: Buffer.from(privateKey.export({ format: 'pem', type: 'pkcs8' })).toString('base64')
      },
      encoding: 'utf8'
    });
  writeFileSync(input, zipSync({ ...unzipSync(bytes), 'unexpected.p12': Buffer.from('test') }));
  assert.equal(run().status, 1);
  assert.ok(!existsSync(output));
  writeFileSync(input, bytes);
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  const manifest = join(output, 'portable.json');
  const { payload, signature } = JSON.parse(readFileSync(manifest));
  const data = Buffer.from(payload, 'base64');
  assert.ok(verify('sha256', data, publicKey, Buffer.from(signature, 'base64')));
  const offer = JSON.parse(data);
  assert.equal(offer.channel, 'portable');
  assert.equal(offer.package, 'BlackPearl-' + version + '-portable.zip');
  assert.equal(offer.sha256, createHash('sha256').update(bytes).digest('hex').toUpperCase());
  assert.deepEqual(readdirSync(output).sort(), [offer.package, 'portable.json']);
  assert.deepEqual(readFileSync(join(output, offer.package)), bytes);
  if (process.env.BLACKPEARL_DESKTOP_SOURCE) {
    const pem = join(dir, 'publisher.pem');
    writeFileSync(pem, publicKey.export({ type: 'spki', format: 'pem' }));
    const check = spawnSync(
      'dotnet',
      ['test/Host/bin/Debug/net10.0/Host.dll', '--portable', manifest, pem, join(output, offer.package)],
      { encoding: 'utf8' }
    );
    assert.equal(check.stdout.trim(), version, check.stderr);
  }
});
