import {installWithDependencies} from './QuickInstall'
import {useEffect,useState} from 'react'
import {type Actions} from './main'
import {type Pack,call,loaderId,message,type Game,desktop} from './api'
import {historical} from './VersionsExtra'
import {Dialog} from './Panels'
import {Choice} from './Choice'
import {ask} from './Confirm'
import {getFeed} from './Server'
import {record} from './Preferences'
import {Segmented} from './Controls'
import {publicData,cached} from './CatalogCache'
import {ArrowSquareOut,SpinnerGap} from './icons'
export type Setup={loader:string;mod:string}
export const plain:Setup={loader:'keep',mod:''}
type PlanProps={plan:Setup;set:(plan:Setup)=>void;appId?:string;existing?:string}
export function SetupFields({plan,set,appId,existing}:PlanProps){
  return <div className="install-form">
    <div className="setting"><div><h3>模组加载器</h3><p>{existing?'保留当前加载器 '+existing:'安装完成后应用到新版本'}</p></div>
      {existing?<strong>{existing}</strong>:<Segmented label="模组加载器" values={[['keep','原样'],['BepInEx','BepInEx'],['CML','CML']]} value={plan.loader} change={loader=>set({...plan,loader,mod:loader==='keep'?'':plan.mod})}/>}</div>
    {(existing||plan.loader!=='keep')&&<div className="setting cu-transition"><div><h3>快捷配置模组</h3><p>仅在目标版本安装，保留已有文件。</p></div>
      <Choice aria-label="快捷配置模组" value={plan.mod} onChange={mod=>set({...plan,mod})}>
        <option value="">不添加模组</option><option value="skin">多角色换肤 2.3.0</option>
        {appId!=='4576510'&&<option value="full">联机 · 正式版 1.1.0</option>}
        {appId!=='4576490'&&<option value="demo">联机 · 试玩版 7.0.1</option>}
        <option value="file">选择本地模组文件</option>
      </Choice></div>}
    {plan.loader==='CML'&&<p>优先使用已配置的服务器，也可选择本地 CML 发行包。运行安装器前会再次确认。</p>}
    {plan.mod&&plan.mod!=='file'&&<p>使用作者 GitHub 的发行文件，请核对游戏版本与依赖。{(existing||plan.loader)==='CML'?'作者按 BepInEx 发布，CML 兼容性需在游戏中确认。':''}</p>}
  </div>
}
export async function configure(id:string,plan:Setup,state:Actions){
  let target=(await state.refresh()).find(g=>g.id===id)
  if(!target?.path)throw Error('未能定位新安装的版本。')
  if(target.loader==='冲突')throw Error('存在两套加载器，请先处理冲突。')
  if(plan.loader!=='keep' && target.loader && target.loader!==plan.loader)throw Error('已存在 '+target.loader+'，未叠加安装。')
  if(!target.loader && plan.loader==='BepInEx'){
    const catalog=await call<Pack[]>('catalog')
    const p=catalog.find(p=>p.id===loaderId)
    if(!p)throw Error('找不到 BepInExPack。')
    const list=await call<Pack[]>('preview',{id,package:loaderId})
    await call('install',{id,package:loaderId,approved:list.map(p=>p.id+'-'+p.version)})
  }
  if(!target.loader && plan.loader==='CML'){
    const cml=await getFeed().then(f=>f.assets.find(a=>a.kind==='cml')).catch(()=>undefined)
    if(cml){
      if(!await ask('将从资源服务器下载并运行 CML '+cml.version+' 安装器，目标为 '+target.name+'。','安装加载器','确认安装'))throw Error('已取消安装 CML。')
      await call('server_install',{id,asset:cml,server:localStorage.server||''})
    }else{
      if(!await ask('请选择可信的 CML 发行 ZIP。将运行包内的安装器。','安装加载器','选择本地发行包')||!await call<boolean>('bundle_action',{id,action:'cml',configs:false}))throw Error('已取消安装 CML。')
    }
  }
  target=(await state.refresh()).find(g=>g.id===id)
  if((plan.loader!=='keep'&&target?.loader!==plan.loader)||(!target?.loader&&plan.mod))throw Error('没有检测到预期加载器。')
  if(plan.mod==='file'){
    if(!await call<boolean>('import_mod',{id}))throw Error('已跳过模组导入。')
  }else if(plan.mod){
    const [modId,file]=plan.mod==='skin'?[15,4013]:plan.mod==='full'?[67,4600]:[67,3031]
    if(!target||!await installWithDependencies(target,modId,modId===15?'Player Sprite Replacer':'Casualties Together',{source:'author',id:modId,file}))throw Error('已跳过模组导入。')
  }
  await state.refresh()
}
export function pendingSetup(id:string):Setup|undefined{
  const item=localStorage.getItem('pending-setup-'+id)
  return item?JSON.parse(item):undefined
}
export async function applySetup(id:string,plan:Setup,state:Actions){
  if(plan.loader==='keep'&&!plan.mod){localStorage.removeItem('pending-setup-'+id);return ''}
  localStorage.setItem('pending-setup-'+id,JSON.stringify(plan))
  try{
    await configure(id,plan,state)
    localStorage.removeItem('pending-setup-'+id);return ''
  }catch(e){await state.refresh();return '游戏已保留，配置未完成。'+message(e)}
}
export function SetupDialog({state,game,close}:{state:Actions;game:Game;close:()=>void}){
  const [plan,set]=useState<Setup>(()=>{
    const pending=pendingSetup(game.id)||plain
    return game.loader?{...pending,loader:'keep'}:pending
  })
  const [copy,copyMode]=useState(false),[name,rename]=useState(game.name+' 副本')
  function run(){
    close()
    if(!game.path){
      if(plan.loader!=='keep')localStorage.setItem('pending-setup-'+game.id,JSON.stringify(plan))
      else localStorage.removeItem('pending-setup-'+game.id)
      state.action('install',game);return
    }
    void state.task(copy?'正在复制独立版本':'正在配置版本',async()=>{
      const id=copy?await call<string|null>('clone_game',{id:game.id,name:name.trim()}):game.id
      if(!id)return
      if(copy){
        localStorage.setItem('release-'+id,JSON.stringify({...releaseInfo(game),name:name.trim()}))
      }
      const warning=await applySetup(id,plan,state)
      await state.refresh();state.choose(id);record(copy?name:game.name,game.name,warning||'版本已配置')
      if(!warning){sessionStorage.profileTab='3';state.go('profile')}
      return warning||'版本已就绪'
    })
  }
  return <Dialog title={game.path?'配置游戏版本':'Steam 安装'} close={close}>
    <div className="install-form">
      <p>{game.name}{game.build?' · Build '+game.build:''}</p>
      {game.path && <><div className="inline-actions"><Segmented label="安装方式" values={[['current','配置此版本'],['copy','创建独立副本']]} value={copy?'copy':'current'} change={v=>{copyMode(v==='copy');set(plain)}}/></div>
        {copy&&<><label>新版本名称<input value={name} maxLength={40} onChange={e=>rename(e.target.value)}/></label><p>复制游戏运行文件和现有加载器，模组与配置独立。需要另一套加载器时，请使用干净的游戏包。</p></>}</>}
      <SetupFields plan={plan} set={set} existing={game.loader} appId={game.id}/>
      {!game.path&&<p>下载由 Steam 完成。检测到安装后，点击「完成配置」应用预设。</p>}
      <div className="buttons"><button className="outline" onClick={close}>取消</button><button className="primary" disabled={copy&&!name.trim()||game.loader==='冲突'} onClick={run}>{!game.path?'前往 Steam 安装':copy?'创建并配置':'应用配置'}</button></div>
    </div>
  </Dialog>
}
export type Notes={name:string;version?:string;notes?:string;date?:string;id?:string}
type News={title:string;text:string;date:number}
const newsKey='steam-news-4576490'
export const releaseInfo=(game:Game):Notes=>{
  let saved:Notes|undefined
  try{saved=JSON.parse(localStorage.getItem('release-'+game.id)||'null')}catch{}
  const date=historical.find(row=>row[2]===game.manifest)?.[1]
  return {...saved,name:saved?.name||game.name,id:game.id,date:saved?.date||date,version:saved?.version||game.build}
}
function plainText(input:string){
  return input.replace(/\[img\][\s\S]*?\[\/img\]/gi,'').replace(/\[\*\]/g,'\n• ').replace(/\[\/(?:h\d|list|p)\]/gi,'\n').replace(/\[[^\]]*\]/g,'').replace(/<br\s*\/?>/gi,'\n').replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').replace(/&quot;/g,'"').replace(/&#39;/g,"'").replace(/\n{3,}/g,'\n\n').trim()
}
const day=(n:News)=>new Date(n.date*1000).toISOString().slice(0,10)
export function NotesDialog({info,close}:{info:Notes;close:()=>void}){
  const [list,update]=useState<News[]>(()=>info.notes?[]:cached<News[]>(newsKey)?.value||[])
  const [error,fail]=useState(''),[loading,load]=useState(!info.notes)
  useEffect(()=>{
    if(info.notes)return
    let active=true
    void publicData(newsKey,async()=>{
      if(desktop)return call<News[]>('game_news')
      const r=await fetch('https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=4576490&count=60&feeds=steam_community_announcements')
      return (await r.json()).appnews.newsitems.map((n:any)=>({title:n.title,text:n.contents,date:n.date}))
    },3600000).then(rows=>{if(active)update(rows)}).catch(e=>{if(active)fail(message(e))}).finally(()=>{if(active)load(false)})
    return ()=>{active=false}
  },[info.notes])
  const matches=list.filter(n=>info.date?day(n)===info.date:!!info.version&&n.title.match(/\d+(?:\.\d+)+/g)?.includes(info.version))
  return <Dialog title="版本更新日志" close={close}>
    <div className="notes-sheet">
      <h3>{info.name}</h3><p>{[info.date,info.version].filter(Boolean).join(' · ')}</p>
      {info.notes?<article><p>{info.notes}</p></article>:<>
        {loading&&!list.length&&<p><SpinnerGap className="spin"/> 正在读取 Steam 公告…</p>}
        {error&&<p>{error}</p>}
        {!!list.length&&<p>{matches.length?info.date?'同日发布的 Steam 公告，个别构建可能共用记录。':'按版本号匹配的 Steam 公告。':'没有匹配此构建的专属日志，以下为 Steam 更新公告。'}</p>}
        {(matches.length?matches:list).map((n,i)=><details key={n.title+n.date} open={i===0}>
          <summary>{n.title} <small>　{day(n)}</small></summary><p>{plainText(n.text)}</p>
        </details>)}
        {desktop&&<button className="link" onClick={()=>void call('steam_news_page').catch(e=>fail(message(e)))}>打开 Steam 公告页 <ArrowSquareOut/></button>}
      </>}
    </div>
  </Dialog>
}
