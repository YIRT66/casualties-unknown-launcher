import {useEffect,useState} from 'react'
import {Dialog} from './Panels'
import {type Actions} from './main'
import {ask} from './Confirm'
import {officialIcon,historical} from './VersionsExtra'
import {applySetup,NotesDialog,pendingSetup,plain,releaseInfo,SetupDialog,SetupFields,type Notes,type Setup} from './InstallPlan'
import {getFeed,type Asset} from './Server'
import {type Game,call,bytes,desktop,message,versionText} from './api'
import {ArrowSquareOut,ArrowsClockwise,Archive,Check,DownloadSimple,FolderOpen,Link,Plus,X} from './icons'
import {record} from './Preferences'
import {PackImport} from './PackPanel'

type Request={name:string;url?:string;asset?:Asset}
type Result={name:string;id?:string;error?:string;meta?:Notes}
const tabs=['游戏版本','历史构建','服务器版本库','独立下载']
const labels=['1.0.2','1.0.1','1.0','','7.0.1','7.0','6.1','6.0','6.0']
const historyPlan=(manifest:string):Setup=>JSON.parse(localStorage.getItem('history-plan-'+manifest)||'null')||plain
export function Versions(state:Actions){
  const {game,games,task,go,choose,refresh,action}=state
  const [view,select]=useState(0),[settings,setup]=useState<Game>(),[notes,read]=useState<Notes>()
  const [assets,list]=useState<Asset[]>([]),[error,fail]=useState(''),[revision,retry]=useState(0)
  const [selected,pick]=useState<string[]>([])
  const [requests,queue]=useState<Request[]>([]),[mode,setMode]=useState<'url'|'server'|'zip'>()
  const [history,show]=useState<number>(),[plan,set]=useState(plain)
  const [results,report]=useState<Result[]>()
  const versions=assets.filter(a=>selected.includes(a.id))
  useEffect(()=>{
    if(view!==2)return
    let active=true
    fail('')
    if(!desktop){fail('请在桌面启动器中连接分发服务器。');return}
    void getFeed(revision>0).then(f=>{
      if(!active)return
      const items=f.assets.filter(a=>a.kind==='game');list(items);pick(p=>p.filter(id=>items.some(a=>a.id===id)))
      if(!items.length)fail('服务器暂未发布游戏版本。')
    }).catch(e=>{if(active)fail(message(e))})
    return ()=>{active=false}
  },[view,revision])
  function folder(){
    void task('添加本地版本',async()=>{
      const id=await call<string|null>('add_game',{mode:'folder',name:'',url:null})
      if(!id)return
      const g=(await refresh()).find(v=>v.id===id);choose(id)
      if(g)setup(g)
    })
  }
  function start(source:'url'|'server'|'zip',items:Asset[]=[]){
    set(plain);setMode(source)
    queue(source==='server'?items.map(a=>({name:a.id,asset:a})):[{name:'',url:''}])
  }
  function run(){
    const batch=requests.map(r=>({...r,name:r.name.trim(),url:r.url?.trim()}))
    setMode(undefined)
    void task(mode==='zip'?'导入游戏压缩包':'下载并配置 '+batch.length+' 个版本',async()=>{
      let rows:Result[]=[]
      if(mode==='zip'){
        const id=await call<string|null>('add_game',{mode:'zip',name:batch[0].name,url:null})
        if(!id)return
        rows=[{id,name:batch[0].name}]
      }else rows=await call<Result[]>('batch_download',{requests:batch,server:localStorage.server||''})
      if(!rows.length)return
      await refresh()
      for(const r of rows){
        if(r.id){
          if(r.meta)localStorage.setItem('release-'+r.id,JSON.stringify({...r.meta,name:r.name}))
          r.error=await applySetup(r.id,plan,state)
        }
        record(r.name,'版本下载',r.error||'已安装')
      }
      await refresh()
      const first=rows.find(r=>r.id)
      if(first?.id)choose(first.id)
      pick([]);select(0)
      if(rows.length>1||rows.some(r=>r.error))report(rows)
      else return '游戏版本已准备好。'
    })
  }
  const [edition,date,manifest]=historical[history??0]
  const app=edition==='试玩版'?'4576510':'4576490'
  const depot=edition==='试玩版'?'4576511':'4576491'
  const cmd='download_depot '+app+' '+depot+' '+manifest
  async function importDepot(){
    if(!await ask('请确认 Steam 已显示 Depot download complete，且当前下载清单为 '+manifest+'。同一分支的下载会复用 Steam 暂存目录。','确认历史构建','导入此版本'))return
    show(undefined)
    void task('导入历史版本',async()=>{
      const id=await call<string|null>('add_game',{mode:'depot',name:app,url:manifest})
      if(!id)return
      const name=edition+' · '+date+' · '+manifest.slice(-4)
      localStorage.setItem('release-'+id,JSON.stringify({name,date,version:labels[history??0],appId:app}))
      localStorage.setItem('profile-'+id,JSON.stringify({alias:name}))
      localStorage.removeItem('history-plan-'+manifest)
      await refresh();choose(id)
      const warning=await applySetup(id,plan,state)
      record(name,'历史构建',warning||'已导入');select(0)
      return warning||'历史版本已添加，可在首页切换。'
    })
  }
  const names=requests.map(r=>r.name.trim().toLowerCase())
  return <>
    <div className="heading"><h2>版本下载</h2><div className="tools">
      <button className="icon" title="重新检测" onClick={()=>void task('正在检测',async()=>{await refresh();retry(n=>n+1);return '已刷新游戏目录'})}><ArrowsClockwise/></button>
      <PackImport {...state}/><button className="primary" onClick={folder}><Plus/>添加本地版本</button>
    </div></div>
    <div className="tabs version-tabs">{tabs.map((t,i)=><button key={t} className={view===i?'on':''} aria-pressed={view===i} onClick={()=>select(i)}>{t}{i===0?' · '+games.filter(g=>g.path).length:i===1?' · '+historical.length:''}</button>)}</div>
    <div className="scroll cu-transition" key={view}>
      {view===0&&<>
        {games.map(g=><div className={'row version-row'+(game.id===g.id?' chosen':'')} key={g.id}>
          <img className="game-tile" src={officialIcon(g.id)} alt=""/>
          <div className="details"><h3>{releaseInfo(g).name}{g.loader&&<small>{g.loader}</small>}</h3><p title={g.path||''}>{g.path?(g.build?versionText(g):releaseInfo(g).version||'本地版本')+'  ·  '+g.path:g.id==='4576490'?'使用已购买游戏的 Steam 账号安装':'免费试玩 · 通过 Steam 安装'}</p>
            {!g.path&&g.progress!==null&&<progress max="100" value={g.progress}/>}</div>
          <div className="tools">
            <button className="outline notes-button" onClick={()=>read(releaseInfo(g))}>更新日志</button>
            {g.path?<><button className={pendingSetup(g.id)?'primary':'outline'} onClick={()=>setup(g)}>{pendingSetup(g.id)?'完成配置':'快捷配置'}</button>
              <button className="outline" onClick={()=>{choose(g.id);go('profile')}}>版本设置</button>
              <button className="icon" title="打开游戏目录" onClick={()=>action('folder',g)}><FolderOpen/></button>
              <button className={game.id===g.id?'selected':'outline'} onClick={()=>{choose(g.id);go('home')}}>{game.id===g.id&&<Check/>}{game.id===g.id?'当前版本':'切换版本'}</button></>:<>
                <button className="icon" title="查看 Steam 商店" onClick={()=>action('store',g)}><ArrowSquareOut/></button>
                <button className="primary" disabled={g.progress!==null} onClick={()=>setup(g)}><DownloadSimple/>{g.progress!==null?g.progress+'%':'Steam 安装'}</button></>}
          </div>
        </div>)}
        <div className="inline-actions"><button className="outline" onClick={()=>start('url')}><Link/>批量下载</button><button className="outline" onClick={()=>start('zip')}><Archive/>导入游戏 ZIP</button></div>
      </>}
      {view===1&&<>
        <p className="source-info">每次导入都会保留为独立版本。请在下载下一份相同分支的构建前完成导入。</p>
        {historical.map(([name,date,id],i)=><div key={id} className="row version-row">
          <img className="game-tile" src={officialIcon(name==='正式版'?'4576490':'4576510')} alt=""/>
          <div className="details"><h3>{name} {labels[i]} <small>{date}</small></h3><p>Steam 清单 · {id}</p></div>
          <button className="outline" onClick={()=>read({name:name+' '+labels[i],date,version:id})}>更新日志</button>
          <button className="primary" onClick={()=>{set(historyPlan(id));show(i)}}><DownloadSimple/>{localStorage.getItem('history-plan-'+id)?'继续导入':'下载与配置'}</button>
        </div>)}
      </>}
      {view===2&&<>
        <div className="bar batch-bar"><p className="subtle">已选 {versions.length} 个版本 · {bytes(versions.reduce((n,a)=>n+a.size,0))}</p>
          <div className="tools"><button className="outline" onClick={()=>pick(selected.length?[]:assets.slice(0,24).map(a=>a.id))}>{selected.length?'取消选择':'全选'}</button>
            <button className="primary" disabled={!versions.length} onClick={()=>start('server',versions)}>批量下载</button></div></div>
        {error?<div className="empty">{error}<div className="tools"><button className="outline" onClick={()=>retry(n=>n+1)}>重试</button><button className="outline" onClick={()=>{sessionStorage.prefTab='6';go('settings')}}>服务器设置</button></div></div>:!assets.length&&<div className="empty">正在加载服务器版本…</div>}
        {assets.map(a=><div key={a.id} className="row version-row">
          <button aria-label={'选择 '+a.name} role="checkbox" aria-checked={selected.includes(a.id)} className="choice-box" disabled={!selected.includes(a.id)&&selected.length>=24} onClick={()=>pick(selected.includes(a.id)?selected.filter(n=>n!==a.id):[...selected,a.id])}>{selected.includes(a.id)&&<Check/>}</button>
          <img className="game-tile" src="/mark.png" alt=""/><div className="details"><h3>{a.name}</h3><p>{a.version}　·　{bytes(a.size)}</p></div>
          <button className="outline" onClick={()=>read(a)}>更新日志</button><button className="primary" onClick={()=>start('server',[a])}>下载与配置</button>
        </div>)}
      </>}
      {view===3&&<>
        <div className="row version-row"><img className="game-tile" src="/mark.png" alt=""/><div className="details"><h3>独立游戏版本</h3><p>支持多个 HTTPS 直链或本地 ZIP，安装到独立目录。</p></div><button className="outline" onClick={()=>start('zip')}><Archive/>导入 ZIP</button><button className="primary" onClick={()=>start('url')}><Link/>从链接下载</button></div>
        <div className="row version-row"><img className="game-tile" src="/steam-demo.jpg" alt=""/><div className="details"><h3>独立试玩版 5.1</h3><p>Orsoniks · itch.io · 下载后使用 ZIP 导入。</p></div>
          <button className="outline" onClick={()=>void task('打开作者发布页',async()=>{await call('official_demo')})}>获取旧版 <ArrowSquareOut/></button></div>
      </>}
    </div>
    {settings&&<SetupDialog state={state} game={settings} close={()=>setup(undefined)}/>}
    {notes&&<NotesDialog info={notes} close={()=>read(undefined)}/>}
    {history!==undefined&&<Dialog title={edition+' · '+date} close={()=>show(undefined)}>
      <div className="install-form">
        <p>使用自己的 Steam 账号。在控制台粘贴命令并回车，等待下载完成后点击下方的「检测并导入」。</p>
        <div className="prep-summary" style={{userSelect:'text'}}>{cmd}</div>
        <SetupFields plan={plan} set={set} appId={app}/>
        <div className="buttons"><button className="outline" onClick={()=>void importDepot()}>检测并导入</button><button className="primary" onClick={()=>void task('准备 Steam 下载',async()=>{
          await navigator.clipboard.writeText(cmd);await call('steam_console')
          localStorage.setItem('history-plan-'+manifest,JSON.stringify(plan));record(edition+' '+date,'历史构建','已复制下载命令')
          show(undefined);return '在 Steam 控制台粘贴命令并回车，下载完成后返回此处导入。'
        })}>复制命令并打开</button></div>
      </div>
    </Dialog>}
    {mode&&<Dialog title={mode==='zip'?'导入游戏压缩包':'下载与配置'} close={()=>setMode(undefined)}>
      <div className="install-form">
        <p className="source-info">{mode==='url'?'每行填写一个版本名称与 HTTPS 游戏 ZIP 地址。':'确认版本名称，安装时为每个版本新建同名文件夹。'}</p>
        {requests.map((r,i)=><div key={i} className="line-fields">
          <input maxLength={40} aria-label={'版本名称 '+(i+1)} placeholder="版本名称" value={r.name} onChange={e=>queue(requests.map((q,j)=>j===i?{...q,name:e.target.value}:q))}/>
          {mode==='url'&&<input aria-label={'游戏链接 '+(i+1)} placeholder="https://…" value={r.url} onChange={e=>queue(requests.map((q,j)=>j===i?{...q,url:e.target.value}:q))}/>}
          {r.asset&&<span className="subtle">{r.asset.name} · {bytes(r.asset.size)}</span>}
          {requests.length>1&&<button className="icon" title="移除这一项" onClick={()=>queue(requests.filter((_,j)=>j!==i))}><X/></button>}
        </div>)}
        {mode==='url'&&requests.length<24&&<button className="link" onClick={()=>queue([...requests,{name:'',url:''}])}><Plus/>再添加一个版本</button>}
        <SetupFields plan={plan} set={set}/>
        <p>仅安装有权使用的可信游戏包。{requests.length>1?'本次配置将应用到所有选中版本。':''}</p>
        {new Set(names).size!==names.length&&<p className="error">请为每个版本填写不同名称。</p>}
        <div className="buttons"><button className="outline" onClick={()=>setMode(undefined)}>取消</button><button className="primary" disabled={names.some(n=>!n)||new Set(names).size!==names.length||mode==='url'&&requests.some(r=>!r.url?.trim().startsWith('https://'))} onClick={run}>{mode==='zip'?'选择文件':'下载 '+requests.length+' 个版本'}</button></div>
      </div>
    </Dialog>}
    {results&&<Dialog title="安装结果" close={()=>report(undefined)}><div className="notes-sheet">{results.map(r=><article key={r.name}><h3>{r.name}</h3><p>{r.error||'安装完成'}</p></article>)}</div><div className="buttons"><button className="primary" onClick={()=>report(undefined)}>完成</button></div></Dialog>}
  </>
}
