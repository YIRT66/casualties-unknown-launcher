import {translate} from './translator.mjs'
import { createServer } from 'node:http'
import { createReadStream, existsSync, mkdirSync, readFileSync, readdirSync, statSync, lstatSync, writeFileSync } from 'node:fs'
import { createHash, generateKeyPairSync, sign } from 'node:crypto'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { once } from 'node:events'

export const root=dirname(fileURLToPath(import.meta.url))
export const settings=JSON.parse(readFileSync(join(root,'config.json'),'utf8').replace(/^\uFEFF/,''))
const files=join(root,'files'),identity=join(root,'private')
mkdirSync(files,{recursive:true})
mkdirSync(identity,{recursive:true})
const read=name=>readFileSync(join(identity,name))
if(!existsSync(join(identity,'signing.pem'))){
  if(existsSync(join(identity,'public.txt')))throw Error('签名私钥缺失，请从原备份恢复 private 目录。')
  const {publicKey,privateKey}=generateKeyPairSync('ed25519')
  writeFileSync(join(identity,'signing.pem'),privateKey.export({format:'pem',type:'pkcs8'}),{flag:'wx',mode:0o600})
  writeFileSync(join(identity,'public.txt'),publicKey.export({format:'der',type:'spki'}).subarray(-32).toString('hex'),{flag:'wx'})
}
const key=read('signing.pem')
export const publicKey=read('public.txt').toString().trim()
const hashCache=new Map()
async function checksum(path,stat){
  const cache=hashCache.get(path)
  if(cache && cache.time===stat.mtimeMs && cache.size===stat.size)return cache.hash
  const h=createHash('sha256')
  for await(const chunk of createReadStream(path))h.update(chunk)
  const hash=h.digest('hex')
  hashCache.set(path,{hash,time:stat.mtimeMs,size:stat.size})
  return hash
}
let index=new Map(),manifest,updating
export async function scan(){
  if(updating)return updating
  updating=(async()=>{
    const entries=new Map()
    for(const file of readdirSync(files)){
      const match=/^(client|cml|game|mod)-([a-z0-9_.-]{1,110})\.zip$/i.exec(file)
      if(!match)continue
      const [,kind,tag]=match
      const path=join(files,file),st=lstatSync(path)
      if(!st.isFile() || st.isSymbolicLink() || !st.size)continue
      const parts=tag.split('-'),extra={}
      if(kind==='mod'){
        if(!/^\d+-\d+-/.test(tag))continue
        extra.modId=Number(parts.shift());extra.fileId=Number(parts.shift())
      }
      if(kind==='client' && !/^\d+\.\d+\.\d+$/.test(tag))continue
      const id=file.slice(0,-4)
      let meta={}
      const sidecar=join(files,id+'.json')
      if(existsSync(sidecar)&&statSync(sidecar).size<32000)meta=JSON.parse(readFileSync(sidecar,'utf8').replace(/^\uFEFF/,''))
      const version=parts.join('-')
      const name=String(meta.name||({game:'未知伤亡 '+version,cml:'Casualties Mod Loader',client:'未知伤亡启动器',mod:'Nexus #'+extra.modId})[kind]).slice(0,100)
      entries.set(id,{kind,id,version,name,...extra,notes:String(meta.notes||'').slice(0,2000),size:st.size,sha256:await checksum(path,st)})
    }
    const assets=[...entries.values()].sort((a,b)=>b.version.localeCompare(a.version,'en',{numeric:true}))
    const payload=JSON.stringify({schema:1,assets})
    manifest=JSON.stringify({payload,signature:sign(null,Buffer.from(payload),key).toString('hex')})
    index=entries
  })()
  try{await updating}finally{updating=null}
}
function json(res,code,data){res.writeHead(code,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-cache'});res.end(data)}
export function create(){
  return createServer(async(req,res)=>{
    try{
      res.setHeader('X-Content-Type-Options','nosniff')
      if(req.method==='POST'&&req.url==='/v1/translate')return await translate(req,res,json)
      if(!['GET','HEAD'].includes(req.method))return json(res,405,'{}')
      const path=new URL(req.url,'http://localhost').pathname
      if(path==='/health')return json(res,200,JSON.stringify({ok:true,files:index.size}))
      if(path==='/v1/manifest')return json(res,200,manifest)
      const id=path.match(/^\/v1\/files\/([a-zA-Z0-9_.-]{1,124})$/)?.[1]
      const entry=index.get(id)
      if(!entry)return json(res,404,'{}')
      const file=join(files,id+'.zip'),st=lstatSync(file)
      if(!st.isFile()||st.isSymbolicLink()||st.size!==entry.size||st.mtimeMs!==hashCache.get(file)?.time)return json(res,409,'{}')
      const headers={'Content-Type':'application/zip','Accept-Ranges':'bytes','Content-Disposition':'attachment; filename="'+id+'.zip"','ETag':'"'+entry.sha256+'"'}
      let start=0,end=st.size-1
      if(req.headers.range){
        const r=/^bytes=(\d+)-(\d*)$/.exec(req.headers.range)
        start=Number(r?.[1]);end=r?.[2]?Math.min(Number(r[2]),end):end
        if(!r||!Number.isSafeInteger(start)||start>end){res.writeHead(416,{'Content-Range':'bytes */'+st.size});return res.end()}
        headers['Content-Range']='bytes '+start+'-'+end+'/'+st.size
      }
      res.writeHead(req.headers.range?206:200,{...headers,'Content-Length':end-start+1})
      if(req.method==='HEAD')return res.end()
      await pipeline(createReadStream(file,{start,end}),res)
    }catch{if(!res.headersSent)json(res,500,'{}');else res.destroy()}
  })
}
export function writeSettings(){
  writeFileSync(join(root,'server.txt'),(settings.publicUrl||'').trim().replace(/\/+$/,'')+'\r\n'+publicKey+'\r\n')
}
if(process.argv[1]===fileURLToPath(import.meta.url)){
  await scan()
  writeSettings()
  const server=create()
  server.listen(settings.port,settings.host)
  await once(server,'listening')
  console.log('未知伤亡分发服务已启动　'+settings.host+':'+settings.port+'　文件数 '+index.size)
  console.log('将 server.txt 放在客户端 EXE 旁。请备份 private 目录，切勿分发私钥。')
  setInterval(()=>void scan().catch(e=>console.error('清单刷新失败',e.message)),15000).unref()
}
