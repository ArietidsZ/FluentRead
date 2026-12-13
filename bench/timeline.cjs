// Replay the browser worker output through FluentRead's actual complete-capture stabilizer.
// node timeline.cjs ../FluentRead small base tiny
const fs = require('node:fs')
const path = require('node:path')
const { createRequire } = require('node:module')
const assert = require('node:assert/strict')
const [checkout, ...models] = process.argv.slice(2)
const repo = path.resolve(checkout)
const load = createRequire(path.join(repo, 'package.json'))
const { outputFiles } = load('esbuild').buildSync({
  stdin: {
    contents: `export * from './speechAlignment'
      export * from './streamingTranscript'
      export * from './cueTimeline'
      export {consolidateVideoAiFullCues} from './fullCapture'
      export {buildAsrTranslationTrack} from '../sentenceTimeline'`,
    resolveDir: path.join(repo, 'src/features/video-subtitle/content/video-ai'),
  },
  alias: {'@': repo}, platform: 'node', bundle: true, write: false, format: 'cjs',
  define: {'import.meta.env.BROWSER': '"chrome"'},
})
const mod = { exports: {} }
new Function('module', 'require', outputFiles[0].text)(mod, load)
const fr = mod.exports
const bytes = fs.readFileSync('ted.pcm')
const audio = Float32Array.from(new Int16Array(bytes.buffer, bytes.byteOffset, bytes.length / 2), s => s / 32768)
for (const model of models) {
  const { rows } = JSON.parse(fs.readFileSync(`real-${model}-webgpu.json`))
  const stream = new fr.VideoAiTranscriptStabilizer({ mode: 'complete' })
  const cues = new Map()
  const absorb = list => list.forEach(c => cues.set(c.cueId, {...c, availableAtMs: 0, translationAvailableAtMs: 0}))
  let previousEnd = 0, speechEnd = 0
  for (const row of rows) {
    if (row.start >= previousEnd) {
      absorb(stream.flush(0, true))
      stream.reset(true)
    }
    const pcm = audio.slice(row.start * 16, row.end * 16)
    const segments = fr.alignVideoAiSegmentsToSpeech(pcm, row.segments, speechEnd - row.start)
    speechEnd = row.start + Math.max(0, ...segments.map(s => s.endMs))
    absorb(stream.ingest({startMs: row.start, durationMs: row.end - row.start, availableAtMs: 0, text: row.text, segments}))
    previousEnd = row.end
  }
  absorb(stream.flush(0, true))
  const final = fr.normalizeVideoAiSubtitleTimeline(fr.consolidateVideoAiFullCues(fr.mergeVideoAiSubtitleCues([...cues.values()])))
  const { phrases, context } = fr.buildAsrTranslationTrack(final, 'whisper')
  const times = list => list.map(c => [c.startMs, c.durationMs])
  assert.deepEqual(times(phrases), times(final))
  const unique = new Set(phrases.map(c => c.text))
  console.log(model, final.length, 'regions;', unique.size, 'distinct translation inputs')
  for (const text of unique) if (!final.some(c => c.text === text)) console.log(text)
  fs.writeFileSync(`aligned-${model}.json`, JSON.stringify({final, phrases, context}, null, 2))
}
