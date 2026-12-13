// A dedicated browser process tree per run. CPU times include DOM, rendering,
// browser and extension; GPU engine runtimes overlap, so keep them separate.
const {spawn}=require('node:child_process')
const {createInterface}=require('node:readline')
const {join}=require('node:path')
const assert=require('node:assert/strict')
module.exports=async ctx=>{
  const debug=await ctx.browser().newBrowserCDPSession()
  const gpu=process.platform==='win32'?spawn('python',[join(__dirname,'gpu-time.py')],{stdio:['pipe','pipe','inherit']}):null
  ctx.once('close',()=>gpu?.stdin.end())
  const reader=gpu&&createInterface({input:gpu.stdout})[Symbol.asyncIterator]()
  const samples=[]
  let pid
  async function mark(phase){
    const {processInfo}=await debug.send('SystemInfo.getProcessInfo')
    const owner=processInfo.find(p=>p.type==='GPU')
    let engines={}
    if(gpu){
      pid??=owner.id
      assert.equal(owner.id,pid,'GPU process changed')
      gpu.stdin.write(pid+'\n')
      engines=JSON.parse((await reader.next()).value)
      assert(Object.keys(engines).length,'missing GPU counters')
    }
    samples.push({phase,at:Date.now(),engines,cpu:new Map(processInfo.map(p=>[p.id,p.cpuTime]))})
  }
  return {mark,close(){
    gpu?.stdin.end()
    return samples.slice(1).map(({phase,at,engines,cpu},i)=>{
      const prev=samples[i]
      const cpuMs=Math.round([...cpu].reduce((s,[k,v])=>s+v-(prev.cpu.get(k)||0),0)*1000)
      const gpuMs=Object.fromEntries(Object.entries(engines).map(([k,v])=>[k,Math.round(v-(prev.engines[k]||0))]).filter(([,v])=>v))
      return {phase,ms:at-prev.at,cpuMs,gpuMs}
    })
  }}
}
