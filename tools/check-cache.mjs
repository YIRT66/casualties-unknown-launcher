// Node 22.13+ 可直接执行。这里只模拟 WebView 的本地存储，不连接任何账号。
import assert from 'node:assert/strict'
const storage=new Map()
globalThis.localStorage={
  get length(){return storage.size},key:i=>[...storage.keys()][i]??null,
  getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)
}
const cache=await import('../src/CatalogCache.ts')
let calls=0
const load=async()=>{calls++;return {nodes:[{name:'test'}]}}
const key='nx:home'
await Promise.all([cache.publicData(key,load),cache.publicData(key,load)])
await cache.publicData(key,load)
assert.equal(calls,1)
assert.equal(cache.cached(key).value.nodes[0].name,'test')
const cold=await import('../src/CatalogCache.ts?fresh')
await cold.publicData(key,load)
assert.equal(calls,1)
await cold.publicData(key,load,10000,true)
assert.equal(calls,2)
await assert.rejects(cold.publicData(key,async()=>{throw Error('offline')},0,true))
assert.ok(cold.cached(key))
await cold.publicData('session:feed',async()=>({assets:[]}))
assert.ok(![...storage.keys()].some(k=>k.includes('session:')))
const running=cold.publicData('nx:pending',load)
localStorage.setItem('savedNexus','fixture')
cold.clearCatalog()
await running
assert.equal(cold.cached('nx:pending'),undefined)
assert.equal(cold.cacheSize(),0)
assert.equal(localStorage.getItem('savedNexus'),'fixture')
console.log('缓存去重、跨会话读取、手动刷新、离线回退与清理测试通过')

// 译文按原文摘要区分，保留旧版缓存，避免与高频目录刷新互相淘汰。
const translationKey='translation:memory:en:zh-CN:fixture'
const old=Date.now()-30*86400000
localStorage.setItem('cu-public-v2:'+translationKey,JSON.stringify({at:old,value:'模组简介'}))
localStorage.setItem('cu-public-v2:nx:stale',JSON.stringify({at:old,value:'过期目录'}))
const reopened=await import('../src/CatalogCache.ts?translation')
assert.equal(reopened.cached('nx:stale'),undefined)
assert.equal(await reopened.publicData(translationKey,async()=>{throw Error('不应重复翻译')},Infinity),'模组简介')
for(let i=0;i<6;i++)await reopened.publicData('nx:large'+i,async()=>'a'.repeat(200000))
assert.ok(storage.has('cu-public-v2:'+translationKey))
assert.ok(!storage.has('cu-public-v2:nx:large0'))
assert.ok(storage.has('cu-public-v2:nx:large5'))
for(let i=0;i<7;i++)await reopened.publicData('translation:large'+i,async()=>'译'.repeat(200000))
assert.ok(storage.has('cu-public-v2:nx:large5'))
assert.ok(!storage.has('cu-public-v2:'+translationKey))
assert.ok(storage.has('cu-public-v2:translation:large6'))
reopened.clearCatalog()
assert.equal(reopened.cacheSize(),0)
assert.equal(localStorage.getItem('savedNexus'),'fixture')
console.log('旧译文跨月复用、目录与译文独立淘汰、统一清理通过')
