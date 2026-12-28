// Bundle the checked-out app against an in-memory PC and player. No preview
// code or sample media goes in the installable TV package.
import { build } from 'esbuild';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';

const { values } = parseArgs({
  options: {
    name: { type: 'string', default: 'Review-' + Date.now() },
    screen: { type: 'string', default: 'Home' },
    fixture: { type: 'string' }
  }
});
if (!/^[a-zA-Z0-9_-]+$/.test(values.name))
  throw Error('Choose a short preview name with letters, digits, hyphens or underscores.');
const read = (path) => readFileSync(path, 'utf8');
const base64 = (path) => readFileSync(path).toString('base64');
const fixture = values.fixture ? JSON.parse(read(values.fixture)) : {};
// Small, silent WebMs and their actual thumbnails live only in the review files.
fixture.cameraClips = {};
fixture.images ||= {};
for (const [id, name] of [
  ['hills1', 'flower'],
  ['roll1', 'garden']
]) {
  const path = 'tools/preview/media/' + name;
  fixture.cameraClips[id] = 'data:video/webm;base64,' + base64(path + '.webm');
  fixture.images[id] = base64(path + '.jpg');
}
fixture.credits = [
  fixture.credits,
  'Flower time-lapse from MDN Web Docs, https://developer.mozilla.org/shared-assets/videos/flower.webm (audio removed).',
  'Garden footage from Pexels via MDN, https://developer.mozilla.org/shared-assets/videos/learn/bug_video_640.mp4 (converted to WebM). Thumbnails from both clips.'
]
  .filter(Boolean)
  .join(' ');
fixture.start = values.screen;
fixture.icon = 'data:image/png;base64,' + base64('public/icon.png');
const source = read('src/app.tsx');
const startup = source.indexOf('\nregisterKeys();');
if (startup < 0 || !source.includes('function connect() {'))
  throw Error('Update the preview startup hook for the current app.');
const app = source
  .slice(0, startup)
  .replace('function connect() {', 'function unusedLiveConnection() {')
  .replaceAll('src="icon.png"', 'src={window.fixture.icon}')
  .replace("import './tv.css';", '')
  // Switching browser tabs should leave the preview on the same screen.
  .replace("document.addEventListener('visibilitychange',", "document.addEventListener('preview-reset',")
  .replace('render(<App />, root);', 'render(<App />, root); announce();')
  .replace('void savePair(null);', '')
  .replace('code = newCode();', "code = 'DEMO-ONLY';");
const code = (
  await build({
    stdin: {
      contents: [app, read('tools/preview/samples.js'), read('tools/preview/bridge.js')].join('\n'),
      loader: 'tsx',
      sourcefile: 'app.tsx',
      resolveDir: resolve('src')
    },
    jsx: 'automatic',
    jsxImportSource: 'preact',
    define: { __VERSION__: JSON.stringify('Design preview') },
    bundle: true,
    minify: true,
    format: 'iife',
    target: 'chrome76',
    write: false
  })
).outputFiles[0].text;
const css = read('src/tv.css').replace(
  '/SourceSerif4.ttf',
  fixture.font || 'data:font/ttf;base64,' + base64('public/SourceSerif4.ttf')
);
delete fixture.font;
const script = ('window.fixture=' + JSON.stringify(fixture) + ';\n' + code).replace(/<\/script/gi, '<\\/script');
const doc =
  '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="connect-src \'none\'; img-src data: blob:; media-src data:; font-src data:"><title>BlackPearl TV</title><style>' +
  css +
  '</style></head><body><div id="app"></div><script>' +
  script +
  '</script></body></html>';
const shell = read('tools/preview/review.html');
const path = 'artifacts/BlackPearl-TV-' + values.name;
mkdirSync('artifacts', { recursive: true });
for (const inline of [true, false]) {
  const template = inline ? shell.replace(/<!-- desktop -->[^]*?<!-- end desktop -->/, '') : shell;
  const output = path + (inline ? '-inline' : '') + '.html';
  writeFileSync(
    output,
    template.replace('PLACEHOLDER', () => JSON.stringify(doc).replace(/<\//g, '<\\/')),
    { mode: 0o600 }
  );
  console.log(resolve(output));
}
