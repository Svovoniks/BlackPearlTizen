import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { lstatSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

const repo = 'Svovoniks/BlackPearlTizen';
const { GITHUB_SHA: commit, GITHUB_REPOSITORY, GITHUB_REF } = process.env;
if (GITHUB_REPOSITORY !== repo || GITHUB_REF !== 'refs/heads/main' || !/^[0-9a-f]{40}$/.test(commit))
  throw Error('Run the release workflow from main.');

const { version } = JSON.parse(readFileSync('package.json'));
const tag = 'v' + version;
const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
if (!stable.test(tag)) throw Error('Expected a three-part version.');
const notes = readFileSync('CHANGELOG.md', 'utf8')
  .split(/^## /m)
  .find((section) => section.startsWith(version + '\n'))
  ?.slice(version.length)
  .trim();
if (!notes) throw Error('Add release notes for this version to CHANGELOG.md.');

function asset(name, limit) {
  const path = join('feed', name);
  const info = lstatSync(path);
  if (!info.isFile() || info.size === 0 || info.size > limit) throw Error('Invalid asset.');
  return readFileSync(path);
}
function digest(data) {
  return createHash('sha256').update(data).digest('hex');
}

// Only publish the official encrypted package and the signed metadata from the
// signing job. The write-enabled job receives no certificate or decryption key.
const manifest = asset('manifest.json', 65536);
const { payload, signature } = JSON.parse(manifest);
const offer = JSON.parse(Buffer.from(payload, 'base64'));
const name = 'BlackPearl-' + version + '.wgt.enc';
if (
  typeof signature !== 'string' ||
  Buffer.from(signature, 'base64').length < 256 ||
  offer.appId !== 'BPearlTV01.BlackPearl' ||
  offer.channel !== 'private' ||
  offer.encrypted !== true ||
  offer.version !== version ||
  offer.package !== name ||
  !(Date.parse(offer.expires) > Date.now())
)
  throw Error('Expected the signed private release for this build.');
const encrypted = asset(name, 32 * 1024 * 1024 + 28);
if (
  encrypted.length <= 28 ||
  encrypted.readUInt32BE(0) === 0x504b0304 ||
  digest(encrypted) !== offer.encryptedSha256.toLowerCase()
)
  throw Error('Expected the exact encrypted package.');

function gh(...args) {
  return execFileSync('gh', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit'] }).trim();
}
function checkVersion() {
  for (const [resource, field] of [
    ['releases', 'tag_name'],
    ['tags', 'name']
  ]) {
    const tags = gh(
      'api',
      '--paginate',
      'repos/' + repo + '/' + resource + '?per_page=100',
      '--jq',
      '.[].' + field
    );
    for (const previous of tags.split('\n').filter((item) => stable.test(item))) {
      const before = previous.slice(1).split('.').map(Number);
      const next = version.split('.').map(Number);
      const i = before.findIndex((n, i) => n !== next[i]);
      if (i < 0 || before[i] >= next[i]) throw Error('This version or a newer one exists. Check drafts and tags.');
    }
  }
}
checkVersion();
const dir = mkdtempSync(join(tmpdir(), 'tv-release-'));
try {
  const files = new Map([
    ['manifest.json', manifest],
    [name, encrypted]
  ]);
  files.set(
    'SHA256SUMS.txt',
    Buffer.from([...files].map(([file, data]) => digest(data) + '  ' + file + '\n').join(''))
  );
  for (const [file, data] of files) writeFileSync(join(dir, file), data, { flag: 'wx' });
  const body =
    notes +
    '\n\n**Experimental private update.** Requires BlackPearl for Windows ' +
    offer.minHost +
    ' or later and a TV included in the Samsung distributor profile. The encrypted file is for enrolled PCs. ' +
    '[First installation](https://github.com/' +
    repo +
    '#install-on-your-tv) · [Update setup](https://github.com/' +
    repo +
    '#updates)\n';
  const description = join(dir, 'notes.md');
  writeFileSync(description, body);
  gh(
    'release',
    'create',
    tag,
    '--repo',
    repo,
    '--target',
    commit,
    '--draft',
    '--title',
    'BlackPearl for Samsung TV ' + version,
    '--notes-file',
    description,
    ...[...files.keys()].map((file) => join(dir, file))
  );

  function verify(draft) {
    const release = JSON.parse(
      gh('release', 'view', tag, '--repo', repo, '--json', 'assets,isDraft,isPrerelease,tagName,targetCommitish')
    );
    if (
      release.isDraft !== draft ||
      release.isPrerelease ||
      release.tagName !== tag ||
      release.targetCommitish !== commit ||
      release.assets.length !== files.size ||
      ![...files].every(([file, data]) =>
        release.assets.some(
          (a) =>
            a.name === file &&
            a.state === 'uploaded' &&
            a.size === data.length &&
            a.digest === 'sha256:' + digest(data)
        )
      )
    )
      throw Error('Release metadata or asset verification failed. Inspect the existing release before retrying.');
  }
  verify(true);
  gh('release', 'edit', tag, '--repo', repo, '--draft=false', '--latest');
  verify(false);
  console.log('Verified https://github.com/' + repo + '/releases/tag/' + tag);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
