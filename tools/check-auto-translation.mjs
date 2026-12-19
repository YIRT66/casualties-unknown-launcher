// 模拟系统翻译模型和桌面 IPC，不访问网络或玩家数据。
import assert from 'node:assert/strict'
import {createServer} from 'vite'
const storage=new Map(),calls=[]
let active=0,peak=0,limited=false,models=0
globalThis.localStorage={
  get length(){return storage.size},key:i=>[...storage.keys()][i]??null,
  getItem:key=>storage.get(key)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
}
globalThis.isTauri=true
globalThis.window={
  __TAURI_INTERNALS__:{
    metadata:{currentWindow:{label:'main'}},
    invoke:async(cmd,args)=>{
      calls.push([cmd,args.text])
      if(limited)throw Error('今日在线翻译额度已用完。')
      active++;peak=Math.max(peak,active)
      await new Promise(resolve=>setTimeout(resolve,12))
      active--
      return args.target+' '+args.text
    }
  },
  Translator:{
    availability:async()=>'available',
    create:async()=>({destroy(){},async translate(text){models++;return '本机 '+text}})
  }
}
const vite=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
try{
  const {translationJob,translationKey}=await vite.ssrLoadModule('/src/fullTranslation.ts')
  const {clearCatalog,cached}=await vite.ssrLoadModule('/src/CatalogCache.ts')
  const run=async(text,engine='memory',lang='zh-CN',auto=true)=>{
    const job=translationJob(engine,lang,auto)
    try{return await job.translate(text,await translationKey(text,engine,lang))}finally{job.close()}
  }
  const page=['A new mod','Long description','A new mod','Dependencies','User reviews']
  await Promise.all(page.map(s=>run(s)))
  assert.equal(calls.length,4)
  assert.equal(peak,2)
  await Promise.all(page.map(s=>run(s)))
  assert.equal(calls.length,4)
  await Promise.all([...page,'Only this part changed'].map(s=>run(s)))
  assert.equal(calls.length,5)
  assert.equal(await run(page[0],'memory','ru'),'ru A new mod')
  assert.equal(calls.length,6)
  assert.equal(await run(page[0],'microsoft'),'本机 A new mod')
  await run(page[0],'microsoft')
  assert.equal(models,1)
  assert.equal(calls.length,6)
  limited=true
  await assert.rejects(run('Missing text'),/额度/)
  await assert.rejects(run('Another page'),/额度/)
  assert.equal(calls.length,7)
  assert.equal(await run(page[0]),'zh-CN A new mod')
  assert.equal(cached(await translationKey('Missing text','memory','zh-CN')),undefined)
  limited=false
  await run('Missing text','memory','zh-CN',false)
  assert.equal(calls.length,8)
  clearCatalog()
  await run(page[0])
  assert.equal(calls.length,9)
  console.log('自动翻译的全局并发、重复请求合并、增量更新、引擎和语言隔离、额度保护、手动重试及清理检查通过')
}finally{await vite.close()}
