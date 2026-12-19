import {useState} from 'react'
import {call,type Game} from './api'
import {ask} from './Confirm'
import {Toggle} from './Controls'
import {Dialog} from './Panels'
import {Archive,Check,FolderOpen,Plus} from './icons'
import {record} from './Preferences'
import type {Actions,Task} from './main'

type Summary={token:string;name:string;author?:string;game:boolean;launcher:boolean;configs:boolean;loader:string;count:number;build?:string;notes?:string;fingerprint?:string;legacy?:boolean}
export function PackImport({game,task,refresh,choose,go}:Pick<Actions,'game'|'task'|'refresh'|'choose'|'go'>){
  const [pack,set]=useState<Summary>(), [configs,include]=useState(true)
  function open(){
    void task('正在读取整合包签名',async()=>{
      const info=await call<Summary|null>('pack_open')
      if(info){set(info);include(true)}
    })
  }
  const compatible=pack?.game || !!game.path && !!game.loader && pack?.loader===game.loader
  function install(p:Summary){
    set(undefined)
    void task('正在解压并校验整合包',async()=>{
      const id=await call<string|null>('pack_import',{id:game.id,token:p.token,configs})
      if(!id)return
      if(p.game)localStorage.setItem('release-'+id,JSON.stringify({name:p.name,notes:p.notes,version:p.build}))
      await refresh();choose(id);record(p.name,p.game?p.name:game.name,'已导入整合包')
      go('home')
      return '导入完成，已切换到 '+(p.game?p.name:game.name)
    })
  }
  return <>
    <button className="outline" onClick={open}><FolderOpen/>导入整合包</button>
    {pack && <Dialog title="导入整合包" close={()=>set(undefined)}>
      <div className="pack-options">
        <h3>{pack.name}</h3>
        <p>{pack.author||'未署名'} · {pack.loader||'原版'} · {pack.count} 个模组{pack.launcher?' · 随附启动器':''}</p>
        {pack.notes&&<p className="pack-note">{pack.notes}</p>}
        <div className="prep-summary">{pack.game?'完整版本，将安装到新目录':compatible?'模组包，将导入 '+game.name:'请先选择已安装 '+pack.loader+' 的版本'}</div>
        {pack.fingerprint?<><p>清单签名有效，请与发布者核对公钥指纹。</p><div className="pack-fingerprint">{pack.fingerprint}</div></>:<p>{pack.legacy?'旧版整合包没有签名或文件摘要。':'此包未签名，将按清单核对文件。'}</p>}
        {!pack.game && (pack.configs||pack.legacy) && <Option label="导入配置" note="保留已有同名配置" value={configs} change={()=>include(!configs)}/>}
        <p>仅导入可信来源的文件。签名无法证明作者身份或程序安全。导入后不会自动运行游戏。</p>
        <div className="buttons"><button className="outline" onClick={()=>set(undefined)}>取消</button>
          <button className="primary" disabled={!compatible} onClick={()=>install(pack)}>信任并导入</button></div>
      </div>
    </Dialog>}
  </>
}
export function Option({label,note,value,change}:{label:string;note?:string;value:boolean;change:()=>void}){
  return <div className="setting"><div><h3>{label}</h3>{note&&<p>{note}</p>}</div><Toggle label={label} on={value} change={change}/></div>
}
function ExportDialog({game,task,close}:{game:Game;task:Task;close:()=>void}){
  const enabled=game.mods.filter(m=>m.enabled).map(m=>m.name)
  const [picked,pick]=useState(enabled),[name,rename]=useState(game.name+' 整合包'),[author,signAs]=useState(''),[notes,describe]=useState('')
  const [configs,include]=useState(true),[full,setFull]=useState(!enabled.length),[launcher,attach]=useState(false),[sign,toggle]=useState(true)
  async function save(){
    if(!await ask('请确认有权打包所选游戏和模组，且配置与模组内没有私人信息。'+(full?'\n将包含游戏程序和现有加载器，原有 Steam 授权要求仍然生效。':''),'确认导出','选择保存位置'))return
    close()
    void task('正在打包并生成文件校验清单',async()=>{
      if(await call<boolean>('pack_export',{id:game.id,options:{name:name.trim(),author:author.trim(),notes:notes.trim(),mods:picked,configs,game:full,launcher,sign}})){
        record(name,game.name,'已导出整合包');return '整合包已导出'
      }
    })
  }
  return <Dialog title="导出整合包" close={close}>
    <div className="pack-options">
      <div className="line-fields"><input aria-label="整合包作者" placeholder="作者（可选）" value={author} maxLength={60} onChange={e=>signAs(e.target.value)}/><input aria-label="整合包名称" placeholder="整合包名称" required maxLength={40} value={name} onChange={e=>rename(e.target.value)}/></div>
      <label className="field">版本说明<textarea rows={2} placeholder="更新内容、适用版本和使用说明" maxLength={2000} value={notes} onChange={e=>describe(e.target.value)}/></label>
      <Option label="游戏本体与加载器" note={full?'完整包会创建独立游戏目录。':'仅导出模组，需要相同加载器。'} value={full} change={()=>setFull(!full)}/>
      <Option label="随附 Windows 启动器" note={full?'完整解压后可直接识别旁边的游戏。':'ZIP 内附独立客户端，不包含账号或服务器地址。'} value={launcher} change={()=>attach(!launcher)}/>
      {!!game.loader&&<Option label="包含加载器和模组配置" note="不包含玩家存档、启动器密钥或日志。" value={configs} change={()=>include(!configs)}/>}
      <Option label="签名整合包" note="使用本机 Ed25519 身份签名，可通过公钥指纹核对来源。" value={sign} change={()=>toggle(!sign)}/>
      {!!enabled.length&&<><div className="bar"><strong>包含模组 · {picked.length} / {enabled.length}</strong><button className="link" onClick={()=>pick(picked.length===enabled.length?[]:enabled)}>{picked.length===enabled.length?'清空选择':'全选'}</button></div>
        <div className="pack-list">{enabled.map(n=><button key={n} aria-pressed={picked.includes(n)} onClick={()=>pick(picked.includes(n)?picked.filter(m=>m!==n):[...picked,n])}>{picked.includes(n)?<Check/>:<Plus/>}{n}</button>)}</div></>}
      <div className="buttons"><button className="outline" onClick={close}>取消</button><button disabled={!name.trim()||!full&&!picked.length} className="primary" onClick={()=>void save()}><Archive/>导出 ZIP</button></div>
    </div>
  </Dialog>
}
export function PackPanel(state:Pick<Actions,'game'|'task'|'refresh'|'choose'|'go'>){
  const [open,show]=useState(false)
  return <><h3 className="section-title">管理整合包</h3><p>选择模组、配置、游戏本体、启动器和签名。完整包可直接导入为独立版本。</p>
    <div className="inline-actions"><button className="primary" disabled={!state.game.path||state.game.loader==='冲突'} onClick={()=>show(true)}><Archive/>导出整合包</button><PackImport {...state}/></div>
    {open && <ExportDialog game={state.game} task={state.task} close={()=>show(false)}/>}</>
}
