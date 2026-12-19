import { Choice } from './Choice'
import { useState, useEffect, useRef, type ReactNode } from 'react'
import type { Actions } from './main'
import { type Pack, type Page, bytes, call, loaderId, message, nice, versionText, desktop } from './api'
import { ArrowSquareOut, ArrowsClockwise, Check, CloudArrowDown, Cube, Desktop, DownloadSimple, FolderOpen, MagnifyingGlass, Package, Plus, PuzzlePiece, SpinnerGap, SteamLogo, X, Link, Archive, HardDrives } from './icons'
import './panels.css'
import { Profile, Settings, record } from './Preferences'
import { Nexus } from './Nexus'
import { VersionsExtra, officialIcon } from './VersionsExtra'

export function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const el = ref.current!
    el.showModal()
    return () => el.close()
  }, [])
  return <dialog ref={ref} onCancel={close} aria-label={title} onClick={event => { if (event.target === ref.current) close() }}>
    <section>
      <div className="heading"><h3>{title}</h3><button className="icon" aria-label="关闭对话框" onClick={close}><X/></button></div>
      {children}
    </section>
  </dialog>
}

function Versions({game, games, task, go, choose, action, refresh}: Actions) {
  const [mode, setMode] = useState<'zip'|'url'>()
  const [name, setName] = useState('')
  const [url, setUrl] = useState('')
  function add(type: 'zip'|'url'|'folder') {
    setMode(undefined)
    void task(type === 'url' ? '正在下载游戏' : '添加游戏版本', async () => {
      const id = await call<string|null>('add_game', {mode: type, name: name.trim(), url: url.trim() || null})
      if (id) {
        await refresh()
        choose(id)
        if(type!=='folder') record(name,'独立版本','已安装')
        setName(''); setUrl('')
        return '已切换到添加的游戏版本'
      }
    })
  }
  return <>
    <div className="heading"><h2>版本下载</h2><div className="tools">
      <button className="outline" onClick={() => void task('正在检测', async () => {await refresh(); return '已刷新游戏目录'})}><ArrowsClockwise/>重新检测</button>
      <button className="primary" onClick={() => add('folder')}><Plus weight="bold"/>添加本地版本</button>
    </div></div>
    <div className="scroll">
      {games.map(g => <div className={'row version-row' + (game.id === g.id ? ' chosen' : '')} key={g.id}>
        <img className="game-tile" src={officialIcon(g.id)} alt=""/>
        <div className="details">
          <h3>{g.name}{g.loader && <small>{g.loader}</small>}</h3>
          <p title={g.path || ''}>{g.path ? versionText(g) + '  ·  ' + g.path : g.id === '4576490' ? '安装或更新需要 Steam 账号拥有该游戏' : '免费试玩，由 Steam 客户端下载'}</p>
          {!g.path && g.progress !== null && <progress max="100" value={g.progress}/>}
        </div>
        {g.path ? <>
          <button className="outline" onClick={()=>{choose(g.id);go("profile")}}>版本设置</button><button className="icon" title="打开游戏目录" onClick={() => action('folder',g)}><FolderOpen/></button>
          <button className={game.id === g.id ? 'selected' : 'outline'} onClick={() => {choose(g.id); go('home')}}>
            {game.id === g.id && <Check weight="bold"/>}{game.id === g.id ? '当前版本' : '切换版本'}
          </button>
        </> : <>
          <button className="icon" title="查看 Steam 商店" onClick={() => action('store',g)}><ArrowSquareOut/></button>
          <button className="outline" disabled={g.progress !== null} onClick={() => action('install',g)}><DownloadSimple/>{g.progress !== null ? g.progress + '%' : 'Steam 安装'}</button>
        </>}
      </div>)}
      <VersionsExtra task={task} refresh={refresh} choose={choose} go={go}/>
      <h3 className="section-title">独立版本</h3>
      <div className="row source">
        <img className="game-tile" src="/mark.png" alt=""/>
        <div className="details"><h3>游戏压缩包</h3><p>每个版本使用独立目录，保留已有文件。</p></div>
        <button className="outline" onClick={() => setMode('zip')}><Archive/>导入 ZIP</button>
        <button className="outline" onClick={() => setMode('url')}><Link/>从链接下载</button>
      </div>
    </div>
    {mode && <Dialog title={mode === 'zip' ? '导入游戏压缩包' : '下载独立版本'} close={() => setMode(undefined)}>
      <form onSubmit={e => {e.preventDefault(); add(mode)}}>
        <label>版本名称<input required value={name} maxLength={55} onChange={e => setName(e.target.value)} placeholder="例如 试玩版 5.1" autoFocus/></label>
        {mode === 'url' && <label>游戏 ZIP 直链<input type="url" required pattern="https://.+" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://"/></label>}
        <p>请选择可信、有权使用的游戏包。接下来会让你选择安装位置，解压后不会自动运行。</p>
        <div className="buttons"><button type="button" className="outline" onClick={() => setMode(undefined)}>取消</button><button type="submit" className="primary">{mode === 'zip' ? '选择文件' : '选择安装位置'}</button></div>
      </form>
    </Dialog>}
  </>
}

let catalogCache: Pack[] | undefined
async function getCatalog() {
  if (desktop) return call<Pack[]>('catalog')
  // 浏览器预览只有公开目录的读取权限。所有安装操作必须通过桌面端。
  const response = await fetch('https://thunderstore.io/c/casualties-unknown/api/v1/package/')
  if (!response.ok) throw Error('无法加载 Thunderstore 目录。')
  type Remote = {name:string; owner:string; full_name:string; is_deprecated:boolean; has_nsfw_content:boolean; categories:string[]; versions:{version_number:string; downloads:number; description:string; dependencies:string[]; file_size:number}[]}
  const list: Remote[] = await response.json()
  return list.filter(p => !p.is_deprecated && !p.has_nsfw_content && !['r2modman','GaleModManager'].includes(p.name) && p.versions.length).map(p => ({
    id:p.full_name, name:p.name, owner:p.owner, version:p.versions[0].version_number,
    description:p.versions[0].description, bytes:p.versions[0].file_size, dependencies:p.versions[0].dependencies, categories:p.categories,
    downloads:p.versions.reduce((sum,v) => sum + v.downloads,0)
  })).sort((a,b) => b.downloads-a.downloads)
}
function Mods(state: Actions) {
  const {game, games, choose, go, action, task, refresh} = state
  const [source,setSource] = useState(sessionStorage.nexusSearch ? 'nexus' : localStorage.source || 'nexus')
  function localSettings(){sessionStorage.profileTab='3';go('profile')}
  const [packs, setPacks] = useState<Pack[]>(catalogCache ?? [])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState<{pack:Pack; items:Pack[]}>()
  const [category, setCategory] = useState('')
  const selected = game.id
  async function reload() {
    setLoading(true); setError('')
    try { catalogCache = await getCatalog(); setPacks(catalogCache) }
    catch (e) {setError(message(e))}
    finally {setLoading(false)}
  }
  useEffect(() => { if (source === 'thunder' && !catalogCache) void reload() }, [source])
  function review(pack: Pack) {
    if (!game.path) {go('versions'); return}
    void task('正在检查依赖', async () => {
      const items = await call<Pack[]>('preview', {id:selected,package:pack.id})
      setPlan({pack, items})
    })
  }
  function install() {
    if (!plan) return
    setPlan(undefined)
    void task('正在下载并安装', async () => {
      await call('install', {id:selected,package:plan.pack.id,approved:plan.items.map(p => p.id+'-'+p.version)})
      record(plan.pack.name,game.name,'已安装 · Thunderstore'); await refresh(); setQuery(''); localSettings()
      return '已安装到' + game.name + '，下次启动游戏时生效。'
    })
  }
  const filter = (s: string) => nice(s).toLowerCase().includes(nice(query.toLowerCase().trim()))
  const visible = packs.filter(p => (p.id !== loaderId || !game.loader) && filter(p.name+' '+p.owner+' '+p.description) && (!category || p.categories.includes(category)))

  return <>
    <div className="heading"><h2>模组中心</h2>
      <div className="tools"><Choice aria-label="下载源" value={source} onChange={choice=>{setSource(choice);setQuery("")}}><option value="nexus">Nexus Mods</option><option value="thunder">Thunderstore</option></Choice><Choice aria-label="模组安装版本" value={selected} onChange={choice=> choose(choice)}>{games.map(g => <option key={g.id} value={g.id}>{g.name}{g.loader ? ' · '+g.loader : ''}</option>)}</Choice></div>
    </div>
    {source==="nexus" ? <Nexus state={state} local={localSettings}/> : <>
    <div className="bar">
      <button className="outline" onClick={localSettings}><PuzzlePiece/>版本模组设置</button>
      <div className="tools">
        <div className="search"><MagnifyingGlass/><input value={query} placeholder="搜索模组或作者" aria-label="搜索模组" onChange={e=>setQuery(e.target.value)}/></div>          <Choice aria-label="模组分类" value={category} onChange={choice=> setCategory(choice)}>
            <option value="">全部分类</option><option value="Mods">模组</option><option value="Tools">工具</option><option value="Libraries">依赖库</option><option value="Audio">音频</option>
          </Choice>
          <button className="icon" title="刷新在线目录" disabled={loading} onClick={() => void reload()}><ArrowsClockwise className={loading ? 'spin' : ''}/></button>
      </div>
    </div>
    <div className="scroll" key={query+category+selected}>        <div className="notice"><span>Thunderstore · {visible.length} 个资源</span><span>{game.loader === 'CML' ? 'CML 兼容模式，部分 BepInEx 插件可能无法运行。' : '安装前请确认作者标注的适用版本。'}</span></div>
        {error && <div className="empty">{error}<button className="outline" onClick={() => void reload()}>重新加载</button></div>}
        {loading && !packs.length && <div className="empty"><SpinnerGap className="spin"/>正在读取模组目录</div>}
        {!error && !loading && !visible.length && <div className="empty">没有匹配的模组，试试别的关键词。</div>}
        {visible.map(p => {
          const existing=game.mods.find(m => [p.id+'-'+p.version+'.zip',p.id+'-'+p.version].includes(m.name))
          return <div key={p.id} className="row mod-row">
            <div className="cover"><Cube size={26}/><img loading="lazy" alt="" referrerPolicy="no-referrer" src={'https://ccdn.thunderstore.io/live/repository/icons/'+p.id+'-'+p.version+'.png'} onError={e => e.currentTarget.hidden=true}/></div>
            <div className="details"><h3 title={nice(p.name)}>{nice(p.name)} <small>v{p.version}</small></h3>
              <p className="author">{p.owner}　·　{p.downloads.toLocaleString('zh-CN')} 次下载　·　{bytes(p.bytes)}</p>
              <p title={p.description}>{p.description}</p></div>
            <button className="outline" disabled={!!existing} onClick={() => review(p)}>
              {existing ? <Check/> : <CloudArrowDown/>}{existing ? '已安装' : '下载'}
            </button>
          </div>
        })}
    </div>
    </>}
    {plan && <Dialog close={() => setPlan(undefined)} title="确认安装">
      <p>以下内容将安装到 {game.name}。仅安装你信任的作者发布的插件。</p>
      <div className="plan">{plan.items.map(p => <div key={p.id}><Package/><span>{nice(p.name)}<small>{p.owner} · v{p.version}</small></span><small>{bytes(p.bytes)}</small></div>)}</div>
      {game.loader === 'CML' && <p>沿用 CML 加载这些包，不会替换现有加载器。部分插件需要原生 BepInEx。</p>}
      {game.id === '4576510' && <p>你正在使用试玩版，正式版模组可能不兼容。</p>}
      {!game.loader && <p>将同时安装 BepInEx 加载器。此后从 Steam 启动也会加载已启用的插件。</p>}
      <div className="buttons"><button className="outline" onClick={() => setPlan(undefined)}>取消</button><button className="primary" onClick={install}>下载并安装</button></div>
    </Dialog>}
  </>
}

export function Panels({page,...props}: Actions & {page:Page}) {
  return page==='profile' ? <Profile {...props}/> : page==='versions' ? <Versions {...props}/> : page==='mods' ? <Mods {...props}/> : <Settings {...props}/>
}
