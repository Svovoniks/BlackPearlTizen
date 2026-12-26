// Only stages a release in a local directory. Publish its contents over HTTPS, manifest last.
import { createHash, createPrivateKey, sign } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { unzipSync, strFromU8 } from 'fflate';
const [file, keyPath, destination, channel = 'private', minHost = '0.3.194'] = process.argv.slice(2);
if (!destination)
  throw Error('Usage: node tools/release.mjs <signed.wgt> <RSA private PEM> <feed directory> [channel] [minHost]');
if (
  resolve(keyPath)
    .toLowerCase()
    .startsWith(resolve(destination).toLowerCase() + sep)
)
  throw Error('Keep release keys outside the published directory.');
const bytes = readFileSync(file);
if (bytes.length > 32 * 1024 * 1024) throw Error('Widget exceeds 32 MiB.');
const entries = unzipSync(bytes, {
  filter: (entry) =>
    ['author-signature.xml', 'signature1.xml', 'config.xml'].includes(entry.name) && entry.originalSize <= 65536
});
if (!entries['author-signature.xml']?.length || !entries['signature1.xml']?.length)
  throw Error('Sign the TV widget with a Samsung profile first.');
const xml = strFromU8(entries['config.xml']);
const version = xml.match(/<widget\s[^>]*\bversion="(\d+\.\d+\.\d+)"/)?.[1];
const appId = 'BPearlTV01.BlackPearl';
if (!version || !xml.includes('id="' + appId + '"') || !xml.includes('package="BPearlTV01"'))
  throw Error('Unexpected BlackPearl widget identity.');
if (!/^[\w-]{1,32}$/.test(channel) || !/^\d+\.\d+\.\d+$/.test(minHost))
  throw Error('Invalid channel or host version.');
const pkg = 'BlackPearl-' + version + '.wgt';
const payload = Buffer.from(
  JSON.stringify({
    appId,
    channel,
    version,
    minHost,
    package: pkg,
    expires: new Date(Date.now() + 30 * 86400000).toISOString(),
    sha256: createHash('sha256').update(bytes).digest('hex')
  })
);
const key = createPrivateKey(readFileSync(keyPath));
if (key.asymmetricKeyType !== 'rsa' || key.asymmetricKeyDetails.modulusLength < 2048)
  throw Error('Expected an RSA release key of at least 2048 bits.');
const envelope = {
  payload: payload.toString('base64'),
  signature: sign('sha256', payload, key).toString('base64')
};
mkdirSync(destination, { recursive: true });
const widget = join(destination, pkg);
try {
  writeFileSync(widget, bytes, { flag: 'wx' });
} catch (e) {
  if (e.code !== 'EEXIST' || !bytes.equals(readFileSync(widget))) throw e;
}
const path = join(destination, 'manifest.json');
writeFileSync(path + '.tmp', JSON.stringify(envelope) + '\n');
renameSync(path + '.tmp', path);
console.log('Staged ' + pkg + ' and manifest.json for ' + channel + '.');
