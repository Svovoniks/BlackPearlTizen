import assert from 'node:assert/strict';
import { test } from 'node:test';
import { build } from 'esbuild';

const bundle = await build({
  stdin: {
    contents: "export { Direct } from './src/direct'; export * as mp4 from 'mediabunny';",
    resolveDir: process.cwd()
  },
  bundle: true,
  platform: 'node',
  format: 'esm',
  write: false,
  // Direct.prefetch runs the real remuxer but only needs the browser's codec support check.
  banner: { js: 'const MediaSource = { isTypeSupported: () => true };' }
});
const { Direct, mp4 } = await import(
  'data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].contents).toString('base64')
);

// Generate each MP4 in memory using one FFmpeg keyframe per codec (libx264 / libx265).
// -f lavfi -i color=black:size=96x64,drawbox=0:0:32:32:white:fill -frames:v 1
// -c:v <encoder> -bsf:v 'filter_units=remove_types=6|39' -f rawvideo -
const frames = {
  avc: 'AAAAAWdkAAqs2UYmwEQAAAMABAAAAwDIPEiWWAAAAAFo6+PLIsAAAAFliIQAK//+9nN8CmtHM5Ut9rKWitV3uzWvyFDgqwmlfMGbF2DD82rWdelnUQ==',
  hevc: 'AAAAAUABDAH//wFgAAADAJAAAAMAAAMAHpWYCQAAAAFCAQEBYAAAAwCQAAADAAADAB6gMIEFllZpJMrwFoCAAAADAIAAAAyEAAAAAUQBwXK0IkAAAAEoAa8dgPcBW6rxenf/9Mwf//WIseZ8'
};

async function fixture(codec, rotation) {
  const output = new mp4.Output({ target: new mp4.BufferTarget(), format: new mp4.Mp4OutputFormat() });
  const source = new mp4.EncodedVideoPacketSource(codec);
  output.addVideoTrack(source, { rotation });
  await output.start();
  const frame = new mp4.EncodedPacket(Buffer.from(frames[codec], 'base64'), 'key', 0, 1);
  await source.add(frame, {
    decoderConfig: { codec: codec === 'avc' ? 'avc1.64000A' : 'hvc1.1.6.L30.90', codedWidth: 96, codedHeight: 64 }
  });
  await output.finalize();
  return output.target.buffer;
}

async function inspect(data) {
  const input = new mp4.Input({ formats: [mp4.MP4], source: new mp4.BufferSource(data) });
  try {
    const [track] = await input.getVideoTracks();
    return {
      codec: await track.getCodec(),
      rotation: await track.getRotation(),
      display: [await track.getDisplayWidth(), await track.getDisplayHeight()],
      packet: (await new mp4.EncodedPacketSink(track).getFirstPacket()).data
    };
  } finally {
    input.dispose();
  }
}

for (const codec of Object.keys(frames)) {
  for (const rotation of [0, 90, 180, 270]) {
    test(`direct playback preserves ${codec} video at ${rotation}°`, async (t) => {
      const data = await fixture(codec, rotation);
      const media = { get: async () => data };
      const direct = new Direct(media, { src: '' }, { streamId: 'clip', length: data.byteLength }, 0);
      t.after(() => direct.close());
      const [fragment] = await direct.prefetch();
      const result = await inspect(fragment.value.data);
      assert.equal(result.codec, codec);
      assert.equal(result.rotation, rotation);
      assert.deepEqual(result.display, rotation % 180 ? [64, 96] : [96, 64]);
      assert.deepEqual(result.packet, (await inspect(data)).packet);
    });
  }
}
