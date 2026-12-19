import {useEffect,useState} from 'react'
import {call,desktop} from './api'
import {repo} from './Server'
import {publicData} from './CatalogCache'
import {ArrowsClockwise} from './icons'

type Info={status:string;sha:string}
const original='YIRT66/casualties-unknown-launcher'
const labels:Record<string,string>={
  verified:'与原作者 GitHub 发布的程序一致',
  modified:'程序与原版不同，可能是改版或本地构建',
  fork:'衍生版本 · 更新源已更改',
  unpublished:'本地构建 · 原作者尚未发布此版本',
  dev:'开发版本 · 尚未进行发行校验',
  limited:'GitHub 暂时限制匿名请求，请稍后重试。',
  offline:'暂时无法连接 GitHub，未确认版本来源'
}
export function Origin(){
  const [result,set]=useState<Info>(),[busy,check]=useState(false)
  async function verify(force=false){
    if(!desktop||busy)return
    check(true)
    try{set(await publicData<Info>('session:origin',()=>call<Info>('github_release',{op:'origin'}),300000,force))}
    catch{set({status:'offline',sha:''})}
    finally{check(false)}
  }
  useEffect(()=>{if(desktop&&localStorage.autoUpdate!=='false')void verify()},[])
  return <div className="verify-state"><div className="bar"><h3>发行校验</h3>
    <button className="outline" disabled={busy||!desktop} onClick={()=>void verify(true)}><ArrowsClockwise className={busy?'spin':''}/>{busy?'正在校验':'校验原版'}</button></div>
    <p>{repo!==original?labels.fork:result?labels[result.status]:desktop?'通过原作者 GitHub 发行记录核对当前 EXE。':'仅桌面客户端支持文件校验。'}</p>
    <p>原作 · 朱翎 / {original}</p>
    {result?.sha&&<p className="pack-fingerprint">SHA-256　{result.sha}</p>}
  </div>
}
