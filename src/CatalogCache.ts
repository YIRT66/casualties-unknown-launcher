// 只存公开目录、详情和译文。账号、临时下载地址和签名清单不写入持久缓存。
type Entry<T>={at:number;value:T}
const memory=new Map<string,Entry<unknown>>()
const requests=new Map<string,Promise<unknown>>()
const prefix='cu-public-v2:'
const isTranslation=(key:string)=>key.startsWith('translation:')
let epoch=0
function disk(){
  const keys:string[]=[]
  for(let i=0;i<localStorage.length;i++){
    const k=localStorage.key(i)
    if(k?.startsWith(prefix))keys.push(k)
  }
  return keys
}

// 两类内容独立淘汰。每次启动只需扫描一次，避免长文翻译时逐段遍历整个存储。
function bucket(max:number){return {max,used:0,entries:new Map<string,number>()}}
const catalog=bucket(920000),translations=bucket(1200000)
const bucketOf=(key:string)=>isTranslation(key)?translations:catalog
let indexed=false
function indexStorage(){
  if(indexed)return
  const entries=disk().map(k=>{
    const raw=localStorage.getItem(k)||''
    return {key:k.slice(prefix.length),len:k.length+raw.length,time:Number(raw.match(/"at":(\d+)/)?.[1]||0)}
  }).sort((a,b)=>a.time-b.time)
  for(const {key,len} of entries){
    const group=bucketOf(key)
    group.entries.set(key,len);group.used+=len
  }
  indexed=true
}
function forget(key:string){
  const group=bucketOf(key)
  group.used-=group.entries.get(key)??0
  group.entries.delete(key)
  localStorage.removeItem(prefix+key)
}
export function clearCatalog(){
  epoch++;requests.clear();memory.clear()
  for(const k of disk())localStorage.removeItem(k)
  for(const group of [catalog,translations]){group.entries.clear();group.used=0}
  indexed=false
}
function remember(key:string,entry:Entry<unknown>){
  memory.delete(key);memory.set(key,entry)
  if(memory.size>90)memory.delete(memory.keys().next().value!)
}
export function cached<T>(key:string):Entry<T>|undefined{
  const hit=memory.get(key)
  if(hit)return hit as Entry<T>
  try{
    const raw=localStorage.getItem(prefix+key)
    if(raw){
      const record=JSON.parse(raw) as Entry<T>
      // 译文以原文摘要、语言对和引擎定位。原文变化即产生新键，无需按日期重译。
      const valid=isTranslation(key)?typeof record.value==='string'&&record.value.trim():Date.now()-record.at<7*86400000
      if(record.at>0&&record.value!=null&&valid){
        remember(key,record);return record
      }
      forget(key)
    }
  }catch{}
}
function put(key:string,value:unknown){
  const entry={at:Date.now(),value}
  remember(key,entry)
  if(key.startsWith('session:'))return
  try{
    const data=JSON.stringify(entry)
    if(data.length>250000)return
    indexStorage()
    const group=bucketOf(key),len=prefix.length+key.length+data.length
    const old=group.entries.get(key)??0
    for(const first of group.entries.keys()){
      if(group.used-old+len<=group.max)break
      if(first!==key)forget(first)
    }
    localStorage.setItem(prefix+key,data)
    group.used+=len-old
    group.entries.delete(key);group.entries.set(key,len)
  }catch{ /* 存储已满仍可继续通过内存浏览。 */ }
}
export async function publicData<T>(key:string,loader:()=>Promise<T>,ttl=10*60_000,force=false):Promise<T>{
  const inflight=requests.get(key)
  if(inflight)return inflight as Promise<T>
  const hit=cached<T>(key)
  if(!force && hit && Date.now()-hit.at<ttl)return hit.value
  const generation=epoch
  const p=loader().then(v=>{if(generation===epoch)put(key,v);return v})
  requests.set(key,p)
  try{return await p}finally{if(requests.get(key)===p)requests.delete(key)}
}
export function cacheSize(){
  return disk().reduce((n,k)=>n+2*(localStorage.getItem(k)?.length||0),0)
}
