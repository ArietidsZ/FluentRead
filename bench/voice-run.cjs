// node voice-run.cjs <FluentRead checkout> [webgpu|wasm]  (default: both, fresh worker per backend)
const assert = require('node:assert/strict')
const {resolve} = require('node:path')
const {withExtension} = require('./mt-browser.cjs')
const {model, revision, inputs, inputOrder, sampleRate} = require('./voice.json')

async function measure(page, ctx, backends) {
  const prefix = `https://huggingface.co/${model}/resolve/${revision}/`
  const files = ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'onnx/model.onnx',
    'voices/af_maple.bin', 'voices/zf_001.bin']
  await page.evaluate(async ({prefix, files, mirror}) => {
    const weights = await caches.open('transformers-cache')
    const voices = await caches.open('kokoro-voices')
    for (const file of files) {
      const url = prefix + file
      const response = await fetch(mirror ? url.replace('https://huggingface.co', mirror) : url)
      if (!response.ok) throw Error(`${file}: HTTP ${response.status}`)
      await (file.startsWith('voices/') ? voices : weights).put(url, response)
    }
  }, {prefix, files, mirror: process.env.MT_MIRROR})
  await ctx.setOffline(true)
  const requests = []
  ctx.on('request', r => { if (/huggingface\.co|modelscope\.cn/.test(r.url())) requests.push(r.resourceType()) })
  for (const backend of backends) {
    const result = await page.evaluate(async ({backend, inputs, inputOrder, sampleRate}) => {
      const worker = new Worker(chrome.runtime.getURL('localTtsWorker.js'), {type: 'module'})
      let requestId = 0
      function send(payload) {
        return new Promise((ok, fail) => {
          let n = 0, power = 0, peak = 0, firstMs
          const start = performance.now()
          const timeout = setTimeout(() => fail(Error('Worker timeout')), 120000)
          worker.onerror = event => { clearTimeout(timeout); fail(Error(event.message)) }
          worker.onmessage = ({data}) => {
            const ms = Math.round(performance.now() - start)
            if (!data.success || data.requestId !== requestId || data.backend !== backend) {
              clearTimeout(timeout)
              return fail(Error(data.error ?? `Unexpected request/backend: ${data.requestId}/${data.backend}`))
            }
            if (data.kind === 'chunk') {
              firstMs ??= ms
              if (data.samplingRate !== sampleRate) return fail(Error('Unexpected sampling rate'))
              n += data.pcm.length
              for (const x of data.pcm) { power += x * x; peak = Math.max(peak, Math.abs(x)) }
              return
            }
            clearTimeout(timeout)
            if (payload.type === 'prepare') return ok(ms)
            const rms = Math.sqrt(power / n)
            if (data.kind !== 'done' || !(n > 1000 && rms > 0.001 && Number.isFinite(peak))) {
              return fail(Error('Invalid audio'))
            }
            ok([firstMs, ms, n, rms, peak])
          }
          worker.postMessage({...payload, requestId: ++requestId, ...(backend === 'wasm' ? {device: 'wasm'} : {})})
        })
      }
      try {
        const prepareMs = await send({type: 'prepare'})
        const rows = []
        for (const i of inputOrder) {
          const [voice, text] = inputs[i]
          rows.push(await send({type: 'synthesize-stream', generation: 1, utteranceId: String(rows.length + 1),
            text, voice, speed: 1, immediateFirstChunk: true}))
        }
        return {backend, prepareMs, rows}
      } finally {
        worker.terminate()
      }
    }, {backend, inputs, inputOrder, sampleRate})
    assert.deepEqual(requests, [])
    console.log(JSON.stringify(result))
  }
}

const [repo, selected] = process.argv.slice(2)
assert(repo && (!selected || ['webgpu', 'wasm'].includes(selected)), 'Expected checkout and optional backend')
withExtension(resolve(repo, '.output/chrome-mv3'), [], (page, ctx) =>
  measure(page, ctx, selected ? [selected] : ['webgpu', 'wasm'])
).catch(e => { console.error(e.message); process.exitCode = 1 })
