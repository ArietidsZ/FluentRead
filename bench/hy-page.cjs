// A real extension, fresh profile, no companion. Only use public pages: local
// JSON includes the source, the actual offscreen requests and their DOM results.
const {withExtension}=require('./mt-browser.cjs')
const {download}=require('./hy-worker.cjs')
const {hy}=require('./mt.json')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const python='https://docs.python.org/3/tutorial/introduction.html'
const mdn='https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Array/map'
const news='https://news.ycombinator.com/'
const target='.fluent-read-bilingual-content,.fluent-read-single-content'
async function record(control,ctx,label,mode='read'){
  const id=new URL(control.url()).host
  const prefix=`hy-${label}-${mode}`
  ctx.on('console',m=>{
    if(['warning','error'].includes(m.type())&&m.location().url.includes(id))console.error(m.text().slice(0,180))
  })
  const config={on:true,uiLanguageSetupCompleted:true,uiLanguage:'zh-CN',from:'auto',to:'zh-Hans',hotkey:'Control',
    service:'localTranslation',translationMaxRetries:0,model:{localTranslation:hy.model},enableAIContext:false,maxConcurrentTranslations:8}
  assert(await control.evaluate(async patch=>{
    const record=await chrome.runtime.sendMessage({type:'configStorageRead',key:'local:config'})
    const c=typeof record.value==='string'?JSON.parse(record.value):record.value||{}
    return (await chrome.runtime.sendMessage({type:'persistConfig',clientId:'browser-check',sequence:1,config:{...c,...patch},
      ...(Number.isSafeInteger(c.__fluentConfigRevision)?{baseRevision:c.__fluentConfigRevision}:{})})).success
  },config))
  await control.goto(`chrome-extension://${id}/options.html?service=localTranslation#settings-services`)
  const info=await control.evaluate(async()=>{
    window.localInputs=[]
    chrome.runtime.onMessage.addListener(m=>{
      if(m.type==='LOCAL_TRANSLATION_TRANSLATE')window.localInputs.push({at:Date.now(),text:m.text,priority:m.priority})
    })
    return {webnn:!!navigator.ml,webgpu:(await navigator.gpu?.requestAdapter())?.info?.vendor,jspi:'Suspending' in WebAssembly}
  })
  const open=async url=>{
    const p=await ctx.newPage()
    if(url===news&&process.env.HN_SOURCE){
      const base=process.env.HN_SOURCE
      await p.route('**/*',r=>{
        const u=r.request().url()
        if(u.startsWith('chrome-extension:'))return r.continue()
        if(u===news)return r.fulfill({path:base+'.html',contentType:'text/html; charset=utf-8'})
        if(u.startsWith(news+'news.css'))return r.fulfill({path:base+'.css',contentType:'text/css'})
        return r.abort()
      })
    }
    await p.setViewportSize({width:1440,height:900})
    const r=await p.goto(url,{waitUntil:'domcontentloaded'})
    assert(r.ok(),`${url}: ${r.status()}`)
    await p.locator('#fluent-read-page-styles').waitFor({state:'attached',timeout:8000})
    return p
  }
  const trial=async text=>{
    const start=Date.now()
    const r=await control.evaluate(({model,text})=>chrome.runtime.sendMessage({
      type:'fluentReadTryLocalTranslation',requestId:crypto.randomUUID(),model,text,targetLanguage:'zh'
    }),{model:hy.model,text})
    return {ms:Date.now()-start,...r}
  }
  const input=control.locator('.local-model-trial textarea')
  const output=control.locator('.local-model-trial-result')
  if(mode==='settings'){
    await input.fill('The map() method of Array instances creates a new array.')
    await input.press('Control+Enter')
    await output.waitFor({timeout:15000})
    console.log('cold',await output.innerText())
    assert.match(await output.innerText(), /其中模型加载|to load the model/u)
    await control.locator('.local-model-trial').screenshot({path:`${prefix}-cold.png`})
    await input.fill('The current element being processed in the array.')
    assert.equal(await output.count(),0)
    await input.press('Control+Enter')
    await output.waitFor({timeout:8000})
    console.log('warm',await output.innerText())
    assert.match(await output.innerText(), /已复用模型|Model reused/u)
    await control.locator('.local-model-trial').screenshot({path:`${prefix}.png`})
    await input.fill('The map() method of Array instances creates a new array populated with the results of calling a provided function on every element in the calling array.'.repeat(4))
    await input.press('Control+Enter')
    await control.locator('.local-model-trial-actions [role=status]').waitFor({timeout:5000})
    await input.fill('Syntax')
    await input.press('Control+Enter')
    await output.waitFor({timeout:15000})
    assert.match(await output.innerText(), /语法|句法/u)
    console.log('cancel/edit',await output.innerText())
    return
  }
  const cold=await trial('Let’s try some simple Python commands.')
  console.log(prefix,info,cold)
  const rows=[]
  if(mode==='mdn'){
    const pages=process.env.MDN_PAGES?.split(',') || ['Array/map','Array/filter','Array/push','String/slice','Map/get','Set/size','Promise/then','Object/keys']
    for(const name of pages){
      const p=await open(mdn.replace('Array/map',name))
      const el=p.locator('main section.content-section > p:first-of-type').first()
      await el.waitFor()
      await el.evaluate(e=>e.scrollIntoView({block:'center'}))
      const snapshot=()=>el.evaluate((el,t)=>{
         const shape=root=>[...root.querySelectorAll('code')].filter(code=>root!==el||!code.closest(t))
           .map(code=>[code.textContent,code.closest('a')?.href])
         const links=root=>[...root.querySelectorAll('a[href]')].filter(a=>root!==el||!a.closest(t))
           .map(a=>[a.textContent.trim(),a.href])
         const translated=el.querySelector(t)
         return {code:shape(el),translated:translated&&shape(translated),links:links(el),
           translatedLinks:translated&&links(translated),text:translated?.innerText}
      },target)
      const before=await snapshot()
      const first=await control.evaluate(()=>localInputs.length)
      await el.hover({position:{x:8,y:9}})
      const start=Date.now()
      await p.keyboard.press('Control')
      await el.locator(target).first().waitFor({timeout:14000})
      const ms=Date.now()-start,after=await snapshot()
      const inputs=await control.evaluate(n=>localInputs.slice(n),first)
       assert.deepEqual(after.code,before.code)
       assert.deepEqual(after.translated,before.code)
       assert.deepEqual(after.links,before.links)
       assert.deepEqual(after.translatedLinks.map(a=>a[1]),before.links.map(a=>a[1]))
       assert(after.translatedLinks.every(a=>a[0]))
      assert.match(after.text,/\p{Script=Han}/u)
      assert(!/§|__FR/.test(after.text))
      console.log(name,ms,inputs.length,after.text.slice(0,100))
      rows.push({name,ms,inputs,...after})
       if(name==='Array/map'||name==='Promise/then')await el.screenshot({path:`${prefix}-${name.split('/')[1]}.png`})
      await p.close()
    }
  }else if(mode==='read'){
    for(const [url,selectors] of [[python,['#using-python-as-a-calculator > p:first-of-type','#numbers > p:nth-of-type(3)','#numbers > p:nth-of-type(4)','#numbers > p:nth-of-type(5)']],
      [mdn,['main section.content-section > p:first-of-type','main dd p:first-of-type','main #syntax']]]){
      const p=await open(url)
      for(const selector of selectors){
        const el=p.locator(selector).first()
        if(!await el.count())continue
        const source=await el.innerText()
        await el.evaluate(e=>e.scrollIntoView({block:'center'}))
        if(selector.includes('#syntax'))await el.hover()
        else await el.hover({position:{x:8,y:9}})
        const before=await control.evaluate(()=>window.localInputs.length)
        const count=await p.locator(target).count()
        const start=Date.now()
        await p.keyboard.press('Control')
        const success=await p.waitForFunction(({target,count})=>document.querySelectorAll(target).length>count,{target,count},{timeout:9500}).then(()=>true,()=>false)
        const ms=Date.now()-start
        const text=success?await el.evaluate((el,s)=>el.querySelector(s)?.innerText||el.nextElementSibling?.querySelector(s)?.innerText||el.parentElement.innerText.slice(0,220),target):''
        const inputs=await control.evaluate(n=>window.localInputs.slice(n),before)
        rows.push({url,selector,source,ms,text,inputs})
        console.log(selector,ms,inputs.length,text.slice(0,110))
        if(selector.includes('nth-of-type(3)'))await p.screenshot({path:`${prefix}.png`})
      }
      await p.close()
    }
  }else{
    const hover=mode==='action'||mode==='docs'?await open(mdn+'#syntax'):null
    const p=await open(mode==='docs'?python+'#numbers':news)
    await p.waitForTimeout(850)
    if(mode==='hide'){
      await p.bringToFront()
      assert.equal(await p.evaluate(()=>document.visibilityState),'visible')
    }
    const tab=await control.evaluate(async url=>(await chrome.tabs.query({url}))[0].id,p.url().split('#')[0])
    await p.evaluate(target=>{
      const seen=new Set()
      window.trace=[]
      const read=()=>{
        for(const el of document.querySelectorAll(target)){
          if(seen.has(el)||!/\p{Script=Han}/u.test(el.innerText))continue
          seen.add(el)
          window.trace.push({at:Date.now(),text:el.innerText,y:Math.round(el.getBoundingClientRect().top)})
        }
      }
      new MutationObserver(read).observe(document.body,{subtree:true,childList:true,characterData:true})
    },target)
    const meter=['screen','skim','hide'].includes(mode)?await require('./browser-work.cjs')(ctx):null
    if(meter){
      await meter.mark('start')
      await p.waitForTimeout(1800)
      await meter.mark('idle')
    }
    const start=Date.now()
    await control.evaluate(id=>chrome.tabs.sendMessage(id,{type:'contextMenuTranslate',action:'fullPage'},{frameId:0}),tab)
    let action
    if(mode==='hide'){
      await p.waitForTimeout(830)
      await control.bringToFront()
      await p.waitForFunction(()=>document.visibilityState==='hidden',null,{polling:100,timeout:3000})
      const requests=()=>control.evaluate(()=>window.localInputs.length)
      action={at:Date.now()-start,atHide:await requests()}
      await control.waitForTimeout(2400)
      await meter.mark('settling')
      action.settled=await requests()
      await control.waitForTimeout(3200)
      await meter.mark('hidden')
      action.hidden=await requests()
      action.backAt=Date.now()-start
      await p.bringToFront()
      assert.equal(await p.evaluate(()=>document.visibilityState),'visible')
    }
    if(mode==='action'||mode==='docs'){
      await p.waitForTimeout(480)
      await hover.bringToFront()
      await hover.locator('main #syntax').hover()
      const press=Date.now()
      await hover.keyboard.press('Control')
      const text=await hover.locator(target).first().innerText({timeout:9000}).catch(()=>null)
      action={at:press-start,ms:Date.now()-press,text}
      await p.bringToFront()
    }
    if(mode==='scroll'){
      await p.waitForTimeout(1300)
      action={at:Date.now()-start}
      await p.mouse.wheel(0,1650)
    }
    if(mode==='skim'){
      await p.waitForTimeout(950)
      for(let i=0;i<7;i++){
        await p.mouse.wheel(0,180)
        await p.waitForTimeout(85)
      }
      action={at:Date.now()-start}
    }
    await p.waitForTimeout(Math.max(1,start+(meter?16000:8500)-Date.now()))
    if(meter){
      await meter.mark('reading')
      await p.waitForTimeout(3000)
      await meter.mark('tail')
    }
    const work=meter?.close()
    const trace=await p.evaluate(()=>window.trace)
    const visible=await p.evaluate(target=>Array.from(document.querySelectorAll('.titleline')).flatMap((el,i)=>{
      const b=el.getBoundingClientRect()
      return b.bottom>0&&b.top<innerHeight?[{i,translated:/\p{Script=Han}/u.test(el.querySelector(target)?.innerText||'')}]:[]
    }),target)
    const inputs=await control.evaluate(()=>window.localInputs)
    for(const r of [...trace,...inputs])r.at-=start
    rows.push({action,trace,inputs,work,visible})
    console.log(prefix,action,trace.length,work||trace.slice(0,2),inputs.slice(1,3))
    await p.screenshot({path:`${prefix}.png`})
  }
  fs.writeFileSync(`${prefix}.json`,JSON.stringify({info,cold,rows},null,2))
}
module.exports={record}
if(require.main===module){
  const [folder,label,mode]=process.argv.slice(2)
  withExtension(path.resolve(folder),[],async(page,ctx)=>{
    await download(page,process.env.MT_MIRROR)
    await record(page,ctx,label,mode)
  }).catch(e=>{console.error(e);process.exitCode=1})
}
