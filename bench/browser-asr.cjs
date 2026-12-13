// Run the production Whisper worker in a fresh Chromium extension profile.
const assert = require('node:assert/strict')
const { once } = require('node:events')
const fs = require('node:fs')
const http = require('node:http')
const path = require('node:path')

function plan(tag) {
  assert.match(tag, /^(tiny|base|small)(-(tiny|base|small))?$/)
  const [model, schedule = model] = tag.split('-')
  const spans = []
  // On this exact TED clip sliceLocalMediaWindows found no pause cuts or silent windows.
  for (let start = 0; ; ) {
    const duration = schedule === 'tiny' ? 10000 : start === 0 ? 12000 : 26000
    const end = Math.min(start + duration, 100000)
    spans.push([start, end])
    if (end === 100000) break
    start = end - 1200
  }
  return { tag, model, spans }
}

function assets(models) {
  const files = new Map([['/jfk.pcm', 'jfk.pcm'], ['/ted.pcm', 'ted.pcm']])
  for (const model of models) {
    const dir = model === 'tiny' ? 'whisper' : `whisper-${model}`
    const encoder = model === 'small' ? 'encoder_model.onnx' : 'encoder_model_q4.onnx'
    for (const name of ['config.json', 'tokenizer.json', 'tokenizer_config.json', 'generation_config.json',
      'preprocessor_config.json', `onnx/${encoder}`, 'onnx/decoder_model_merged_q4.onnx']) {
      files.set(`/${model}/resolve/master/${name}`, path.join(dir, name))
    }
  }
  assert.equal(fs.statSync('jfk.pcm').size, 352000)
  assert.equal(fs.statSync('ted.pcm').size, 3200000)
  for (const file of files.values()) fs.accessSync(file, fs.constants.R_OK)
  return files
}

async function preload({ origin, routes }) {
  const cache = await caches.open('transformers-cache')
  const audio = {}
  for (const route of routes) {
    const response = await fetch(origin + route)
    if (!response.ok) throw Error(`${route}: ${response.status}`)
    if (route.endsWith('.pcm')) {
      audio[route] = Float32Array.from(new Int16Array(await response.arrayBuffer()), v => v / 32768)
    } else {
      await cache.put('https://modelscope.cn/models/onnx-community/whisper-' + route.slice(1), response)
    }
  }
  return audio
}

async function measure({ model, spans, audio }) {
  const worker = new Worker(chrome.runtime.getURL('videoTranscriptionWorker.js'), { type: 'module' })
  let requestId = 0
  function send(payload) {
    return new Promise((resolve, reject) => {
      const start = performance.now()
      const timer = setTimeout(() => reject(Error(`Timeout: ${model} ${payload.type}`)), 180000)
      worker.onmessage = ({ data }) => {
        clearTimeout(timer)
        if (!data.success) return reject(Error(data.error))
        if (data.backend !== 'webgpu' || data.model !== model) return reject(Error(`Got ${data.model}/${data.backend}`))
        resolve({ ...data, ms: Math.round(performance.now() - start) })
      }
      worker.onerror = e => { clearTimeout(timer); reject(Error(e.message)) }
      worker.postMessage({ requestId: ++requestId, model, ...payload })
    })
  }
  try {
    const prepare = await send({ type: 'prepare' })
    const run = audio => send({ type: 'transcribe', sourceLanguage: 'en', audio })
    const jfk = await run(audio['/jfk.pcm'])
    const rows = []
    for (const [start, end] of spans) {
      const result = await run(audio['/ted.pcm'].slice(start * 16, end * 16))
      rows.push({ start, end, ...result })
    }
    return { prepare, jfk, rows }
  } finally {
    worker.terminate()
  }
}

async function main(args) {
  const preview = args[0] === '--windows'
  const runs = (preview ? args.slice(1) : args).map(plan)
  if (!runs.length) throw Error('Usage: node browser-asr.cjs [--windows] tiny base small tiny-small small-tiny')
  if (preview) return console.log(JSON.stringify(runs))
  if (!process.env.FR_BUILD) throw Error('Set FR_BUILD to the unpacked Chrome MV3 build directory')
  const ext = path.resolve(process.env.FR_BUILD)
  fs.accessSync(path.join(ext, 'videoTranscriptionWorker.js'))
  const files = assets(new Set(runs.map(run => run.model)))
  const { chromium } = require('playwright')
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: true, ignoreDefaultArgs: ['--disable-extensions'],
    args: [`--disable-extensions-except=${ext}`, `--load-extension=${ext}`, '--disable-background-networking'],
  })
  const server = http.createServer((req, res) => {
    const file = files.get(req.url)
    if (!file) return res.writeHead(404).end()
    res.writeHead(200, {
      'Access-Control-Allow-Origin': '*', 'Content-Length': fs.statSync(file).size,
      'Content-Type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream',
    })
    fs.createReadStream(file).pipe(res)
  })
  try {
    server.listen(0, '127.0.0.1')
    await once(server, 'listening')
    const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker')
    const page = await ctx.newPage()
    await page.goto(new URL('/popup.html', sw.url()).href)
    const origin = `http://127.0.0.1:${server.address().port}`
    const audio = await page.evaluateHandle(preload, { origin, routes: [...files.keys()] })
    await ctx.setOffline(true)
    for (const run of runs) {
      const result = await page.evaluate(measure, { ...run, audio })
      const name = `real-${run.tag}-webgpu.json`
      fs.writeFileSync(name, JSON.stringify(result, null, 2))
      console.log(name, result.prepare.ms, result.jfk.ms, result.rows.reduce((ms, row) => ms + row.ms, 0))
    }
  } finally {
    server.close()
    server.closeAllConnections()
    await ctx.close()
  }
}

main(process.argv.slice(2)).catch(error => { console.error(error); process.exitCode = 1 })
