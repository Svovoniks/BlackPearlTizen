import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { zipSync } from 'fflate';
const { version } = JSON.parse(readFileSync('package.json'));
if (!/^\d+\.\d+\.\d+$/.test(version)) throw Error('Use a three-part TV package version.');
const xml = readFileSync('public/config.xml', 'utf8').replace(
  /(<widget [^\n]+? version=")[^"]+/,
  (_, prefix) => prefix + version
);
writeFileSync('dist/config.xml', xml);
const notices = ['hls.js', 'preact', 'qrcode', 'dijkstrajs'].map((dep) => {
  const dir = 'node_modules/' + dep + '/';
  const name = readdirSync(dir).find((file) => /^license(\.md|\.txt)?$/i.test(file));
  return dep + '\n' + readFileSync(dir + name, 'utf8');
});
writeFileSync('dist/NOTICE.txt', notices.join('\n\n'));
mkdirSync('artifacts', { recursive: true });
const path = 'artifacts/BlackPearlTizen-' + version + '-unsigned.zip';
writeFileSync(
  path,
  zipSync(Object.fromEntries(readdirSync('dist').map((file) => [file, readFileSync('dist/' + file)])))
);
console.log('Unsigned TV web files saved in ' + path);
