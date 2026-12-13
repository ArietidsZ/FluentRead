// Recompute the tables with Node only. All output IDs are zero-based, local to each model.
const assert = require('node:assert/strict')
const {texts, hy, opus} = require('./mt.json')
const voice = require('./voice.json')

function median(values) {
  assert(values.length && values.every(x => Number.isFinite(x) && x > 0))
  const sorted = [...values].sort((a, b) => a - b)
  return (sorted[(sorted.length - 1) >> 1] + sorted[sorted.length >> 1]) / 2
}

function report(name, model, run, reference, count) {
  assert.equal(run.ms.length, count)
  assert.equal(run.out.length, count)
  const outputs = run.out.map(id => model.outputs[id])
  for (const text of outputs) assert.match(text, /\p{Script=Han}/u)
  const exact = outputs.filter((s, i) => s === model.outputs[reference.out[i % texts.length]]).length
  const first = run.syntaxMs ?? run.firstMs ?? '–'
  const ready = run.readyMs ?? run.loadMs ?? '–'
  const encoder = run.encoderMs ? `, encoder p50 ${median(run.encoderMs).toFixed(2)}` : ''
  console.log(`${name}: ready ${ready}, first ${first}, warm p50 ${median(run.ms).toFixed(1)} ms${encoder}, exact ${exact}/${count}`)
  return exact
}

assert.equal(texts.length, 6)
const {companion, browser} = hy.pairedTrial
report('Hy-MT paired', hy, companion, browser, 6)
report('Hy-MT browser', hy, browser, companion, 6)
assert.deepEqual(companion.out.map(i => hy.outputs[i]), browser.out.map(i => hy.outputs[i]))
console.log(`Median ratio: ${(median(browser.ms) / median(companion.ms)).toFixed(2)}x`)
report('wllama auto', hy, hy.browserTrial.auto, browser, 18)
report('wllama CPU', hy, hy.browserTrial.gpuDisabled, browser, 6)
assert.equal(hy.bridgeCacheN.length, 18)
for (const [name, run] of Object.entries(hy.bridge)) {
  assert.match(run.syntax, /^(句法|语法)$/)
  report(name, hy, run, browser, 18)
}

const {wasm} = opus.browserTrial
for (const [name, run] of Object.entries(opus.browserTrial)) {
  assert.equal(run.firstOut, run.out[0])
  report(`OPUS ${name}`, opus, run, wasm, 6)
}
for (const [n, run] of Object.entries(opus.ort.threads)) {
  assert.equal(run.encoderMs.length, 18)
  report(`ORT CPU ×${n}`, opus, {...run, out: opus.ort.outAllThreads}, wasm, 18)
}

assert.equal(voice.sampleRate, 24000)
for (const [name, {prepareMs, rows}] of Object.entries(voice.runs)) {
  assert.equal(rows.length, voice.inputOrder.length)
  for (const [pcm, done, samples, rms, peak] of rows) {
    assert(0 < pcm && pcm <= done && samples > 1000 && rms > 0.001 && rms <= peak && peak < 1)
  }
  const [cold, ...warm] = rows
  assert.equal(warm.length, 8)
  const p50 = column => median(warm.map(row => row[column]))
  const seconds = warm.reduce((n, row) => n + row[2], 0) / voice.sampleRate
  const wall = warm.reduce((n, row) => n + row[1], 0) / 1000
  console.log(`Kokoro ${name}: prepare ${prepareMs}, cold PCM/done ${cold[0]}/${cold[1]}, ` +
    `prepare + PCM ${prepareMs + cold[0]}, warm PCM/done p50 ${p50(0)}/${p50(1)} ms, ` +
    `RTF ${wall}/${seconds} = ${(wall / seconds).toFixed(3)}`)
}
assert.deepEqual(voice.runs.webgpu.rows.map(r => r[2]), voice.runs.wasm.rows.map(r => r[2]))
