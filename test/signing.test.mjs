import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createHash, generateKeyPairSync, randomBytes, verify } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, readFileSync, readdirSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { unzipSync, zipSync } from 'fflate';

test('disposable profiles sign a private widget with a separate feed signature', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'tv-feed-test-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const openssl = (...args) => execFileSync('openssl', args, { cwd: temp, stdio: 'pipe' });
  openssl(
    'req',
    '-x509',
    '-newkey',
    'rsa:2048',
    '-nodes',
    '-days',
    '3',
    '-subj',
    '/CN=Test CA',
    '-keyout',
    'ca.key',
    '-out',
    'ca.pem'
  );
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const readKey = randomBytes(32);
  const env = {
    ...process.env,
    TV_FEED_KEY: readKey.toString('base64'),
    TV_RELEASE_PEM: Buffer.from(privateKey.export({ type: 'pkcs8', format: 'pem' })).toString('base64')
  };
  for (const role of ['AUTHOR', 'DISTRIBUTOR']) {
    const password = 'test-' + role;
    openssl(
      'req',
      '-new',
      '-newkey',
      'rsa:2048',
      '-nodes',
      '-subj',
      '/CN=Test ' + role,
      '-keyout',
      'leaf.key',
      '-out',
      'leaf.csr'
    );
    openssl(
      'x509',
      '-req',
      '-in',
      'leaf.csr',
      '-CA',
      'ca.pem',
      '-CAkey',
      'ca.key',
      '-CAcreateserial',
      '-days',
      '2',
      '-out',
      'leaf.pem'
    );
    openssl(
      'pkcs12',
      '-export',
      '-in',
      'leaf.pem',
      '-inkey',
      'leaf.key',
      '-certfile',
      'ca.pem',
      '-out',
      'leaf.p12',
      '-passout',
      'pass:' + password
    );
    env['TV_' + role + '_P12'] = readFileSync(join(temp, 'leaf.p12')).toString('base64');
    env['TV_' + role + '_PASSWORD'] = Buffer.from(password).toString('base64');
  }
  const { version } = JSON.parse(readFileSync('package.json'));
  const zip = 'artifacts/BlackPearlTizen-' + version + '-unsigned.zip';
  const feed = join(temp, 'feed');
  const run = (settings) =>
    spawnSync('dotnet', ['tools/Signing/bin/Release/net10.0/Signing.dll', zip, feed], {
      env: settings,
      encoding: 'utf8'
    });
  const bad = run({ ...env, TV_DISTRIBUTOR_PASSWORD: env.TV_AUTHOR_PASSWORD });
  assert.equal(bad.status, 1);
  assert.ok(!existsSync(feed));
  const result = run(env);
  assert.equal(result.status, 0, result.stderr);
  assert.doesNotMatch(result.stdout + result.stderr, /BEGIN|test-AUTHOR|test-DISTRIBUTOR/);
  const manifest = join(feed, 'manifest.json');
  const signed = JSON.parse(readFileSync(manifest));
  const payload = Buffer.from(signed.payload, 'base64');
  assert.ok(verify('sha256', payload, publicKey, Buffer.from(signed.signature, 'base64')));
  const offer = JSON.parse(payload);
  assert.equal(offer.version, version);
  assert.equal(offer.encrypted, true);
  assert.equal(offer.package, 'BlackPearl-' + version + '.wgt.enc');
  assert.deepEqual(readdirSync(feed).sort(), [offer.package, 'manifest.json']);
  const path = join(feed, offer.package);
  const raw = readFileSync(path);
  assert.equal(createHash('sha256').update(raw).digest('hex'), offer.encryptedSha256.toLowerCase());
  const cipher = createDecipheriv('aes-256-gcm', readKey, raw.subarray(0, 12));
  cipher.setAuthTag(raw.subarray(12, 28));
  const widget = Buffer.concat([cipher.update(raw.subarray(28)), cipher.final()]);
  assert.equal(createHash('sha256').update(widget).digest('hex'), offer.sha256.toLowerCase());
  const files = unzipSync(widget);
  for (const file of ['author-signature.xml', 'signature1.xml'])
    assert.match(Buffer.from(files[file]).toString(), /SignatureValue/);
  for (const [file, bytes] of Object.entries(unzipSync(readFileSync(zip)))) assert.deepEqual(files[file], bytes);
  if (process.env.BLACKPEARL_DESKTOP_SOURCE) {
    const keyPath = join(temp, 'public.pem');
    writeFileSync(keyPath, publicKey.export({ type: 'spki', format: 'pem' }));
    const verifyHost = () =>
      spawnSync('dotnet', ['test/Host/bin/Debug/net10.0/Host.dll', '--verify', manifest, keyPath, path], {
        env: { ...process.env, TV_FEED_KEY: env.TV_FEED_KEY },
        encoding: 'utf8'
      });
    assert.equal(verifyHost().stdout.trim(), version);
    raw[12] ^= 1;
    writeFileSync(path, raw);
    assert.equal(verifyHost().status, 1);
  }
});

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
