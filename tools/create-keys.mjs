import { mkdirSync, writeFileSync } from 'node:fs';
import { generateKeyPairSync } from 'node:crypto';
import { resolve, join } from 'node:path';
if (!process.argv[2]) throw Error('Supply a new, private directory outside the project and update feed.');
const directory = resolve(process.argv[2]);
mkdirSync(directory, { mode: 0o700 });
const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 3072 });
writeFileSync(join(directory, 'release-key.pem'), privateKey.export({ type: 'pkcs8', format: 'pem' }), {
  flag: 'wx',
  mode: 0o600
});
writeFileSync(join(directory, 'release-public.pem'), publicKey.export({ type: 'spki', format: 'pem' }), {
  flag: 'wx'
});
console.log(
  'Keep release-key.pem private. The TV repository and desktop app must pin the same release-public.pem.'
);
