// Run against an unpacked Chrome extension, in a new temporary profile.
// node hy-worker.cjs path/to/chrome-mv3 [inputs.json]
const {withExtension} = require('./mt-browser.cjs')
const {texts,hy} = require('./mt.json')
const fs = require('node:fs')
const assert = require('node:assert/strict')
const {resolve} = require('node:path')

async function download(page, mirrorUrl) {
  const model = hy.model
  await page.goto(new URL('/options.html',page.url()).href)
  const reply = await page.evaluate(({model,mirrorUrl})=>chrome.runtime.sendMessage({
    type:'fluentReadPrepareLocalTranslationModel',model,preference:'official',mirrorUrl
  }),{model,mirrorUrl})
  assert(reply?.success,JSON.stringify(reply))
  const task = await page.evaluate(model=>new Promise((resolve,reject)=>{
    const name='fluentReadLocalTranslationDownloadsV2'
    const timer=setTimeout(()=>reject(Error('Download timeout')),1200000)
    const check=snapshot=>{
      const selected=snapshot?.tasks.find(r=>r.model===model)
      if(!['ready','error'].includes(selected?.phase))return
      chrome.storage.onChanged.removeListener(listener)
      clearTimeout(timer)
      resolve(selected)
    }
    const listener=changes=>check(changes[name]?.newValue)
    chrome.storage.onChanged.addListener(listener)
    chrome.storage.local.get(name).then(s=>check(s[name]))
  }),model)
  assert.equal(task.phase,'ready',JSON.stringify(task))
  assert.equal(task.downloadedBytes,task.totalBytes)
}
async function run(page, inputs, count=1, file='localTranslationWorker.js', passes=1) {
  return page.evaluate(async ({model,inputs,count,file,passes})=>{
    const meta = (await navigator.gpu?.requestAdapter())?.info
    const pending=new Map()
    const start=performance.now()
    const worker=new Worker(chrome.runtime.getURL(file),{type:'module'})
    let seq=0
    const submit=(text,sourceLanguage='en',targetLanguage='zh')=>new Promise((resolve,reject)=>{
      const requestId=++seq
      const timer=setTimeout(()=>reject(Error('Timed out: '+requestId)),120000)
      pending.set(requestId,r=>{clearTimeout(timer);resolve(r)})
      worker.postMessage({type:'translate',model,text,sourceLanguage,targetLanguage,requestId})
    })
    worker.onmessage=({data:r})=>{
      pending.get(r.requestId)?.(r)
      pending.delete(r.requestId)
    }
    const cold=await submit('Let’s try some simple Python commands.')
    if(!cold.success)throw Error(cold.error)
    const coldMs=performance.now()-start
    const rounds=[]
    for(let n=0;n<passes;n++){
      const epoch=performance.now()
      let next=0
      const rows=[]
      async function consume(){
        while(next<inputs.length){
          const i=next++
          const at=performance.now()-epoch
          const result=await submit(inputs[i])
          rows.push({i,at:Math.round(at),end:Math.round(performance.now()-epoch),
            ms:Math.round(result.elapsedMs),out:result.result,error:result.error})
        }
      }
      await Promise.all(Array.from({length:count},consume))
      rounds.push(rows)
    }
    worker.terminate()
    return {version:chrome.runtime.getManifest().version,vendor:meta?.vendor,jspi:'Suspending' in WebAssembly,
      coldMs:Math.round(coldMs),fallback:cold.backend,rounds}
  },{model:hy.model,inputs,count,file,passes})
}
module.exports={download,run}
if(require.main===module) {
  const [folder,inputs]=process.argv.slice(2)
  withExtension(resolve(folder),[],async page=>{
    await download(page,process.env.MT_MIRROR)
    const result=await run(page,inputs?JSON.parse(fs.readFileSync(inputs)):texts,2,undefined,3)
    console.log(JSON.stringify(result,null,2))
  }).catch(e=>{console.error(e);process.exitCode=1})
}
