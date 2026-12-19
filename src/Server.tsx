import { publicData } from './CatalogCache'
import repository from '../github.txt?raw'
import { Toggle } from './Controls'
import { GithubLogoIcon } from '@phosphor-icons/react/GithubLogo'
import { useEffect, useState } from 'react'
import { call, desktop, message, bytes } from './api'
import type { Task } from './main'
export type Asset={kind:'mod'|'game'|'client'|'cml';id:string;name:string;version:string;sha256:string;size:number;modId?:number;fileId?:number;notes?:string}
type Feed={assets:Asset[];url:string}
export const current='0.1.1'
export const getFeed=(force=false)=>{
  const server=localStorage.server||''
  return publicData('session:feed:'+server,()=>call<Feed>('server_feed',{server}),30000,force)
}
type Release={tag:string;version:string;newer:boolean;notes:string;size:number}
export const repo=repository.trim().replace(/^https:\/\/github\.com\//,'').replace(/\/$/,'')
export const updates=()=>call<Release|null>('github_release',{op:'check'})
export function GitHubLink({author=false,task}:{author?:boolean;task:Task}){
  const target=author?'YIRT66':repo+'/releases'
  const label=author?'GitHub 主页':'GitHub 发布页'
  return <button className="outline" disabled={!author&&!repo} title={author||repo?'https://github.com/'+target:'等待首次发布时关联 GitHub'} onClick={()=>{
    if(!desktop){window.open('https://github.com/'+target,'_blank','noopener');return}
    void task('打开 GitHub',async()=>{await call('github_release',{op:author?'author':'releases'})})
  }}><GithubLogoIcon size={17} weight="fill"/>{label}</button>
}
export function ServerSettings({task}:{task:Task}){
  const [url,setUrl]=useState(localStorage.server||'')
  const [status,setStatus]=useState('')
  const [info,show]=useState('')
  const [release,setRelease]=useState<Release>()
  const [auto,setAuto]=useState(localStorage.autoUpdate!=='false')
  const [checking,check]=useState(false)
  function checkUpdates(){
    if(checking)return
    check(true);show('正在检查 GitHub Releases…');setRelease(undefined)
    void updates().then(r=>{
      if(r?.newer)setRelease(r)
      show(!r?'仓库还没有公开发行版。':r.newer?'可更新至 '+r.tag:'当前已是最新版本。')
    }).catch(e=>show(message(e))).finally(()=>check(false))
  }
  function checkResources(){
    setStatus('正在连接资源服务器…')
    void getFeed(true).then(f=>setStatus(f.url+' · '+f.assets.filter(a=>a.kind==='mod').length+' 个模组文件')).catch(e=>setStatus(message(e)))
  }
  useEffect(()=>{if(desktop && auto && repo)checkUpdates()},[])
  return <>
    <div className="setting"><div><h3>启动时自动检查更新</h3><p>当前版本 {current} 正式版 · GitHub Releases{repo?' · '+repo:''}</p></div>
      <Toggle label="自动检查更新" on={auto} change={()=>{localStorage.autoUpdate=String(!auto);setAuto(!auto)}}/></div>
    <div className="tools wrap"><button className="primary" disabled={checking||!repo} onClick={checkUpdates}>{checking?'正在检查…':'检查更新'}</button><GitHubLink task={task}/></div>
    <p>{info||(!repo?'更新仓库将在首次发布时启用。':'')}</p>
    {release && <div className="setting"><div><h3>未知伤亡启动器 {release.tag}</h3><p>{release.notes}</p>{!release.size && <p>此版本暂无带校验值的 Windows 包，请查看发布页。</p>}</div>
      {!!release.size && <button className="primary" onClick={()=>void task('正在从 GitHub 下载更新',async()=>{
        if(await call<string|null>('github_release',{op:'download',tag:release.tag}))return '已校验并保存新版，请解压到新目录后启动。'
      })}>下载新版 · {bytes(release.size)}</button>}</div>}
    <label className="field">分发服务器<input value={url} onChange={e=>setUrl(e.target.value)} placeholder="留空使用随客户端提供的 server.txt"/></label>
    <p>此地址用于游戏版本、模组和加载器。启动器的版本检查单独连接 GitHub。</p>
    <div className="tools wrap resource-tools"><button className="outline" onClick={()=>{localStorage.server=url.trim();checkResources()}}>保存并检查</button><button className="outline" onClick={()=>{delete localStorage.server;setUrl('');checkResources()}}>恢复随包地址</button></div>
    <p>{status}</p>
  </>
}
