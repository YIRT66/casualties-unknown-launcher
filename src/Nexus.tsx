import { Choice } from './Choice'
import { ask } from './Confirm'
import { useEffect, useState } from 'react'
import { bytes, call, desktop, message } from './api'
import { ModDetail } from './ModDetail'
import { AuthorFiles, authorFile, wrongVersion } from './AuthorFiles'
import { getFeed, type Asset } from './Server'
import { record } from './Preferences'
import type { Actions } from './main'
import { ArrowsClockwise, ArrowSquareOut, DownloadSimple, MagnifyingGlass, Package, SpinnerGap } from './icons'

export type Mod = {endorsements:number;modId:number; name:string; author:string; version:string; downloads:number; summary:string; pictureUrl:string|null; category:string; updatedAt:string}
type Page = {totalCount:number; nodes:Mod[]}


async function browse(query:string, sort:string, page:number):Promise<Page> {
  if(desktop) return call<Page>('nexus_catalog',{query,sort,page})
  const name = query ? ',name:[{value:'+JSON.stringify(query)+',op:WILDCARD}]' : ''
  const order = sort==='updated'?'updatedAt':sort==='new'?'createdAt':'downloads'
  const gql='query {mods(filter:{gameDomainName:[{value:"scavprototype",op:EQUALS}],adultContent:[{value:false,op:EQUALS}]'+name+'},sort:{'+order+':{direction:DESC}},count:20,offset:'+page*20+'){totalCount nodes{modId name author summary version downloads endorsements pictureUrl category updatedAt}}}'
  const r=await fetch('https://api.nexusmods.com/v2/graphql',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query:gql})})
  const data=await r.json()
  if(!data.data?.mods) throw Error('未能读取 N 网目录。')
  return data.data.mods
}

export function Nexus({state,local}:{state:Actions;local:()=>void}) {
  const {game,task,refresh,go}=state
  const [draft,setDraft]=useState(sessionStorage.nexusSearch||'')
  const [query,setQuery]=useState(sessionStorage.nexusSearch||'')
  const [sort,setSort]=useState('hot')
  const [page,setPage]=useState(0)
  const [revision,setRevision]=useState(0)
  const [data,setData]=useState<Page>()
  const [error,setError]=useState('')
  const [selected,setSelected]=useState<Mod>()
  const [view,setView]=useState('online')
  const [mirror,setMirror]=useState<Asset[]>()
  const [mirrorError,setMirrorError]=useState('')
  const saved:Mod[]=JSON.parse(localStorage.savedNexus||'[]')
  const matches=(text:string)=>text.toLowerCase().includes(query.toLowerCase())
  const contents=view==='saved'?saved.filter(m=>matches(m.name+' '+m.author)):data?.nodes
  useEffect(()=>{
    if(!desktop)return
    let active=true
    setMirrorError('')
    void getFeed().then(feed=>{if(active)setMirror(feed.assets.filter(a=>a.kind==='mod'))}).catch(e=>{if(active){setMirror([]);setMirrorError(message(e))}})
    return ()=>{active=false}
  },[revision])
  useEffect(()=>{
    const t=setTimeout(()=>{setQuery(draft.trim());setPage(0)},360)
    return ()=>clearTimeout(t)
  },[draft])
  useEffect(()=>{
    let active=true
    if(view!=='online')return
    setError('');setData(undefined)
    void browse(query,sort,page).then(r=>{if(active){
      setData(r)
      const pending=sessionStorage.nexusSearch
      if(pending && pending===query){delete sessionStorage.nexusSearch;setSelected(r.nodes.find(m=>m.name.toLowerCase()===pending.toLowerCase()))}
    }}).catch(e=>{if(active)setError(message(e))})
    return ()=>{active=false}
  },[query,sort,page,revision,view])
  return <>
    <div className="bar">
      <div className="tools">
        <div className="search"><MagnifyingGlass/><input maxLength={100} placeholder={view==='online'?'在 N 网搜索模组':'搜索当前列表'} aria-label="搜索 Nexus Mods" value={draft} onChange={e=>setDraft(e.target.value)}/></div>
        {view==='online' && <Choice title="排序" aria-label="排序" value={sort} onChange={choice=>{setPage(0);setSort(choice)}}><option value="hot">下载最多</option><option value="updated">最近更新</option><option value="new">最新发布</option></Choice>}
        <button title="刷新目录" className="icon" onClick={()=>setRevision(r=>r+1)}><ArrowsClockwise/></button>
      </div>
      <div className="tools"><button className="outline" onClick={local}>本地模组 · {game.mods.length}</button><button className="primary" disabled={!game.path || !game.loader} onClick={()=>void task('导入 N 网模组',async()=>{
        if(await call<boolean>('import_mod',{id:game.id})){await refresh();local();record('导入本地文件',game.name,'已安装');return '模组已导入'}
      })}><Package/>导入文件</button></div>
    </div>
    <div className="notice"><div className="tabs">{[['online','全部模组 '+(data?.totalCount??'')],['author','作者直下'],['mirror','服务器直下 '+(mirror?.length??'')],['saved','收藏 '+saved.length]].map(([key,label])=><button key={key} className={view===key?'on':''} onClick={()=>{setView(key);setPage(0);setDraft('');setQuery('')}}>{label}</button>)}</div>{view==='online' && <span>第 {page+1} 页{data ? ' / '+Math.max(1,Math.ceil(data.totalCount/20))+' 页':''}</span>}</div>
    <div className="scroll" key={view+page+query+sort}>
      {view==='author'?<AuthorFiles state={state} query={query} local={local}/> :view==='mirror' ? <>
        {!mirror?.length && <div className="empty">{mirrorError || (!desktop?'请使用桌面客户端。':mirror?'服务器还没有发布模组。':'正在读取服务器清单…')}<button className="outline" onClick={()=>{sessionStorage.prefTab='6';go('settings')}}>服务器设置</button></div>}
        {mirror?.filter(a=>matches(a.name+' '+a.id)).map(a=><div className="row" key={a.id}><div className="emblem"><Package/></div><div className="details"><h3>{a.name}<small>{a.version}</small></h3><p>模组 #{a.modId} · 文件 #{a.fileId} · {bytes(a.size)}</p>{a.notes && <p>{a.notes}</p>}</div>
          <button className="primary" disabled={wrongVersion(game,authorFile(a.modId,a.fileId))} onClick={()=>void task('从服务器下载模组',async()=>{
            if(!game.path){go('versions');return}
            if(!game.loader){sessionStorage.profileTab='5';go('profile');return}
            if(!await ask('安装 '+a.name+' 到 '+game.name+'？仅安装可信的模组。'))return
            await call('server_install',{id:game.id,asset:a,server:localStorage.server||''});record(a.name,game.name,'已安装 · 服务器');await refresh();local();return '已安装模组'
          })}>{wrongVersion(game,authorFile(a.modId,a.fileId))?'版本不符':!game.path?'安装游戏':!game.loader?'配置加载器':'下载并安装'}</button></div>)}
        {!!mirror?.length && !mirror.some(a=>matches(a.name+' '+a.id)) && <div className="empty">没有匹配的服务器文件。</div>}
      </> : view==='online' && error ? <div className="empty">{error}<button className="outline" onClick={()=>setRevision(r=>r+1)}>重新加载</button></div> :
        !contents ? <div className="empty"><SpinnerGap className="spin"/>正在读取 Nexus Mods</div> :
        !contents.length ? <div className="empty">{view==='saved'?'暂无匹配的收藏。':'没有找到相关模组，试试英文名称。'}</div> :
        contents.map(m=><button key={m.modId} className="row mod-row nexus-row" onClick={()=>setSelected(m)}>
          <div className="cover nexus-pic"><Package size={25}/>{m.pictureUrl && <img alt="" loading="lazy" referrerPolicy="no-referrer" src={m.pictureUrl} onError={e=>e.currentTarget.hidden=true}/>}</div>
          <div className="details"><h3>{m.name}<small>{m.version}</small></h3><p className="author">{m.author}　·　{m.downloads.toLocaleString('zh-CN')} 次下载　·　{m.endorsements} 人推荐　·　{m.updatedAt?.slice(0,10)}</p><p>{m.summary}</p></div>
          <span className="view-file">查看详情　›</span>
        </button>)}
      {view==='online' && data && data.totalCount>20 && <div className="paging">
        <button className="outline" disabled={!page} onClick={()=>setPage(page-1)}>上一页</button>
        {page+1} / {Math.ceil(data.totalCount/20)}
        <button className="outline" disabled={(page+1)*20>=data.totalCount} onClick={()=>setPage(page+1)}>下一页</button>
      </div>}
    </div>
    {selected && <ModDetail mod={selected} state={state} close={()=>setSelected(undefined)} local={local}/>}
  </>
}
