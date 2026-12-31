import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/tracks.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false
});
const { selectedTrack, trackLabel } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

test('track labels lead with the language and keep distinct titles and layouts', () => {
  for (const [language, title, layout, name, detail] of [
    ['jpn', null, '5.1', 'Japanese', '5.1'],
    ['ENG', 'English SDH', null, 'English', 'SDH'],
    ['en-US', 'English 5.1', '5.1', 'English', '5.1'],
    ['ru', 'Russian', null, 'Russian', ''],
    ['fre', 'Commentary', 'Stereo', 'French', 'Commentary · Stereo'],
    ['fra', 'fra.srt', null, 'French', ''],
    ['deu', 'Track 3', null, 'German', ''],
    ['und', 'Original', 'Stereo', 'Original', 'Stereo'],
    [null, null, '5.1', 'Track 3', '5.1']
  ]) {
    assert.deepEqual(trackLabel({ index: 2, language, title, layout }), { name, detail });
  }
});

test('the current track follows stream indices and distinguishes Off from missing tracks', () => {
  const stream = { subtitleTracks: [{ index: 7, language: 'es' }], subtitleTrack: 7 };
  const subtitles = () => selectedTrack(stream, 'subtitle', 'Subtitles').name;
  assert.equal(subtitles(), 'Spanish');
  stream.subtitleTrack = null;
  assert.equal(subtitles(), 'Off');
  stream.subtitleTrack = -1;
  assert.equal(subtitles(), 'Off');
  stream.subtitleTracks = [];
  assert.equal(subtitles(), 'Subtitles');
  assert.equal(selectedTrack({}, 'audio', 'Audio').name, 'Audio');
});
