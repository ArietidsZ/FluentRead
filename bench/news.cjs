// Usage: node news.cjs path/to/chrome-mv3 label ground ars hn
// Uses a clean profile. Local reports include prompts derived from the public news pages.
const {chromium} = require('playwright')
const fs = require('node:fs')
const path = require('node:path')
const http = require('node:http')
const {once} = require('node:events')
const assert = require('node:assert/strict')
const [folder, label, ...sites] = process.argv.slice(2)
const ext = path.resolve(folder)
const urls = {ground:'https://ground.news/', ars:'https://arstechnica.com/', hn:'https://news.ycombinator.com/',
    tpu:'https://www.techpowerup.com/', vcz:'https://videocardz.com/'}
const model = process.env.QWEN_MODEL || 'qwen4-35b-a3b'
const server = process.env.QWEN_URL || 'http://127.0.0.1:8090'
const concurrent = Number(process.env.CONCURRENCY || 8)
const duration = Number(process.env.DURATION || 8000)
const batch = process.env.BATCH === '1'
const service = 'custom:news'

async function run(site) {
  let zero, active = 0, peak = 0
  const rows = []
  const proxy = http.createServer(async (req,res)=>{
    res.setHeader('access-control-allow-origin','*')
    res.setHeader('access-control-allow-headers','*')
    if(req.method==='OPTIONS') return res.writeHead(204).end()
    if(req.method!=='POST'||req.url!=='/v1/chat/completions') return res.writeHead(404).end()
    const chunks=[]
    for await (const chunk of req) chunks.push(chunk)
    let body=Buffer.concat(chunks)
    const data=JSON.parse(body)
    // Optional scheduling control: pin the same sampling on both builds, without
    // setting a custom body in the extension (that disables the compact protocol).
    if(process.env.FIXED){
      Object.assign(data,{reasoning_effort:'none',temperature:0})
      body=Buffer.from(JSON.stringify(data))
    }
    const row={at:Date.now()-zero, input:data.messages.at(-1).content,bytes:body.length,stream:data.stream,
      effort:data.reasoning_effort, kwargs:data.chat_template_kwargs,temperature:data.temperature}
    rows.push(row)
    peak=Math.max(++active,peak)
    const ac = new AbortController()
    res.on('close',()=>ac.abort())
    try {
      const reply = await fetch(server+req.url,{method:'POST',body,headers:{'content-type':'application/json'},signal:ac.signal})
      row.status=reply.status
      res.writeHead(reply.status,{'content-type':reply.headers.get('content-type')})
      const output=[]
      for await (const chunk of reply.body) {
        row.first??=Date.now()-zero
        output.push(chunk)
        res.write(chunk)
      }
      row.end=Date.now()-zero
      res.end()
      const text=Buffer.concat(output).toString()
      const parts=data.stream ? text.split('\n').filter(l=>l.startsWith('data: {')).map(l=>JSON.parse(l.slice(5)).choices?.[0]?.delta)
        : [JSON.parse(text).choices?.[0]?.message]
      row.answer=parts.map(p=>p?.content).join('')
      row.reasoning=parts.map(p=>p?.reasoning_content).join('').length
    }catch(e){row.error=e.name;res.end()}finally{active--}
  })
  proxy.listen(0,'127.0.0.1')
  await once(proxy,'listening')
  const ctx=await chromium.launchPersistentContext('',{channel:'chromium',locale:'en-US',headless:true,viewport:{width:1440,height:900},
    ignoreDefaultArgs:['--disable-extensions'],args:[`--disable-extensions-except=${ext}`,`--load-extension=${ext}`,'--mute-audio','--no-first-run']})
  try{
    const sw=ctx.serviceWorkers()[0]??await ctx.waitForEvent('serviceworker')
    const origin=new URL(sw.url()).host
    const control=await ctx.newPage()
    await control.goto(`chrome-extension://${origin}/popup.html`)
    const endpoint=`http://127.0.0.1:${proxy.address().port}/v1/chat/completions`
    const config={on:true,uiLanguageSetupCompleted:true,uiLanguage:'zh-CN',from:'auto',to:'zh-Hans',hotkey:'Control',
      service,customOpenAIProviders:[{id:service,name:'News',endpoint,models:[model]}],
      token:{[service]:'fixture'},apiKeys:{[service]:['fixture']},model:{[service]:model},translationMaxRetries:0,
      enableAIContext:false,enableAIMultiSegment:batch,maxConcurrentTranslations:concurrent}
    if(process.env.THINK)config.modelThinking={[service]:{[model]:process.env.THINK}}
    if(process.env.FIXED)config.modelThinking={[service]:{[model]:'auto'}}
    if(process.env.KWARGS)config.customBody={[service]:JSON.stringify({chat_template_kwargs:{enable_thinking:false}})}
    assert(await control.evaluate(async patch=>{
      const record=await chrome.runtime.sendMessage({type:'configStorageRead',key:'local:config'})
      const c=typeof record.value==='string'?JSON.parse(record.value):record.value||{}
      return (await chrome.runtime.sendMessage({type:'persistConfig',clientId:'news',sequence:1,config:{...c,...patch},
        ...(Number.isSafeInteger(c.__fluentConfigRevision)?{baseRevision:c.__fluentConfigRevision}:{})})).success
    },config))
    let hover
    if(process.env.HOVER){
      hover=await ctx.newPage()
      await hover.goto('https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map#syntax',{waitUntil:'domcontentloaded'})
      await hover.locator('main #syntax').scrollIntoViewIfNeeded()
    }
    const page=await ctx.newPage()
    ctx.on('console',m=>{if(['warning','error'].includes(m.type())&&m.location().url.includes(origin))console.error(m.text().slice(0,220))})
    const url=process.env.PAGE_URL || urls[site]
    const fixture=`news-${site}.html`
    const replay=fs.existsSync(fixture)
    if(replay) await page.route(/^https?:/,route=>{
      const src=route.request().url()
      const css=src.endsWith('.css')?path.basename(src):''
      if(src===url)return route.fulfill({path:fixture,contentType:'text/html;charset=utf-8'})
      if(css&&fs.existsSync(css))return route.fulfill({path:css,contentType:'text/css'})
      return route.abort()
    })
    const response=await page.goto(url,{waitUntil:'domcontentloaded',timeout:30000})
    assert(response.ok(),`${url} HTTP ${response.status()}`)
    await page.waitForTimeout(1300)
    assert(!/automated bot check|access denied|access blocked|verify you are human/i.test((await page.locator('body').innerText()).slice(0,500)))
    await page.locator('#fluent-read-page-styles').waitFor({state:'attached',timeout:8000})
    const id=await control.evaluate(async url=>(await chrome.tabs.query({url}))[0].id,page.url())
    const targets=await page.evaluate(site=>{
      const trace=window.newsTrace=[]
      const selector='.fluent-read-bilingual-content,.fluent-read-single-content'
      const titles=[...document.querySelectorAll({hn:'.athing .titleline > a',ars:'article :is(h1,h2,h3) a',ground:'article h2'}[site]||'article h2')]
      const original=titles.map(el=>el.innerText.trim().replace(/\s+/gu,' '))
      window.titleView=()=>titles.flatMap((el,i)=>{
        const r=el.getBoundingClientRect()
        return r.height&&r.width&&r.top<innerHeight&&r.bottom>0&&r.right>0&&r.left<innerWidth?[{i,source:original[i],y:Math.round(r.top)}]:[]
      }).sort((a,b)=>a.y-b.y)
      window.initialView=window.titleView()
      const seen=new WeakSet()
      const items=[...document.querySelectorAll('h1,h2,h3,h4,p,a,span,strong,div')].filter(el=>{
        if(el.childElementCount>4||!el.textContent.trim()||el.textContent.trim().length<28)return false
        const r=el.getBoundingClientRect()
        return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight&&r.right>0&&r.left<innerWidth
      })
      const anchors=items.filter(el=>!items.some(other=>el!==other&&el.contains(other)))
      const meta=anchors.map((el,i)=>({i,y:Math.round(el.getBoundingClientRect().top),tag:el.tagName,
        landmark:el.closest('header,nav,article,main,aside')?.tagName,text:el.innerText.trim().slice(0,240)}))
      const read=()=>{
        for(const el of document.querySelectorAll(selector)){
          if(seen.has(el)||!/\p{Script=Han}/u.test(el.textContent))continue
          seen.add(el)
          const r=el.getBoundingClientRect()
          const context=el.parentElement?.parentElement?.innerText||''
          const normalized=context.trim().replace(/\s+/gu,' ')
          trace.push({at:Date.now(),y:Math.round(r.top),landmark:el.closest('header,nav,main,article,aside')?.tagName,
            i:anchors.findIndex(a=>a.contains(el)||el.parentElement===a||el.parentElement?.previousElementSibling===a),
            title:original.findIndex(t=>t&&normalized.startsWith(t+' '+el.innerText.trim().replace(/\s+/gu,' '))),
            text:el.innerText.slice(0,95),length:el.innerText.length,context:context.slice(0,135)})
        }
        requestAnimationFrame(read)
      }
      requestAnimationFrame(read)
      return meta
    },site)
    zero=Date.now()
    await control.evaluate(id=>chrome.tabs.sendMessage(id,{type:'contextMenuTranslate',action:'fullPage'},{frameId:0}),id)
    const prefix=`${label}-${site}`
    let scroll,interaction
    if(process.env.SCROLL){
      await page.waitForTimeout(Math.max(0,zero+Number(process.env.SCROLL)-Date.now()))
      const at=Date.now()-zero
      await page.mouse.wheel(0,1800)
      await page.waitForTimeout(90)
      scroll={at,view:await page.evaluate(()=>window.titleView())}
    }
    if(hover){
      await page.waitForTimeout(Math.max(0,zero+Number(process.env.HOVER)-Date.now()))
      await hover.bringToFront()
      await hover.locator('main #syntax').hover()
      const at=Date.now()-zero
      await hover.keyboard.press('Control')
      const rendered=hover.locator('.fluent-read-bilingual-content,.fluent-read-single-content').first()
      await rendered.waitFor({state:'visible',timeout:6500})
      interaction={at,ms:Date.now()-zero,text:await rendered.innerText()}
      await page.bringToFront()
    }
    await page.waitForTimeout(Math.max(1,zero+duration-Date.now()))
    const {trace,view}=await page.evaluate(()=>({trace:window.newsTrace,view:window.initialView}))
    for(const row of trace)row.at-=zero
    const done=rows.filter(r=>r.end<=duration)
    console.log(label,site,'peak',peak,'complete',done.length,'renders',trace.length,'in',duration,'ms',
      rows.slice(0,9).map(r=>[r.at,r.end,r.input.split('\n').at(-1).slice(0,56)]),
      trace.filter(x=>x.text.length>=9).slice(0,4).map(x=>[x.at,x.i,x.text.slice(0,32)]))
    fs.writeFileSync(`${prefix}.json`,JSON.stringify({url,replay,version:ctx.browser().version(),duration,concurrent,batch,fixed:!!process.env.FIXED,peak,targets,view,scroll,interaction,trace,rows},null,2))
    await page.screenshot({path:`${prefix}.png`,timeout:5000})
  }finally{
    await ctx.close()
    proxy.closeAllConnections()
    proxy.close()
  }
}
;(async()=>{for(const site of sites)await run(site)})().catch(e=>{console.error(e);process.exitCode=1})
