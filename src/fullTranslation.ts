import {call} from './api'
import {publicData} from './CatalogCache'
import {detect,type TextLanguage} from './lexicon'

type Options={sourceLanguage:string;targetLanguage:string}
type Session={translate:(text:string)=>Promise<string>;destroy:()=>void}
type Models={availability:(opts:Options)=>Promise<string>;create:(opts:Options & {signal:AbortSignal})=>Promise<Session>}
export type Engine='memory'|'microsoft'
const codes={'zh-CN':'zh-Hans','zh-TW':'zh-Hant',en:'en',ru:'ru'}
export function engineName():Engine{return localStorage.translationEngine==='microsoft'?'microsoft':'memory'}

// 仅在一次全文翻译中复用设备会话，停止或离开页面时释放模型。
export function deviceTranslator(target:TextLanguage) {
  const controller=new AbortController()
  const models=(window as unknown as {Translator?:Models}).Translator
  const sessions=new Map<TextLanguage,Promise<Session|undefined>>()
  let closed=false
  function close(){
    if(closed)return
    closed=true
    controller.abort()
    for(const session of sessions.values())void session.then(s=>s?.destroy()).catch(()=>{})
    sessions.clear()
  }
  async function open(source:TextLanguage){
    if(!models)return
    const options={sourceLanguage:codes[source],targetLanguage:codes[target]}
    try{
      const status=await models.availability(options)
      if(closed||!['available','downloadable','downloading'].includes(status))return
      return await models.create({...options,signal:controller.signal})
    }catch{return}
  }
  async function translate(value:string){
    if(closed)throw Error('已取消')
    const source=detect(value)
    if(source===target)return value
    if(!sessions.has(source))sessions.set(source,open(source))
    const local=await sessions.get(source)
    if(!local||closed)return
    try{return await local.translate(value)}catch{return}
  }
  return {translate,close}
}

// 限制全局并发，避免滚动列表时每一行都单独发起一组请求。
const queue:Array<()=>void>=[]
let running=0
async function schedule<T>(run:()=>Promise<T>):Promise<T>{
  if(running>=2)await new Promise<void>(resume=>queue.push(resume))
  else running++
  try{return await run()}finally{
    const next=queue.shift()
    if(next)next()
    else running--
  }
}
export async function translationKey(value:string,engine:Engine,target:TextLanguage){
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return ['translation',engine,detect(value),target,Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('')].join(':')
}
const paused=new Map<Engine,{until:number;reason:string}>()
const cancelled=new Error('已取消')
// 只接受模组中心公开文本。配置文件使用独立的设备翻译入口，不缓存或联网。
export function translationJob(engine:Engine,target:TextLanguage,automatic:boolean) {
  const device=deviceTranslator(target)
  let closed=false
  function close(){closed=true;device.close()}
  async function request(value:string){
    if(closed)throw cancelled
    const pause=paused.get(engine)
    if(automatic&&pause&&pause.until>Date.now())throw pause.reason
    try{
      let output:string
      if(engine==='memory'){
        output=await call<string>('translate_public',{text:value,source:detect(value),target})
      }else{
        const local=await device.translate(value)
        if(closed)throw cancelled
        output=local?.trim()?local:await call<string>('microsoft_translate',{text:value,target})
      }
      if(typeof output!=='string'||!output.trim())throw Error('未返回有效译文。')
      paused.delete(engine)
      return output
    }catch(e){
      const reason=String(e)
      if(e!==cancelled&&/额度|切换到 MyMemory|无法连接|暂时不可用/.test(reason)){
        paused.set(engine,{until:Date.now()+(reason.includes('额度')?600000:45000),reason})
      }
      throw e
    }
  }
  async function translate(value:string,key:string):Promise<string>{
    // 同一段在列表和详情中共享请求。前一个页面在排队期间离开时，由仍可见的页面接手。
    const load=()=>publicData(key,()=>schedule(()=>request(value)),Infinity)
    try{return await load()}catch(e){
      if(e===cancelled&&!closed)return load()
      throw e
    }
  }
  return {translate,close}
}
