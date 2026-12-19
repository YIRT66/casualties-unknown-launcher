import { settings,root,scan } from './server.mjs'
import { createWriteStream,existsSync,renameSync,unlinkSync } from 'node:fs'
import { join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { Transform } from 'node:stream'
import { randomUUID } from 'node:crypto'
const [mod,file,version,consent]=process.argv.slice(2)
if(!/^\d+$/.test(mod)||!/^\d+$/.test(file)||!/^[a-zA-Z0-9_.-]{1,45}$/.test(version)||consent!=='--allowed'){
  console.error('仅用于已获再分发许可的 ZIP。用法：publish.cmd 模组ID 文件ID 版本 --allowed')
  process.exit(2)
}
const apiKey=process.env.NEXUS_API_KEY?.trim()
if(!apiKey)throw Error('请先在服务器当前会话配置 NEXUS_API_KEY，或将已授权 ZIP 直接放进 files。')
const base='https://api.nexusmods.com/v1/games/scavprototype/mods/'+mod+'/files/'+file
async function query(path){
  const r=await fetch(path,{headers:{apikey:apiKey,'application-name':'CU Launcher publisher','application-version':'0.1.0'},redirect:'error',signal:AbortSignal.timeout(30000)})
  if(!r.ok)throw Error('Nexus Mods 未授权本次请求或服务不可用，HTTP '+r.status)
  return r.json()
}
const target=join(root,'files','mod-'+mod+'-'+file+'-'+version+'.zip')
if(existsSync(target))throw Error('此版本已存在。')
const meta=await query(base+'.json')
if(!/\.zip$/i.test(meta.file_name)||meta.size_in_bytes>536870912)throw Error('仅支持小于 512 MB 的 ZIP。')
const link=(await query(base+'/download_link.json'))[0]?.URI
if(!link||new URL(link).protocol!=='https:')throw Error('未获得有效下载链接。')
const tmp=join(root,'files',randomUUID()+'.part')
try{
  const r=await fetch(link,{signal:AbortSignal.timeout(360000)})
  if(!r.ok||!r.body)throw Error('文件下载失败')
  let size=0,head=Buffer.alloc(0)
  await pipeline(r.body,new Transform({transform(chunk,_,cb){
    if(head.length<4)head=Buffer.concat([head,chunk]).subarray(0,4)
    size+=chunk.length
    if(size>536870912)cb(Error('文件过大'));else cb(null,chunk)
  }}),createWriteStream(tmp,{flags:'wx'}))
  if(head.toString('hex')!=='504b0304'||meta.size_in_bytes && Number(meta.size_in_bytes)!==size)throw Error('ZIP 格式或大小错误。')
  renameSync(tmp,target)
  await scan();console.log('已加入分发目录。')
}catch{console.error('下载未完成，请检查网络、文件及账号权限。');process.exitCode=1}
finally{if(existsSync(tmp))unlinkSync(tmp)}
