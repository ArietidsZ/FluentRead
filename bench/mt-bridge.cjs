// node mt-bridge.cjs <FluentRead checkout> <GGUF>  (llama-server on PATH or LLAMA_SERVER)
const assert = require('node:assert/strict')
const {spawn, spawnSync} = require('node:child_process')
const {once} = require('node:events')
const {resolve} = require('node:path')
const {createInterface} = require('node:readline')
const {texts, hy} = require('./mt.json')

async function withBridge(repo, gguf, test) {
  assert(repo && gguf, 'Expected FluentRead checkout and GGUF file')
  const cli = resolve(repo, 'scripts/local-companion/hy-mt.mjs')
  const start = performance.now()
  const child = spawn(process.execPath, [cli, gguf, '--port', '0'], {stdio: ['ignore', 'pipe', 'inherit']})
  const lines = createInterface({input: child.stdout})[Symbol.asyncIterator]()
  const stop = () => {
    if (process.platform === 'win32') spawnSync('taskkill', ['/PID', String(child.pid), '/T', '/F'])
    else child.kill()
  }
  const timeout = setTimeout(stop, 180000)
  try {
    const url = (await lines.next()).value?.match(/http:\/\/127\.0\.0\.1:\d+$/)?.[0]
    const nextCode = async () => {
      const code = (await lines.next()).value?.match(/^Pairing code: (\S+)$/)?.[1]
      assert(code, 'No pairing code from launcher')
      return code
    }
    assert(url, 'Launcher did not report its loopback URL')
    const code = await nextCode()
    clearTimeout(timeout)
    return await test({url, code, nextCode, start})
  } finally {
    clearTimeout(timeout)
    if (child.exitCode === null && child.signalCode === null) {
      const exited = once(child, 'exit')
      stop()
      await exited
    }
  }
}

async function benchmark({url, code, nextCode, start}) {
  async function post(path, body, token, expected = 200) {
    const headers = {'Content-Type': 'application/json'}
    if (token) headers.Authorization = `Bearer ${token}`
    const response = await fetch(url + path, {
      method: 'POST', headers, body: JSON.stringify(body), redirect: 'error', signal: AbortSignal.timeout(52000)
    })
    assert.equal(response.status, expected)
    return response.json()
  }
  const pair = '/v1/fluentread/pair'
  const {bridgeToken} = await post(pair, {code})
  const manifest = await (await fetch(url + '/.well-known/fluentread-capabilities.json')).json()
  const {endpoint, model} = manifest.capabilities.llm
  const readyMs = Math.round(performance.now() - start)
  assert.equal(model, hy.model)
  assert(bridgeToken)

  async function translate(text) {
    const estimate = text.split('').reduce((sum, c) => sum + (c.charCodeAt(0) > 127 ? 4 : 1.25), 0)
    const body = {
      model, messages: [{role: 'user', content: `将以下文本翻译成Chinese，注意只需要输出翻译后的结果，不要额外解释：\n\n${text}`}],
      max_tokens: Math.min(768, Math.max(96, Math.ceil(estimate) + 64)),
      temperature: 0.7, top_p: 0.6, top_k: 20, seed: 42, stream: false
    }
    const t = performance.now()
    const reply = await post(endpoint, body, bridgeToken)
    const ms = +(performance.now() - t).toFixed(2)
    assert.equal(reply.choices[0].finish_reason, 'stop')
    const output = reply.choices[0].message.content
    assert.match(output, /\p{Script=Han}/u)
    return {ms, output, cacheN: reply.timings?.cache_n}
  }
  const first = await translate('Syntax')
  const rows = []
  for (let pass = 0; pass < 3; pass++) {
    for (const text of texts) rows.push(await translate(text))
  }
  await post(pair, {code}, undefined, 403)
  await post(endpoint, {model: 'other'}, bridgeToken, 404)
  await post('/v1/fluentread/unpair', {}, bridgeToken)
  await post(endpoint, {model}, bridgeToken, 401)
  const paired = await post(pair, {code: await nextCode()})
  assert(paired.bridgeToken && paired.bridgeToken !== bridgeToken)
  console.log(JSON.stringify({target: manifest.service.hardware, readyMs, first, rows}, null, 2))
}

module.exports = {withBridge}
if (require.main === module) {
  withBridge(process.argv[2], process.argv[3], benchmark).catch(e => { console.error(e.message); process.exitCode = 1 })
}
