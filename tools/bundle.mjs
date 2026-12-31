import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';
const { version } = JSON.parse(readFileSync('package.json'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Use a three-part TV package version.');
const xml = readFileSync('public/config.xml', 'utf8').replace(
  /(<widget [^\n]+? version=")[^"]+/,
  (_, prefix) => prefix + version
);
writeFileSync('dist/config.xml', xml);
const notices = ['hls.js', 'iso-639-2', 'mediabunny', 'preact', 'qrcode', 'dijkstrajs'].map((dep) => {
  const dir = 'node_modules/' + dep + '/';
  const name = readdirSync(dir).find((file) => /^license(\.md|\.txt)?$/i.test(file));
  const source =
    dep === 'mediabunny' ? ' (source https://registry.npmjs.org/mediabunny/-/mediabunny-1.66.8.tgz)' : '';
  return dep + source + '\n' + readFileSync(dir + name, 'utf8');
});
writeFileSync('dist/NOTICE.txt', notices.join('\n\n'));
mkdirSync('artifacts', { recursive: true });
const path = 'artifacts/BlackPearlTizen-' + version + '-unsigned.zip';
writeFileSync(
  path,
  zipSync(Object.fromEntries(readdirSync('dist').map((file) => [file, readFileSync('dist/' + file)])))
);
console.log('Unsigned TV web files saved in ' + path);
