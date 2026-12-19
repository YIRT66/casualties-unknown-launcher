import { useState,useEffect } from 'react'
import { listen } from '@tauri-apps/api/event'
import { bytes, call, desktop, message, type Game } from './api'
import type { Task } from './main'
import { Toggle } from './Controls'
import { ArrowsClockwise, Archive, CheckCircle, WarningCircle, FolderOpen } from './icons'
import './diagnostics.css'

export type Run={id:string;run:number;time:number;state:'ok'|'unknown'|'failed'|'running'|'pending'|'abnormal';text:string;mode:string;seconds?:number}
type Report={runs:Run[];logs:{name:string;bytes:number;modified:number;count:number;errors:string[]}[];hints:string[]}
const date=(n:number)=>new Date(n*1000).toLocaleString('zh-CN',{hour12:false})
const runtime=(n:number)=>n>=60?Math.floor(n/60)+' 分 '+n%60+' 秒':n+' 秒'
export const fault=(r?:Run)=>r?.state==='abnormal'||r?.state==='failed'
export function Diagnostics({game,task,openLog,mods}:{game:Game;task:Task;openLog:()=>void;mods:()=>void}){
  const [data,set]=useState<Report>(),[error,fail]=useState(''),[revision,reload]=useState(0)
  const [withLogs,logs]=useState(true),[withMods,list]=useState(true)
  useEffect(()=>{
    if(!desktop){fail('请在桌面启动器中查看本机记录。');return}
    let active=true
    fail('')
    void call<Report>('game_diagnostics',{id:game.id}).then(d=>{if(active)set(d)}).catch(e=>{if(active)fail(message(e))})
    return ()=>{active=false}
  },[revision,game.id])
  useEffect(()=>{
    if(!desktop)return
    const events=listen<Run>('game-result',e=>{if(e.payload.id===game.id)reload(n=>n+1)})
    return ()=>{void events.then(f=>f())}
  },[game.id])
  const last=data?.runs[0]
  const count=data?.logs.reduce((s,l)=>s+l.count,0)??0
  function save(){
    void task('正在生成诊断报告',async()=>{
      const path=await call<string|null>('export_diagnostics',{id:game.id,logs:withLogs,mods:withMods})
      if(path)return '已导出报告至 '+path
    })
  }
  return <div className="diagnostics">
    <div className="diagnostic-summary">
      {fault(last)||count?<WarningCircle size={27}/>:<CheckCircle size={27}/>}
      <div><h3>{last?.text||(!data&&!error?'正在检查日志…':count?'发现 '+count+' 条错误线索':'暂无启动记录')}</h3>
        <p>{last?date(last.time)+' · '+last.mode+(last.seconds?' · 运行 '+runtime(last.seconds):''):error||'通过本启动器启动游戏后，可在这里查看运行结果。'}</p>
      </div>
      <button className="icon" title="重新检查" onClick={()=>reload(n=>n+1)}><ArrowsClockwise/></button>
    </div>
    <div className="bar"><h3>导出问题报告</h3><button className="primary" disabled={!data} onClick={save}><Archive/>导出 ZIP</button></div>
    <p>包含版本、加载器、最近启动结果和排查建议。仅保存到本地，不含存档、配置、启动参数或崩溃转储。</p>
    <div className="setting"><div><h3>附上日志片段</h3><p>每份仅读取末尾 256 KB，隐藏常见敏感信息。分享前请检查内容。</p></div>
      <Toggle label="附上日志片段" on={withLogs} change={()=>logs(!withLogs)}/></div>
    <div className="setting"><div><h3>附上模组清单</h3><p>{game.mods.length} 个本地条目，含启用状态。</p></div>
      <Toggle label="附上模组清单" on={withMods} change={()=>list(!withMods)}/></div>
    {!!data?.hints.length && <><h3>排查建议</h3>{data.hints.map(t=><p key={t}>{t}</p>)}</>}
    <div className="bar"><h3>日志线索{data?' · '+count:''}</h3><div className="tools"><button className="outline" onClick={mods}>管理模组</button><button className="outline" onClick={openLog}><FolderOpen/>游戏日志</button></div></div>
    <p>Unity 日志可能由多个版本共用。请核对时间，普通脚本报错也可能出现在正常退出时。</p>
    {data&&!data.logs.length && <p>尚未找到日志。运行游戏后重新检查。</p>}
    {data?.logs.map(l=><details className="fold" key={l.name}>
      <summary>{l.name}　·　{date(l.modified)}　·　{bytes(l.bytes)}　·　{l.count} 条</summary>
      <pre>{l.errors.join('\n')||'末尾片段没有匹配的报错。'}</pre>
    </details>)}
    {!!data?.runs.length && <><h3 className="section-title">最近启动</h3>{data.runs.map(r=><div key={r.run} className="setting"><div><h3>{r.text}</h3><p>{date(r.time)} · {r.mode}{r.seconds?' · '+runtime(r.seconds):''}</p></div></div>)}</>}
  </div>
}
