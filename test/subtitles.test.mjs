import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  entryPoints: ['src/player.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false
});
const { cues, Player } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);
const srt = (text) => '1\r\n00:00:01,250 --> 00:00:03,500\r\n' + text + '\r\n\r\n';

test('SubRip keeps the words and honors alignment even inside a combined formatting block', () => {
  assert.deepEqual(cues(srt('{\\an8}<i>Platform four</i>\r\n{\\i1}Arriving{\\i0}')), [
    { start: 1.25, end: 3.5, text: 'Platform four\nArriving', alignment: 8 }
  ]);
  for (let alignment = 1; alignment <= 9; alignment++) {
    const [cue] = cues(srt('{\\b1\\an' + alignment + '\\pos(320,80)}Text{\\b0}'));
    assert.equal(cue.alignment, alignment);
    assert.equal(cue.text, 'Text');
  }
});

test('standalone alignment, plain braces and literal backslashes in SubRip', () => {
  const text = '\\an8 Arrivals\r\n{door opens} C:\\an8\\file';
  assert.equal(cues(srt(text))[0].text, 'Arrivals\n{door opens} C:\\an8\\file');
  assert.equal(cues(srt('{door opens}'))[0].alignment, 2);
  assert.deepEqual(cues(srt('{\\an8}')), []);
});

test('ASS keeps line breaks, commas and positioning without showing comments or style commands', () => {
  const line = 'Dialogue: 0,0:00:00.50,0:00:02.00,Default,,0,0,0,,{comment}{\\an7\\i1}Look,\\Nup\\hhere!{\\i0}';
  assert.deepEqual(cues(line), [{ start: 0.5, end: 2, text: 'Look,\nup\u00a0here!', alignment: 7 }]);
});

test('simultaneous cues stack per row and disappear at their end time', () => {
  const video = { currentTime: 1.25 };
  const player = new Player(
    video,
    {},
    () => {},
    () => {}
  );
  player.showing = cues(srt('{\\an8}Station') + srt('Hello') + srt('{\\an1}Goodbye'));
  assert.deepEqual(
    [...player.captions],
    [
      ['top', [{ side: 'center', text: 'Station' }]],
      [
        'bottom',
        [
          { side: 'center', text: 'Hello' },
          { side: 'left', text: 'Goodbye' }
        ]
      ]
    ]
  );
  video.currentTime = 3.5;
  assert.equal(player.captions.size, 0);
});
