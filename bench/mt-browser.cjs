// node mt-browser.cjs <FluentRead checkout> paired|hy|cpu|opus|opus-webgpu|opus-webnn-npu [GGUF]
const assert = require('node:assert/strict')
const {randomUUID} = require('node:crypto')
const fs = require('node:fs')
const {tmpdir} = require('node:os')
const {join, resolve} = require('node:path')
// Playwright forces every attached tab to appear focused. For the background
// test, skip that one CDP command in the driver (no extension/page changes).
if (process.env.MT_NATURAL_TABS) {
  require('node:module').registerHooks({load(url, context, next) {
    const result = next(url, context)
    if (!url.endsWith('/playwright-core/lib/coreBundle.js')) return result
    const js = String(result.source)
    const command = 'promises2.push(this._client.send("Emulation.setFocusEmulationEnabled", { enabled: true }));'
    assert(js.includes(command), 'Use playwright 1.66.0 for the visibility check')
    return {...result, source:js.replace(command,'void 0;')}
  }})
}
const {chromium} = require('playwright')
const {withBridge} = require('./mt-bridge.cjs')
const {texts, hy, opus} = require('./mt.json')

async function withExtension(build, flags, test) {
  const ctx = await chromium.launchPersistentContext('', {
    channel: 'chromium', headless: !process.env.MT_HEADED, locale: 'en-US', ignoreDefaultArgs: ['--disable-extensions',
      ...(process.env.MT_NATURAL_TABS ? ['--disable-backgrounding-occluded-windows', '--disable-renderer-backgrounding', '--disable-background-timer-throttling'] : [])],
    args: [...flags, `--disable-extensions-except=${build}`, `--load-extension=${build}`,
      '--disable-background-networking', '--no-first-run']
  })
  try {
    const sw = ctx.serviceWorkers()[0] ?? await ctx.waitForEvent('serviceworker')
    const page = await ctx.newPage()
    await page.goto(new URL('/popup.html', sw.url()).href)
    return await test(page, ctx)
  } finally {
    await ctx.close()
  }
}

async function trial(page, repo, mode, gguf) {
  const isOpus = mode.startsWith('opus')
  const {model} = isOpus ? opus : hy
  const send = msg => page.evaluate(msg => chrome.runtime.sendMessage(msg), msg)
  const state = async () => (await send({type: 'fluentReadGetLocalTranslationModelState'})).tasks.find(t => t.model === model)
  const comp = (action, args) => send({type: 'fluentReadLocalCompanion', action, ...args})
  const {value} = await send({type: 'configStorageRead', key: 'local:config'})
  const config = typeof value === 'string' ? JSON.parse(value) : value ?? {}
  const saved = await send({
    type: 'persistConfig', clientId: 'mt-bench', sequence: 1, baseRevision: config.__fluentConfigRevision,
    config: {...config, on: true, uiLanguageSetupCompleted: true, from: 'auto', to: 'zh-Hans',
      service: 'localTranslation', model: {...config.model, localTranslation: model}, translationMaxRetries: 0}
  })
  assert(saved.success, saved.error)
  await page.goto(new URL('/options.html', page.url()).href)
  async function download() {
    const reply = await send({type: 'fluentReadPrepareLocalTranslationModel', model,
      preference: 'official', mirrorUrl: process.env.MT_MIRROR})
    assert(reply.success, reply.error)
    await page.waitForFunction(async model => {
      const key = 'fluentReadLocalTranslationDownloadsV2'
      const task = (await chrome.storage.local.get(key))[key]?.tasks.find(t => t.model === model)
      return ['ready', 'error'].includes(task?.phase)
    }, model, {polling: 500, timeout: 1200000})
    const task = await state()
    assert.equal(task.phase, 'ready', task.error)
    assert.equal(task.downloadedBytes, task.totalBytes)
  }
  async function translate(text) {
    const start = performance.now()
    const reply = await send({type: 'fluentReadTryLocalTranslation', model, text,
      requestId: randomUUID(), targetLanguage: 'zh-Hans'})
    const ms = +(performance.now() - start).toFixed(isOpus || mode === 'paired' ? 0 : 2)
    assert(reply.success, reply.error)
    assert.match(reply.result, /\p{Script=Han}/u)
    return {ms, output: reply.result}
  }
  async function measure(passes) {
    const rows = []
    for (let pass = 0; pass < passes; pass++) {
      for (const text of texts) rows.push(await translate(text))
    }
    return rows
  }
  const adapter = await page.evaluate(async () => (await navigator.gpu?.requestAdapter())?.info?.vendor ?? null)
  if (mode === 'paired') {
    const native = await withBridge(repo, gguf, async ({url, code}) => {
      assert((await comp('updatePrefs', {patch: {enabled: true, baseUrl: url}})).success)
      const {snapshot} = await comp('pair', {code})
      assert.equal(snapshot.state, 'ready')
      const first = await translate('Syntax')
      assert.match(first.output, /句法|语法/)
      assert.equal((await state()).phase, 'idle')
      await download()
      const rows = await measure(1)
      assert.equal((await comp('status')).snapshot.state, 'ready')
      return {target: snapshot.hardware, first, rows}
    })
    const fallback = await translate('3.1.3. Lists')
    assert.match(fallback.output, /列表/)
    assert.equal((await comp('status')).snapshot.state, 'fallback-browser')
    assert((await comp('updatePrefs', {patch: {enabled: false}})).success)
    const browser = await measure(1)
    const exact = browser.filter((r, i) => r.output === native.rows[i].output).length
    return {mode, adapter, native, fallback, browser, exact}
  }
  await download()
  const first = await translate(isOpus ? texts[0] : 'Let’s try some simple Python commands.')
  return {mode, adapter, first, rows: await measure(mode === 'hy' ? 3 : 1)}
}

async function main(repo, mode, gguf) {
  assert(repo && ['paired', 'hy', 'cpu', 'opus', 'opus-webgpu', 'opus-webnn-npu'].includes(mode), 'Check arguments')
  const flags = mode === 'cpu' ? ['--disable-gpu', '--disable-software-rasterizer'] : []
  const build = resolve(repo, '.output/chrome-mv3')
  const scratch = mode.startsWith('opus-') ? fs.mkdtempSync(join(tmpdir(), 'mt-probe-')) : null
  try {
    if (scratch) {
      // Diagnostic only: ask ORT for a different device in an isolated copy of the bundle.
      fs.cpSync(build, scratch, {recursive: true})
      const file = join(scratch, 'localTranslationWorker.js')
      const code = fs.readFileSync(file, 'utf8')
      const needle = 'device:`wasm`,dtype:`q8`'
      assert.equal(code.split(needle).length, 2, 'Expected one OPUS q8 pipeline')
      fs.writeFileSync(file, code.replace(needle, needle.replace('wasm', mode.slice(5))))
      if (mode === 'opus-webnn-npu') flags.push('--enable-features=WebMachineLearningNeuralNetwork',
        '--enable-blink-features=MachineLearningNeuralNetwork')
    }
    const result = await withExtension(scratch ?? build, flags, page => trial(page, repo, mode, gguf))
    console.log(JSON.stringify(result, null, 2))
  } finally {
    if (scratch) fs.rmSync(scratch, {recursive: true, force: true})
  }
}

module.exports = {withExtension}
if (require.main === module) main(...process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1 })
