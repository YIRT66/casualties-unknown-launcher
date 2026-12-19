import { LocalLabel,ConfigGlossary } from './Translation'
import {deviceTranslator} from './fullTranslation'
import {validLanguage} from './locale'
import { Toggle } from './Controls'
import { Choice } from './Choice'
import { useEffect, useRef, useState } from 'react'
import { bytes, call, desktop, message, type Game, type LocalMod } from './api'
import type { Task,Actions } from './main'
import { ArrowLeft, FolderOpen, Archive, ArrowsClockwise, FloppyDisk, CaretRight, ArrowCounterClockwise, Package } from './icons'
import './library.css'
import { ask } from './Confirm'

type Config = {content:string;backup:boolean}
type Info = {path:string;size:number;modified:number;manifest:Record<string,unknown>|null;readme:string;files:string[];configs:{path:string;matched:boolean}[]}
const date=(secs:number)=>secs?new Date(secs*1000).toLocaleString(validLanguage(localStorage.language),{hour12:false}):'时间未知'
const show=(v:unknown)=>v==null?'—':typeof v==='object'?JSON.stringify(v):String(v)
function Fields({value,edit,chinese}:{value:string;edit:(s:string)=>void;chinese:boolean}){
  const lines=value.split(/\r?\n/)
  const eol=value.includes('\r\n')?'\r\n':'\n'
  let section='',note:string[]=[]
  const fields=lines.flatMap((line,i)=>{
    const s=line.trim()
    if(s.startsWith('[')){section=s.slice(1,-1);note=[];return []}
    if(/^[#;]/.test(s)){note.push(s.replace(/^[#; ]+/,''));return []}
    const m=line.match(/^(\s*([^=]+?)\s*=\s*)(.*?)(\s+[;#].*|\s*)$/)
    if(!m){note=[];return []}
    const entry={i,section,name:m[2],value:m[3],prefix:m[1],suffix:m[4],note:note.join(' · ')}
    note=[]
    return [entry]
  })
  const [translations,show]=useState(new Map<string,string>())
  const [status,statusText]=useState('')
  const job=useRef<ReturnType<typeof deviceTranslator>|null>(null)
  useEffect(()=>()=>{job.current?.close();job.current=null},[])
  async function translate(){
    if(job.current){job.current.close();job.current=null;statusText('');return}
    if(translations.size){show(new Map());statusText('');return}
    const task=deviceTranslator(validLanguage(localStorage.language))
    job.current=task
    // 只读取配置项名称和注释。值及文件内容不会传给在线翻译服务。
    const strings=[...new Set(fields.flatMap(f=>[f.section,f.name,f.note]).filter(Boolean))]
    const out=new Map<string,string>()
    let failed=0
    for(const [i,key] of strings.entries()){
      statusText('翻译中 '+(i+1)+' / '+strings.length)
      const original=key.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/_/g,' ')
      const label=await task.translate(original)
      if(job.current!==task)return
      if(label?.trim()&&label!==original)out.set(key,label)
      if(!label&&++failed>=3)break
    }
    task.close();job.current=null
    statusText(failed?'部分内容无法在本机翻译，已保留词典对照。':'')
    show(out)
  }
  if(!fields.length)return <p>这个文件没有可识别的键值对，可切换到原文编辑。</p>
  return <>{chinese&&typeof window!=='undefined'&&'Translator' in window&&
    <div className="tools wrap local-help"><button className="link" onClick={()=>void translate()}>
      {job.current?'停止翻译':translations.size?'使用本地词典':'微软本机翻译'}</button>
      <span role="status">{status||'只在本机翻译配置名称和注释，首次可能下载语言包。'}</span>
    </div>}{fields.map((f,i)=>{
    const set=(v:string)=>edit(lines.map((s,j)=>j===f.i?f.prefix+v+f.suffix:s).join(eol))
    return <div key={f.i}>
      {f.section && f.section!==fields[i-1]?.section && <h4 className="group-name"><LocalLabel text={f.section} translation={translations.get(f.section)} on={chinese} field/></h4>}
      <div className="setting compact-line"><div><h3><LocalLabel text={f.name} translation={translations.get(f.name)} on={chinese} field/></h3>{f.note && <p><LocalLabel text={f.note} translation={translations.get(f.note)} on={chinese}/></p>}</div>
        {/^(true|false)$/i.test(f.value)?<Toggle label={f.name} on={f.value.toLowerCase()==='true'} change={()=>set(f.value.toLowerCase()==='true'?'false':'true')}/>:
        <input aria-label={f.name} value={f.value} onChange={e=>set(e.target.value)}/>}
      </div>
    </div>})}</>
}
function ConfigEditor({game,mod,info,task,chinese}:{game:Game;mod:LocalMod;info:Info;task:Task;chinese:boolean}){
  const matched=info.configs.filter(c=>c.matched)
  const [path,setPath]=useState(matched[0]?.path??'')
  const [text,setText]=useState('')
  const [data,setData]=useState<Config>()
  const [error,setError]=useState('')
  const [raw,setRaw]=useState(false)
  const [revision,reload]=useState(0)
  const dirty=!!data && data.content!==text
  const args={id:game.id,name:mod.name,enabled:mod.enabled,path}
  const form=/\.(ini|cfg|conf)$/i.test(path)
  useEffect(()=>{
    let active=true
    setData(undefined);setError('');setRaw(false)
    if(path)void call<Config>('mod_config',{...args,restore:false}).then(r=>{if(active){setData(r);setText(r.content)}}).catch(e=>{if(active)setError(message(e))})
    return ()=>{active=false}
  },[path,revision])
  useEffect(()=>{
    if(!dirty)return
    let approved=false
    const leave=(e:Event)=>{
      const el=e.target as HTMLElement
      const target=el.closest<HTMLElement>('nav button,.brand,aside button,.back-local,.window-controls .close')
      if(!target || approved || (target.matches('.close')&&localStorage.trayClose==='true'))return
      e.stopPropagation();e.preventDefault()
      void ask('退出后会丢失本次未保存的配置修改。','放弃修改？','放弃修改').then(ok=>{if(ok){approved=true;target.click();approved=false}})
    }
    document.addEventListener('click',leave,true)
    return ()=>document.removeEventListener('click',leave,true)
  },[dirty])
  async function write(restore:boolean){
    if(!data || (restore && !await ask('当前磁盘内容会保留为备份。','还原上次配置？','还原')))return
    void task(restore?'恢复备份':'保存配置',async()=>{
      const r=await call<Config>('mod_config',{...args,original:data.content,content:text,restore})
      setData(r);setText(r.content)
      return restore?'已恢复上一个版本。':'已保存，旧配置已备份。'
    })
  }
  return <div className="config-editor" data-dirty={dirty}>
    <h3>配置文件</h3>
    {!info.configs.length?<p>尚未发现配置文件。部分模组需要先运行一次游戏。</p>:<>
      <p>{matched.length?'按文件名和模组标识匹配了 '+matched.length+' 个文件，请核对路径。':'未匹配到专属配置，可从此版本的配置目录手动选择。'}</p>
      <Choice aria-label="配置文件" value={path} onChange={async choice=>{const next=choice;if(!dirty || await ask('放弃未保存的修改并切换文件？'))setPath(next)}}>
        <option value="">选择配置文件</option>
        {[true,false].map(group=><optgroup key={String(group)} label={group?'可能相关':'其他配置'}>{info.configs.filter(c=>c.matched===group).map(c=><option key={c.path}>{c.path}</option>)}</optgroup>)}
      </Choice>
      {error && <p className="error">{error}</p>}
      {data && <>
        <div className="tools wrap editor-bar">
          <button className="primary" disabled={!dirty} onClick={()=>write(false)}><FloppyDisk/>保存修改</button>
          {form && <button className="outline" onClick={()=>setRaw(!raw)}>{raw?'分项编辑':'编辑原文'}</button>}
          <button className="outline" disabled={!data.backup} onClick={()=>write(true)}><ArrowCounterClockwise/>还原备份</button>
          <button className="icon" title="重新读取磁盘文件" onClick={async()=>{if(!dirty || await ask('放弃修改并重新读取？'))reload(x=>x+1)}}><ArrowsClockwise/></button>
          {dirty && <span className="pending">未保存</span>}
        </div>
        {chinese && (!form||raw) && <ConfigGlossary text={text}/>}
        {form && !raw?<Fields value={text} edit={setText} chinese={chinese}/>:<label className="field">
          <textarea aria-label="配置原文" spellCheck={false} value={text} onChange={e=>{
            const original=data.content
            const next=e.target.value.replace(/\n/g,original.includes('\r\n')?'\r\n':'\n')
            setText(original.startsWith('\uFEFF') && !next.startsWith('\uFEFF')?'\uFEFF'+next:next)
          }}/></label>}
      </>}
    </>}
  </div>
}
export function LocalDetails({game,mod,task,close}:{game:Game;mod:LocalMod;task:Task;close:()=>void}){
  const [info,setInfo]=useState<Info>()
  const [error,setError]=useState('')
  useEffect(()=>{
    let active=true
    void call<Info>('mod_info',{id:game.id,name:mod.name,enabled:mod.enabled}).then(v=>{if(active)setInfo(v)}).catch(e=>{if(active)setError(message(e))})
    return ()=>{active=false}
  },[])
  const [chinese,setChinese]=useState(localStorage.modChinese!=='false')
  const m=info?.manifest
  return <div className="local-detail">
    <button className="link back-local" onClick={close}><ArrowLeft/>全部模组</button>
    <div className="row"><div className="emblem"><Package/></div><div className="details"><h3 title={mod.name}>{String(m?.name??mod.name)}</h3>
      <p>{game.loader} · {mod.kind} · {mod.enabled?'已启用':'已停用'}{info?' · '+bytes(info.size)+' · '+date(info.modified):''}</p></div></div>
    <div className="setting compact-line"><div><h3>本地汉化</h3><p>对照显示常用配置项和注释。原文、键名和值保持不变。</p></div><Toggle label="本地汉化" on={chinese} change={()=>setChinese(!chinese)}/></div>
    {error?<p className="error">{error}</p>:!info?<p>正在读取模组…</p>:<>
      {m && <p>{[m.author,m.version??m.version_number,m.gameVersion].filter(Boolean).map(show).join('　·　')}<br/><LocalLabel text={show(m.description)} on={chinese}/></p>}
      <details className="fold"><summary>安装信息与文件清单 · {info.files.length}</summary><p>{info.path}</p>
        {m && <pre>{JSON.stringify(m,null,2)}</pre>}<pre>{info.files.join('\n')}</pre></details>
      {info.readme && <details className="fold"><summary>作者说明</summary><pre><LocalLabel text={info.readme} on={chinese}/></pre></details>}
      <ConfigEditor chinese={chinese} game={game} mod={mod} task={task} info={info}/>
    </>}
  </div>
}

type Stats=Record<string,number|boolean|null>
type Save={key:string;active:boolean;modified:number;generations:number;meta:{name?:string;hostName?:string;layer?:number;modVersion?:string;playerCount?:number;buildTag?:string;savedAtUnix?:number}|null;stats:Stats|null;players:{name:string;stats:Stats}[]}
type Catalog={saves:Save[];backups:{id:string;key:string;time:number;archived:boolean}[];reports:{time:string;lines:string[]}[]}
function duration(t:unknown){
  if(typeof t!=='number')return '—'
  return [Math.floor(t/3600),Math.floor(t/60)%60,Math.floor(t)%60].map(v=>String(v).padStart(2,'0')).join(':')
}
function Metrics({stats:s}:{stats:Stats|null}){
  if(!s)return <p>未识别角色数据，仍可备份原始文件。</p>
  const labels={character:'角色编号',age:'年龄',height:'身高',distance:'行进距离',calories:'消耗热量',items:'物品条目',oxygen:'血氧',blood:'血容量',pulse:'心率',temperature:'体温',energy:'能量',stamina:'耐力',loops:'循环',cargo:'携带货物'}
  return <div className="metrics">{Object.entries(labels).filter(([k])=>s[k]!=null).map(([key,label])=>{
    const v=s[key]
    return <div key={key}><small>{label}</small><strong>{typeof v==='boolean'?(v?'是':'否'):typeof v==='number'?Number(v.toFixed(1)):'—'}</strong></div>
  })}</div>
}
export function SaveManager({task,action}:{task:Task;action:Actions['action']}){
  const [data,setData]=useState<Catalog>()
  const [revision,reload]=useState(0)
  const [error,setError]=useState('')
  const [tab,setTab]=useState(0)
  useEffect(()=>{
    let active=true
    if(!desktop)return
    setError('')
    void call<Catalog>('save_list').then(r=>{if(active)setData(r)}).catch(e=>{if(active)setError(message(e))})
    return ()=>{active=false}
  },[revision])
  async function manage(id:string,type:string){
    if(type==='archive' && !await ask('将 '+id+' 移到备份库后，游戏中将不再显示此存档，可从备份库恢复。','移出存档？','移至备份库'))return
    if(type==='restore' && !await ask('当前同名存档会先自动保留在备份库。','恢复到原槽位？','恢复'))return
    void task('处理存档',async()=>{
      if(await call<boolean>('save_action',{id,action:type})){
        reload(x=>x+1)
        if(type==='archive'||type==='backup')setTab(1)
        if(type==='restore')setTab(0)
        return ({archive:'已移至备份库',backup:'已备份完整存档',export:'已导出存档副本',restore:'已恢复存档'} as Record<string,string>)[type]
      }
    })
  }
  return <>
    <div className="tools wrap"><button className="outline" onClick={()=>action('saves')}><FolderOpen/>存档目录</button>
      <button className="outline" onClick={()=>action('log')}>游戏日志</button>
      <button className="icon" title="重新扫描" onClick={()=>reload(x=>x+1)}><ArrowsClockwise/></button></div>
    <p>正式版和试玩版可能共用存档。联机备份包含所有玩家和历史进度。</p>
    <div className="tabs shelf">{['存档','备份库','伤亡报告'].map((label,i)=><button className={tab===i?'on':''} key={label} onClick={()=>setTab(i)}>{label} {data && [data.saves.length,data.backups.length,data.reports.length][i]}</button>)}</div>
    {error?<p className="error">{error}</p>:!data?<p>{desktop?'正在扫描存档…':'请在桌面客户端查看本机数据。'}</p>:<div key={tab} className="cu-transition">
      {tab===0 && (!data.saves.length?<div className="empty">尚未发现单机或联机存档。</div>:data.saves.map(s=><article key={s.key} className="save-card">
        <div className="bar"><h3>{s.meta?.name || s.key} {s.active && <small>当前槽位</small>}</h3><span>{date(s.meta?.savedAtUnix||s.modified)}</span></div>
        <p>{s.key.endsWith('.sv')?'单机':s.key+' · 联机'}{s.meta?.hostName?' · 房主 '+s.meta.hostName:''}{s.meta?.playerCount?' · '+s.meta.playerCount+' 人':''}{s.generations?' · '+s.generations+' 个历史版本':''}</p>
        <div className="save-facts"><strong>层数 {show(s.meta?.layer??s.stats?.layer)}</strong><span>时长 {duration(s.stats?.time)}</span><span>物品 {show(s.stats?.items)}</span></div>
        <details className="fold"><summary>角色与生存数据</summary>
          {s.meta && <p>联机模组 {s.meta.modVersion}　构建 {s.meta.buildTag}</p>}<Metrics stats={s.stats}/>
          {s.players.map(p=><details key={p.name} className="fold"><summary>玩家 {p.name}</summary><Metrics stats={p.stats}/></details>)}</details>
        <div className="tools wrap"><button className="primary" onClick={()=>manage(s.key,'backup')}><Archive/>备份</button><button className="outline" onClick={()=>manage(s.key,'export')}>导出副本</button>
          <button className="link archive" onClick={()=>manage(s.key,'archive')}>移至备份库</button></div></article>))}
      {tab===1 && <><button className="link" onClick={()=>manage('','open')}><FolderOpen/>打开备份库</button>
        {!data.backups.length && <div className="empty">还没有备份。</div>}
        {data.backups.map(b=><div className="setting" key={b.id}><div><h3>{b.key} · {b.archived?'已移出':b.id.endsWith('-before')?'恢复前自动备份':'手动备份'}</h3><p>{date(b.time)}</p></div><button className="outline" onClick={()=>manage(b.id,'restore')}>恢复到原位</button></div>)}</>}
      {tab===2 && (!data.reports.length?<div className="empty">还没有伤亡报告。</div>:data.reports.map((r,i)=><details className="fold" key={i}><summary>{new Date(r.time).toLocaleString('zh-CN')}　{r.lines[3]}　{r.lines[5]}</summary><pre>{r.lines.join('\n')}</pre></details>))}
    </div>}
  </>
}
export function LocalLink({mod,open}:{mod:LocalMod;open:()=>void}){
  return <button className="mod-link" onClick={open}><span><strong>{mod.name}</strong><small>{mod.kind} · {mod.marker?'由外部标记停用':mod.enabled?'已启用':'已停用'}</small></span><span>详情与配置 <CaretRight/></span></button>
}
