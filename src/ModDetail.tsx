import { Choice } from './Choice'
import { ask } from './Confirm'
import { authorFile, fetchAuthorFile, wrongVersion } from './AuthorFiles'
import { useEffect, useState } from 'react'
import { bytes, call, desktop, message } from './api'
import { Dialog } from './Panels'
import { record } from './Preferences'
import type { Actions } from './main'
import type { Mod } from './Nexus'
import { ArrowLeft, ArrowSquareOut, DownloadSimple, Package, SpinnerGap } from './icons'
import { getFeed, type Asset } from './Server'
import './detail.css'

type FileEntry={fileId:number;name:string;sizeInBytes:string|null;category:string;version:string;description:string;date:number;totalDownloads:number}
type Info={mod:{description:string;endorsements:number;createdAt:string;modCategory:{name:string};modRequirements?:{nexusRequirements?:{nodes:{gameId:string;modId:string;modName:string;notes:string;externalRequirement:boolean}[]}}};modFiles:FileEntry[]}
type Post={author:string;body:string;time:string}
const entities=(s:string)=>s.replace(/&amp;/g,'&').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#0?39;/g,"'").replace(/&nbsp;/g,' ')
function clean(s:string){
  return entities((s||'').replace(/\s*<br\s*\/?>/gi,'\n').replace(/\[img[^\]]*\][\s\S]*?\[\/img\]/gi,'')
    .replace(/\[url=([^\]]+)\]([\s\S]*?)\[\/url\]/gi,'$2 ($1)').replace(/\[\*\]/g,'• ')
    .replace(/\[\/?(?:b|s|i|u|list|size|url|left|right|center|font|color|spoiler|quote|code|youtube|align|\*)(?:=[^\]]*)?\]/gi,'')
    .replace(/<[^>]{1,500}>/g,'').replace(/\n[ \t]*\n(?:[ \t]*\n)+/g,'\n\n').trim())
}
function safeImage(s:string){
  try{const u=new URL(entities(s.trim()));return u.protocol==='https:' && !u.username && !u.password && /^(staticdelivery\.nexusmods\.com|images\.nexusmods\.com|i\.postimg\.cc|i\.imgur\.com|github\.com|[\w-]+\.githubusercontent\.com)$/.test(u.hostname)?u.href:''}catch{return ''}
}
function community(html:string,id:number){
  // 只从惰性模板读取纯文本和允许的图片地址，不挂载第三方页面元素。
  const template=document.createElement('template')
  template.innerHTML=html
  const doc=template.content
  const pictures=Array.from(doc.querySelectorAll('a[href],img[src]')).map(el=>safeImage(el.getAttribute('href')||el.getAttribute('src')||'')).filter(u=>u.includes('/8391/images/'+id+'/'))
  const posts=Array.from(doc.querySelectorAll('.comment-content,.comment-body,.comment-message,[data-comment-body]')).slice(0,50).map(node=>{
    const parent=node.closest('li,article,.comment,.comment-wrapper')
    return {body:node.textContent?.trim()||'',author:parent?.querySelector('.user-name,.author,.username,a[href*="/users/"]')?.textContent?.trim()||'Nexus Mods',time:parent?.querySelector('time,.date')?.textContent?.trim()||''}
  }).filter(p=>p.body)
  return {pictures,posts}
}
async function detail(id:number):Promise<Info>{
  if(desktop)return call('nexus_detail',{modId:id})
  const query='{mod(gameId:8391,modId:'+id+'){description endorsements createdAt modCategory{name} modRequirements{nexusRequirements(count:60){nodes{gameId modId modName notes externalRequirement}}}} modFiles(gameId:8391,modId:'+id+'){fileId category name version sizeInBytes description date totalDownloads}}'
  const res=await fetch('https://api.nexusmods.com/v2/graphql',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({query})})
  const r=await res.json()
  if(!r.data?.mod)throw Error('暂时无法读取模组介绍。')
  return r.data
}
export function ModDetail({mod:m,state,close,local}:{mod:Mod;state:Actions;close:()=>void;local:()=>void}){
  const {game,task,refresh,go}=state
  const [tab,pick]=useState(0),[info,setInfo]=useState<Info>(),[error,setError]=useState(''),[revision,retry]=useState(0)
  const [posts,setPosts]=useState<Post[]>(),[gallery,setGallery]=useState<string[]>(),[zoom,setZoom]=useState<number>()
  const [connected,connect]=useState(false),[liked,like]=useState(false),[assets,setAssets]=useState<Asset[]>([])
  const [old,history]=useState(false)
  const modId=m.modId
  const bookmarks=():number[]=>JSON.parse(localStorage.bookmarks||'[]')
  const [saved,save]=useState(bookmarks().includes(modId))
  function bookmark(){
    const favorites:Mod[]=JSON.parse(localStorage.savedNexus||'[]')
    localStorage.savedNexus=JSON.stringify(saved?favorites.filter(n=>n.modId!==modId):[m,...favorites.filter(n=>n.modId!==modId)])
    localStorage.bookmarks=JSON.stringify(saved?bookmarks().filter(n=>n!==modId):[modId,...bookmarks()]);save(!saved)
  }
  useEffect(()=>{
    let active=true
    setError('')
    void detail(modId).then(v=>{if(active)setInfo(v)}).catch(e=>{if(active)setError(message(e))})
    if(desktop){
      void call<boolean>('nexus_credentials').then(v=>{if(active)connect(v)}).catch(()=>{})
      void getFeed().then(feed=>{if(active)setAssets(feed.assets.filter(a=>a.kind==='mod' && a.modId===modId))}).catch(()=>{})
    }
    return ()=>{active=false}
  },[modId,revision])
  useEffect(()=>{
    if(tab!==1 && tab!==3 || tab===1 && gallery || tab===3 && posts)return
    let active=true
    const apply=(html:string)=>{
      if(!active)return
      const d=community(html,modId)
      if(tab===1)setGallery(d.pictures);else setPosts(d.posts)
    }
    if(desktop)void call<string>('nexus_community',{modId,tab:tab===1?'images':'posts',openTab:false}).then(apply).catch(()=>apply(''))
    else apply('')
    return ()=>{active=false}
  },[tab,modId])
  const pictures=[...new Set([m.pictureUrl||'',...Array.from((info?.mod.description||'').matchAll(/\[img[^\]]*\](.*?)\[\/img\]/gi),x=>x[1]),...gallery??[]].map(safeImage).filter(Boolean))].slice(0,80)
  function open(tab:string){
    if(!desktop){window.open('https://www.nexusmods.com/scavprototype/mods/'+modId+'?tab='+tab,'_blank','noopener');return}
    void task('打开 Nexus Mods',async()=>{
      if(tab==='posts'||tab==='images')await call('nexus_community',{modId,tab,openTab:true})
      else await call('nexus_page',{modId,files:tab==='files'})
    })
  }
  function login(){sessionStorage.prefTab='3';go('settings')}
  const upstream=(f:FileEntry)=>authorFile(modId,f.fileId)
  const incompatible=(f:FileEntry)=>wrongVersion(game,upstream(f))
  const [denied,setDenied]=useState<number[]>([])
  async function install(f:FileEntry,asset?:Asset){
    if(!game.path){go('versions');return}
    if(!game.loader){sessionStorage.profileTab='5';go('profile');return}
    if(incompatible(f))return
    const release=upstream(f)
    if(!asset && release){await fetchAuthorFile(state,release,false,local);return}
    if(!asset && (!connected || denied.includes(f.fileId))){open('files');return}
    if(!await ask(f.name+' '+f.version+'\n目标版本　'+game.name+'\n来源　'+(asset?'分发服务器':'Nexus Mods')+'\n请确认作者、依赖和适用版本。','安装模组','下载安装'))return
    void task('下载并安装模组',async()=>{
      try{
        if(asset)await call('server_install',{id:game.id,asset,server:localStorage.server||''})
        else await call('nexus_install',{id:game.id,modId,file:f.fileId})
        record(m.name,game.name,asset?'已安装 · 服务器':'已安装 · Nexus Mods')
      }catch(e){
        record(m.name,game.name,'安装失败')
        if(!asset && message(e).includes('直下权限')){
          setDenied(ids=>[...ids,f.fileId])
          return '账号没有此文件的直下权限。可从 N 网文件页下载，再用「导入文件」安装。'
        }
        throw e
      }
      await refresh();local();return '已安装到'+game.name
    })
  }
  const rank=(f:FileEntry)=>incompatible(f)?2:upstream(f)?0:1
  const files=(info?.modFiles||[]).filter(f=>!['ARCHIVED','REMOVED'].includes(f.category)).sort((a,b)=>rank(a)-rank(b)||b.date-a.date)
  const current=files.filter(f=>f.category!=='OLD_VERSION')
  const reqs=info?.mod.modRequirements?.nexusRequirements?.nodes||[]
  return <div className="mod-full" data-back="mod">
    <div className="bar"><button className="link mod-back" onClick={close}><ArrowLeft/>返回模组中心</button>
      <div className="tools"><button className="outline" onClick={bookmark}>{saved?'已收藏':'收藏'}</button>
        <button className="outline" disabled={liked} onClick={async()=>{
          if(!connected){login();return}
          if(await ask('用自己的 Nexus Mods 账号推荐「'+m.name+'」？'))void task('提交推荐',async()=>{await call('nexus_endorse',{modId});like(true);return '已推荐此模组。'})
        }}>{liked?'已推荐':'推荐'} · {((info?.mod.endorsements??m.endorsements)+(liked?1:0)).toLocaleString()}</button>
        <button className="primary" onClick={()=>pick(2)}><DownloadSimple/>下载文件</button></div></div>
    <div className="scroll mod-scroll" key={tab}>
      <div className="detail-head">
        <button className="feature-image" onClick={()=>pictures.length && setZoom(0)}><Package/>{pictures[0] && <img src={pictures[0]} alt={m.name} referrerPolicy="no-referrer" onError={e=>e.currentTarget.hidden=true}/>}</button>
        <div><small>NEXUS MODS　/　{info?.mod.modCategory?.name||'未知伤亡'}</small><h2>{m.name}</h2>
          <p>{m.author}　·　{m.version}　·　{m.downloads.toLocaleString()} 次下载</p>
          <p>更新于 {m.updatedAt?.slice(0,10)}　<button className="link" onClick={()=>open('description')}>原始页面 <ArrowSquareOut/></button></p></div>
      </div>
      <div className="tabs detail-tabs">{['介绍','图片 '+pictures.length,'文件 '+current.length,'评论','依赖 '+reqs.length].map((t,i)=><button key={i} className={tab===i?'on':''} onClick={()=>pick(i)}>{t}</button>)}</div>
      {error && <p className="error">{error} <button className="link" onClick={()=>retry(n=>n+1)}>重试</button></p>}
      {!info && !error && <p><SpinnerGap className="spin"/> 正在读取作者资料…</p>}
      {tab===0 && <><div className="summary">{clean(m.summary)}</div>
        {pictures.length>1 && <div className="filmstrip">{pictures.slice(1,5).map((src,i)=><button key={src} onClick={()=>setZoom(i+1)}><img src={src} alt={'预览 '+(i+1)} loading="lazy" referrerPolicy="no-referrer" onError={e=>e.currentTarget.parentElement!.hidden=true}/></button>)}</div>}
        <div className="mod-text">{clean(info?.mod.description||'')}</div></>}
      {tab===1 && <><div className="gallery">{pictures.map((src,i)=><button key={src} onClick={()=>setZoom(i)}><img loading="lazy" src={src} alt={'图片 '+(i+1)} referrerPolicy="no-referrer" onError={e=>e.currentTarget.alt='原图暂时不可用'}/></button>)}</div><p>来自模组封面、作者介绍和可读取的图集。</p><button className="link" onClick={()=>open('images')}>查看 N 网完整图集 <ArrowSquareOut/></button></>}
      {tab===2 && <>
        <div className="bar"><div className="tools"><p>安装到</p><Choice aria-label="选择安装版本" value={game.id} onChange={choice=>state.choose(choice)}>{state.games.map(g=><option key={g.id} value={g.id}>{g.name} · {g.loader || '待配置加载器'}</option>)}</Choice></div><button className="link" onClick={()=>open('files')}>N 网文件页 <ArrowSquareOut/></button></div>
        {files.length>current.length && <button className="link" onClick={()=>history(!old)}>{old?'收起旧版本':'显示 '+(files.length-current.length)+' 个旧版本'}</button>}
        {(old?files:current).map(f=>{
          const asset=assets.find(a=>a.fileId===f.fileId)
          const release=upstream(f)
          return <div className="setting" key={f.fileId}><div><h3>{f.name} · {f.version}</h3><p>文件 #{f.fileId}　{new Date(f.date*1000).toLocaleDateString()}　{Number(f.sizeInBytes)>0?bytes(Number(f.sizeInBytes)):''}　{f.totalDownloads.toLocaleString()} 次下载</p><p>{clean(f.description)}</p>{release && <p className="author-source">作者 GitHub · {release.note}</p>}</div>
            <div className="tools wrap">
              {release && <button className="outline" onClick={()=>void fetchAuthorFile(state,release,true,local)}>仅下载</button>}
              <button className={asset||upstream(f)?'primary':'outline'} disabled={incompatible(f)} title={upstream(f)?'可使用作者 GitHub 发行文件':undefined} onClick={()=>void install(f,asset)}>{incompatible(f)?'版本不符':!game.path?'安装游戏':!game.loader?'配置加载器':asset?'服务器下载':upstream(f)?'下载安装':connected&&!denied.includes(f.fileId)?'账号直下':'N 网文件页'}</button>
            </div></div>})}
        {info && !files.length && <p>作者暂未提供可下载文件。</p>}</>}
      {tab===3 && <><div className="bar"><h3>社区评论</h3><button className="outline" onClick={()=>open('posts')}>查看全部与发表评论 <ArrowSquareOut/></button></div>
        {!posts?<p>正在读取公开评论…</p>:posts.length?posts.map((p,i)=><div className="setting" key={i}><div><h3>{p.author}　{p.time}</h3><p className="mod-text">{p.body}</p></div></div>):<p>本次没有读到公开评论。N 网可能需要登录或网页验证，可在官方评论页查看和回复。</p>}</>}
      {tab===4 && <>{reqs.length?reqs.map((r,i)=><div className="setting" key={i}><div><h3>{r.modName}</h3><p>{r.notes}</p></div>{!r.externalRequirement && Number(r.gameId)===8391 && <button className="outline" onClick={()=>void state.task('打开依赖',async()=>{await call('nexus_page',{modId:Number(r.modId),files:false})})}>查看依赖</button>}</div>):info && <p>作者未在此栏列出依赖，请同时核对介绍中的安装说明。</p>}</>}
    </div>
    {zoom!==undefined && <Dialog title={'图片 '+(zoom+1)+' / '+pictures.length} close={()=>setZoom(undefined)}><img className="zoom" referrerPolicy="no-referrer" src={pictures[zoom]} alt="模组原图"/><div className="paging"><button className="outline" disabled={!zoom} onClick={()=>setZoom(zoom-1)}>上一张</button><button className="outline" disabled={zoom>=pictures.length-1} onClick={()=>setZoom(zoom+1)}>下一张</button></div></Dialog>}
  </div>
}
