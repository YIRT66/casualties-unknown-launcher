import { Choice } from './Choice'
import { useEffect,useState } from 'react'
import { ask } from './Confirm'
import { call,desktop,message,type Game } from './api'
import { Range,Segmented,Toggle } from './Controls'
import { ArrowCounterClockwise, ArrowsClockwise, Check, DownloadSimple, FolderOpen, Plus } from './icons'
import type { Actions } from './main'
import { record } from './Preferences'
import { getFeed } from './Server'
import './skins.css'

type Slot={slot:number;count:number;preview?:string;eye?:string;exists:boolean}
type Data={config:string;root:string;file:string;backup:boolean;installed:boolean;slots:Slot[]}
type Options={share:boolean;download:boolean;backups:number;cache:number;verbose:boolean;auto:boolean;interval:number;hotkey:string}
function read(text:string,species:string,slot:number){
  const values:Record<string,string>={}
  for(const line of text.split(/\r?\n/)){
    const i=line.indexOf('=')
    if(i>0&&!/^\s*[#;]/.test(line))values[line.slice(0,i).trim()]=line.slice(i+1).trim()
  }
  const active=Number((values[species+'Slot']||values.ActiveSlot||'default').replace('slot',''))||0
  const options:Options={share:values.ShareSkins!=='false',download:values.DownloadSkins!=='false',backups:Number(values.BackupCount??5),
    cache:Number(values.MaxSkinCacheMB??64),auto:values['Auto Refresh Changed Skins']!=='false',interval:Number(values['Auto Refresh Interval Seconds']??1.5),
    verbose:values['Verbose Logging']==='true',hotkey:values['Skin Slot '+slot+' (st'+slot+')']||'Keypad'+slot}
  return {active,options}
}
export function Skins({game,task,go,refresh}:{game:Game;task:Actions['task'];go:Actions['go'];refresh:Actions['refresh']}){
  const [mode,setMode]=useState(game.id==='4576510'?'multi':'player')
  const [species,setSpecies]=useState('Exp')
  const [slot,pick]=useState(1)
  const [data,set]=useState<Data>()
  const [options,edit]=useState<Options>(read('','Exp',1).options)
  const [error,fail]=useState('')
  const [revision,rescan]=useState(0)
  const multi=mode==='multi'
  const name=multi?'Multiplayer Sprite Replacer':'Player Sprite Replacer'
  const modId=multi?74:15,file=multi?905:4013
  const selected=data?.slots.find(s=>s.slot===slot)
  const active=read(data?.config||'',species,slot).active
  useEffect(()=>{
    let alive=true
    set(undefined);fail('')
    if(!desktop){fail('请在桌面客户端读取皮肤槽位。');return}
    void call<Data>('skin_info',{id:game.id,mode,species}).then(d=>{
      if(!alive)return
      set(d)
      const s=read(d.config,species,slot)
      edit(s.options)
    }).catch(e=>{if(alive)fail(message(e))})
    return ()=>{alive=false}
  },[mode,species,revision,game.id,game.loader])
  function choose(n:number){
    pick(n)
    edit({...options,hotkey:read(data?.config||'',species,n).options.hotkey})
  }
  async function change(action:string){
    if(!data)return
    if(action==='import' && selected?.count && !await ask('会先将此槽位的现有文件移至皮肤备份目录。','替换槽位 '+slot+'？','选择皮肤包'))return
    if(action==='restore' && !await ask('还原上一次保存前的皮肤配置？','还原设置','还原'))return
    if(action==='save' && !data.installed && !await ask('未发现独立插件文件，将只保存配置。需要相应模组或兼容的内置功能才能生效。','保存皮肤预设','保存'))return
    void task('处理皮肤文件',async()=>{
      if(await call<boolean>('skin_action',{id:game.id,change:{mode,species,slot,action,original:data.config,values:options}})){
        if(action==='open'||action==='backups')return
        rescan(v=>v+1)
        return action==='import'?'皮肤已导入槽位 '+slot+'，请保存配置或使用游戏内快捷键。':action==='restore'?'已还原皮肤配置':'已保存皮肤选项，下次加载模组时生效。'
      }
    })
  }
  function details(){sessionStorage.nexusSearch=name;go('mods')}
  async function install(){
    if(!await ask(name+'\n目标版本　'+game.name+'\n'+(multi?'需要 Krokosha 联机模组。优先使用分发服务器，其次使用自己的 N 网下载权限。':'作者针对 BepInEx 5 和游戏 1.0.2 发布。其他版本或 CML 兼容性需实测。已有内置换肤功能时请避免重复安装。'),'安装皮肤模组','下载安装'))return
    void task('正在获取皮肤插件',async()=>{
      const asset=await getFeed().then(f=>f.assets.find(a=>a.kind==='mod'&&a.modId===modId&&a.fileId===file)).catch(()=>undefined)
      if(asset)await call('server_install',{id:game.id,asset,server:localStorage.server||''})
      else if(!multi)await call('upstream_file',{id:game.id,modId,file,saveOnly:false})
      else{
        if(!await call<boolean>('nexus_credentials')){details();return '服务器尚未收录此版本，已打开作者的模组条目。'}
        try{await call('nexus_install',{id:game.id,modId,file})}
        catch(e){
          if(!message(e).includes('直下权限'))throw e
          details()
          return '联机换肤暂未入库，账号也没有直下权限。可查看作者文件页，或切换到多角色换肤。'
        }
      }
      await refresh();rescan(v=>v+1);record(name,game.name,'已安装');return '已安装皮肤插件。'
    })
  }
  function option(k:'auto'|'verbose'|'share'|'download',label:string){
    return <div className="setting"><div><h3>{label}</h3></div><Toggle label={label} on={options[k]} change={()=>edit({...options,[k]:!options[k]})}/></div>
  }
  function range(k:'cache'|'backups'|'interval',label:string,min:number,max:number,unit:string,step=1){
    return <div className="setting"><div><h3>{label}</h3></div><Range label={label} min={min} max={max} value={options[k]} unit={unit} step={step} change={v=>edit({...options,[k]:v})}/></div>
  }
  return <div className="skins">
    <div className="tools wrap"><Segmented label="皮肤模组" value={mode} values={[['multi','联机换肤'],['player','多角色换肤']]} change={v=>{setMode(v);pick(1)}}/>
      <button className="icon" title="刷新皮肤槽位" onClick={()=>rescan(v=>v+1)}><ArrowsClockwise/></button></div>
    <div className="setting"><div><h3>{name}</h3><p>{multi?'N 网 #74 · 热门联机换肤，依赖 Krokosha 联机模组。':'N 网 #15 · 支持 Expie、Milky 和 Dune 独立槽位。'}</p>
      {data && <p>{data.installed?'已检测到启用的独立插件':'未检测到启用的独立插件，可先准备皮肤和配置。'}</p>}</div>
      <div className="tools wrap"><button className="outline" onClick={details}>模组详情</button>{!data?.installed && <button className="primary" disabled={!game.path || !['CML','BepInEx'].includes(game.loader)} onClick={()=>void install()}><DownloadSimple/>安装</button>}</div></div>
    {error && <p>{error}</p>}
    {data && <>
      <div className="bar skin-heading"><h3>皮肤槽位</h3>{!multi && <Segmented label="角色" value={species} values={[['Exp','Expie'],['Milky','Milky'],['Dune','Dune']]} change={v=>{setSpecies(v);pick(1)}}/>}</div>
      <div className="slots">{data.slots.map(s=><button key={s.slot} aria-pressed={slot===s.slot} onClick={()=>choose(s.slot)}>
        <div className="skin-image">{s.preview?<><img alt="" src={s.preview}/>{s.eye && <img alt="" src={s.eye}/>}</>:s.slot===0&&!multi?<ArrowCounterClockwise/>:<Plus/>}</div>
        <span>{s.slot===0&&!multi?'默认':'槽位 '+s.slot}</span><small>{s.count?s.count+' 个部件':s.slot===0&&!multi?'原版':'空'}</small>
        {!multi && active===s.slot && <Check weight="bold"/>}
      </button>)}</div>
      <div className="tools wrap skin-buttons"><button className="outline" disabled={!multi && slot===0} onClick={()=>void change('import')}><Plus/>导入皮肤包</button><button className="outline" disabled={!selected?.exists} onClick={()=>void change('open')}><FolderOpen/>打开槽位</button>
        <button className="link" onClick={()=>void change('backups')}>备份目录</button></div>
      <p>{multi?'使用游戏内快捷键装备选中的 st'+slot+'。':'选中槽位并保存后，模组将读取此角色的偏好。默认槽位仅供预览。'}支持带 Head、Body 或 WoundView 部件的 ZIP 和 .casutogether.zip。</p>
      {multi?<><div className="setting"><div><h3>槽位 {slot} 快捷键</h3></div><Choice aria-label="皮肤快捷键" value={options.hotkey} onChange={choice=>edit({...options,hotkey:choice})}>
        {[...new Set([options.hotkey,'None',...Array.from({length:10},(_,i)=>'Keypad'+i),...Array.from({length:12},(_,i)=>'F'+(i+1)),...Array.from({length:26},(_,i)=>String.fromCharCode(i+65))])].map(k=><option key={k}>{k}</option>)}</Choice></div>
        {option('auto','自动刷新变更的皮肤')}{range('interval','刷新间隔',.5,10,' 秒',.5)}{option('verbose','记录详细日志')}</>:
        <>{option('share','在联机中分享自己的皮肤')}{option('download','接收其他玩家的皮肤')}{range('cache','远程皮肤缓存',4,512,' MB')}{range('backups','每个槽位保留的备份',0,50,' 份')}</>}
      <div className="tools wrap skin-buttons"><button className="primary" onClick={()=>void change('save')}>{multi?'保存快捷设置':'应用并保存'}</button><button className="outline" disabled={!data.backup} onClick={()=>void change('restore')}>还原配置</button></div>
      <p>{data.file}</p>
    </>}
  </div>
}
