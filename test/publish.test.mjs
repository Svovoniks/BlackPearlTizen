import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createHash, generateKeyPairSync, sign } from 'node:crypto';

test('GitHub publication verifies a draft before changing latest', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'tv-publish-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const version = '0.1.10',
    commit = 'a'.repeat(40);
  const dir = join(temp, 'feed');
  mkdirSync(dir);
  const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  mkdirSync(join(temp, 'tools'));
  writeFileSync(join(temp, 'tools/release-public.pem'), publicKey.export({ type: 'spki', format: 'pem' }));
  const portableName = 'BlackPearl-' + version + '-portable.zip';
  const archive = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(48)]);
  const envelope = (payload) =>
    JSON.stringify({
      payload,
      signature: sign('sha256', Buffer.from(payload, 'base64'), privateKey).toString('base64')
    });
  writeFileSync(join(temp, 'package.json'), JSON.stringify({ version }));
  writeFileSync(join(temp, 'CHANGELOG.md'), '# Notes\n\n## 0.1.10\n\nNew feature\n\n## 0.1.9\n\nEarlier changes');
  writeFileSync(join(dir, 'extra.p12'), 'must never ship');
  // The test has no GitHub credentials and no network access is required.
  writeFileSync(
    join(temp, 'gh'),
    `#!${process.execPath}
const fs=require('node:fs'), path=require('node:path'), crypto=require('node:crypto');
const [group,command,...args]=process.argv.slice(2);
const val=flag=>args[args.indexOf(flag)+1];
const hash=bytes=>crypto.createHash('sha256').update(bytes).digest('hex');
if(group==='api'){
  console.log(args.some(x=>x.includes('tags?')) ? process.env.TAGS : process.env.RELEASES);
} else if (group==='release' && args[0]==='v0.1.10' && val('--repo')==='Svovoniks/BlackPearlTizen') {
  fs.appendFileSync('calls',command+'\\n');
  if(command==='create'){
    const assets=[];
    for(const file of args.filter(x=>path.isAbsolute(x) && x!==val('--notes-file'))){
      const bytes=fs.readFileSync(file), name=path.basename(file);
      fs.writeFileSync(name,bytes);
      assets.push({name,state:'uploaded',size:bytes.length,digest:'sha256:'+hash(bytes)});
    }
    fs.copyFileSync(val('--notes-file'),'notes');
    fs.writeFileSync('draft',JSON.stringify({assets,tagName:args[0],targetCommitish:val('--target'),isDraft:args.includes('--draft'),isPrerelease:false}));
  } else if(command==='view'){
    const result=JSON.parse(fs.readFileSync('draft'));
    if(process.env.DAMAGED) result.assets[0].digest='wrong';
    console.log(JSON.stringify(result));
  } else if(command==='edit' && args.includes('--draft=false') && args.includes('--latest')){
    const result=JSON.parse(fs.readFileSync('draft'));
    fs.writeFileSync('draft',JSON.stringify({...result,isDraft:false}));
  } else process.exit(1);
} else process.exit(1);
`,
    { mode: 0o700 }
  );
  const name = 'BlackPearl-' + version + '.wgt.enc',
    bytes = Buffer.alloc(64);
  const sha = (data) => createHash('sha256').update(data).digest('hex');
  const run = (env = {}, change = {}, asset = bytes) => {
    rmSync(join(temp, 'calls'), { force: true });
    const payload = Buffer.from(
      JSON.stringify({
        channel: 'private',
        appId: 'BPearlTV01.BlackPearl',
        version,
        package: name,
        encrypted: true,
        encryptedSha256: sha(bytes),
        expires: '2099-01-01T00:00:00Z',
        minHost: '0.3.197',
        ...change
      })
    ).toString('base64');
    const pub = Buffer.from(
      JSON.stringify({
        ...JSON.parse(Buffer.from(payload, 'base64')),
        channel: 'portable',
        minHost: '0.3.198',
        encrypted: false,
        package: portableName,
        sha256: sha(archive)
      })
    ).toString('base64');
    writeFileSync(
      join(dir, 'portable.json'),
      env.BAD_KEY ? JSON.stringify({ payload: pub, signature: 'junk' }) : envelope(pub)
    );
    writeFileSync(join(dir, portableName), env.BAD_ARCHIVE ? bytes : archive);
    if (env.PUBLIC_ONLY) {
      rmSync(join(dir, 'manifest.json'), { force: true });
      rmSync(join(dir, name), { force: true });
    } else {
      writeFileSync(join(dir, 'manifest.json'), envelope(payload));
      writeFileSync(join(dir, name), asset);
    }
    return spawnSync(process.execPath, [resolve('tools/publish-release.mjs')], {
      cwd: temp,
      encoding: 'utf8',
      env: {
        PATH: temp + ':' + process.env.PATH,
        GITHUB_SHA: commit,
        GITHUB_REF: 'refs/heads/main',
        GITHUB_REPOSITORY: 'Svovoniks/BlackPearlTizen',
        TAGS: 'v0.1.9',
        RELEASES: 'v0.1.8',
        ...env
      }
    });
  };
  const plaintext = Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(60)]);
  for (const args of [
    [{ BAD_KEY: 'yes' }],
    [{ BAD_ARCHIVE: 'yes' }],
    [{ TAGS: 'v0.1.10' }],
    [{ RELEASES: 'v0.2.0' }],
    [{ GITHUB_REF: 'refs/heads/topic' }],
    [{}, { encrypted: false }],
    [{}, { package: 'extra.p12' }],
    [{}, {}, Buffer.alloc(64, 1)],
    [{}, { encryptedSha256: sha(plaintext) }, plaintext],
    [{}, { expires: '2020-01-01T00:00:00Z' }]
  ]) {
    assert.notEqual(run(...args).status, 0);
    assert.ok(!existsSync(join(temp, 'calls')));
  }
  const read = (file) => readFileSync(join(temp, file), 'utf8');
  assert.notEqual(run({ DAMAGED: 'yes' }).status, 0);
  assert.equal(read('calls'), 'create\nview\n');
  const result = run();
  assert.equal(result.status, 0, result.stderr);
  assert.equal(read('calls'), 'create\nview\nedit\nview\n');
  const release = JSON.parse(read('draft'));
  assert.equal(release.isDraft, false);
  assert.equal(release.targetCommitish, commit);
  assert.deepEqual(
    release.assets.map((a) => a.name),
    ['portable.json', portableName, 'manifest.json', name, 'SHA256SUMS.txt']
  );
  assert.equal(
    read('SHA256SUMS.txt'),
    sha(read('portable.json')) +
      '  portable.json\n' +
      sha(archive) +
      '  ' +
      portableName +
      '\n' +
      sha(read('manifest.json')) +
      '  manifest.json\n' +
      sha(bytes) +
      '  ' +
      name +
      '\n'
  );
  assert.match(read('notes'), /New feature/);
  assert.doesNotMatch(read('notes'), /Earlier changes/);
  const portable = run({ PUBLIC_ONLY: 'yes' });
  assert.equal(portable.status, 0, portable.stderr);
  assert.deepEqual(
    JSON.parse(read('draft')).assets.map((a) => a.name),
    ['portable.json', portableName, 'SHA256SUMS.txt']
  );
  assert.doesNotMatch(read('notes'), /encrypted widget/);
});
