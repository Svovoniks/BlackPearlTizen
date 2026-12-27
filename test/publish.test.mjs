import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

test('publication retains prior packages and refuses plaintext, downgrades and replacements', (t) => {
  const temp = mkdtempSync(join(tmpdir(), 'tv-publish-'));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const feed = join(temp, 'feed');
  const remote = join(temp, 'tv.git');
  mkdirSync(feed);
  const git = (...args) => execFileSync('git', args, { cwd: temp, stdio: 'pipe', encoding: 'utf8' }).trim();
  git('init', '--bare', remote);
  git('init', '-b', 'main');
  git('remote', 'add', 'origin', remote);
  writeFileSync(join(feed, 'private.p12'), 'must never be included');
  function publish(version, bytes = Buffer.alloc(64)) {
    const name = 'BlackPearl-' + version + '.wgt.enc';
    const payload = Buffer.from(
      JSON.stringify({
        channel: 'private',
        appId: 'BPearlTV01.BlackPearl',
        version,
        package: name,
        encrypted: true
      })
    ).toString('base64');
    writeFileSync(join(feed, 'manifest.json'), JSON.stringify({ payload, signature: 'fixture' }));
    writeFileSync(join(feed, name), bytes);
    return spawnSync('bash', [resolve('tools/publish-feed.sh'), feed], { cwd: temp, encoding: 'utf8' });
  }
  const first = publish('0.1.9');
  assert.equal(first.status, 0, first.stderr);
  assert.notEqual(publish('0.1.9').status, 0);
  assert.notEqual(publish('0.1.8').status, 0);
  assert.notEqual(publish('0.1.10', Buffer.concat([Buffer.from('504b0304', 'hex'), Buffer.alloc(64)])).status, 0);
  const second = publish('0.1.10');
  assert.equal(second.status, 0, second.stderr);
  assert.deepEqual(git('--git-dir', remote, 'ls-tree', '--name-only', 'tv-feed').split('\n'), [
    'BlackPearl-0.1.10.wgt.enc',
    'BlackPearl-0.1.9.wgt.enc',
    'manifest.json'
  ]);
  assert.equal(git('--git-dir', remote, 'rev-list', '--count', 'tv-feed'), '2');
});
