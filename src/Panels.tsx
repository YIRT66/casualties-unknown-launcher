import { AutoTranslation, PublicText } from './Translation'
import { cached, publicData } from './CatalogCache'
import { Choice } from './Choice'
import { useState, useEffect, useRef, type ReactNode } from 'react'
import type { Actions } from './main'
import { type Pack, type Page, bytes, call, loaderId, message, nice, versionText, desktop } from './api'
import { ArrowSquareOut, ArrowsClockwise, Check, CloudArrowDown, Cube, Desktop, DownloadSimple, FolderOpen, MagnifyingGlass, Package, Plus, PuzzlePiece, SpinnerGap, SteamLogo, X, Link, Archive, HardDrives } from './icons'
import './panels.css'
import { Profile, Settings, record } from './Preferences'
import { Nexus } from './Nexus'
import { Versions } from './Versions'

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

let thunderReady=false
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
  const [packs, setPacks] = useState<Pack[]>(()=>cached<Pack[]>('thunder')?.value ?? [])
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)
  const [query, setQuery] = useState('')
  const [plan, setPlan] = useState<{pack:Pack; items:Pack[]}>()
  const [category, setCategory] = useState('')
  const selected = game.id
  async function reload(force=true) {
    setLoading(true); setError('')
    try { setPacks(await publicData('thunder',async()=>{const list=await getCatalog();thunderReady=true;return list},600000,force)) }
    catch (e) {setError(message(e))}
    finally {setLoading(false)}
  }
  useEffect(() => { if (source === 'thunder') void reload(false) }, [source])
  function review(pack: Pack) {
    if (!game.path) {go('versions'); return}
    void task('正在检查依赖', async () => {
      if(!thunderReady){setPacks(await publicData('thunder',async()=>{const list=await getCatalog();thunderReady=true;return list},0,true))}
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
      <div className="tools"><AutoTranslation/><Choice aria-label="下载源" value={source} onChange={choice=>{setSource(choice);setQuery("")}}><option value="nexus">Nexus Mods</option><option value="thunder">Thunderstore</option></Choice><Choice aria-label="模组安装版本" value={selected} onChange={choice=> choose(choice)}>{games.map(g => <option key={g.id} value={g.id}>{g.name}{g.loader ? ' · '+g.loader : ''}</option>)}</Choice></div>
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
    <div className="scroll cu-transition" key={query+category+selected}>        <div className="notice"><span>Thunderstore · {visible.length} 个资源</span><span>{game.loader === 'CML' ? 'CML 兼容模式，部分 BepInEx 插件可能无法运行。' : '安装前请确认作者标注的适用版本。'}</span></div>
        {error && <div className="empty">{error}<button className="outline" onClick={() => void reload()}>重新加载</button></div>}
        {loading && !packs.length && <div className="empty"><SpinnerGap className="spin"/>正在读取模组目录</div>}
        {!error && !loading && !visible.length && <div className="empty">没有匹配的模组，试试别的关键词。</div>}
        {visible.map(p => {
          const existing=game.mods.find(m => [p.id+'-'+p.version+'.zip',p.id+'-'+p.version].includes(m.name))
          return <div key={p.id} className="row mod-row">
            <div className="cover"><Cube size={26}/><img loading="lazy" alt="" referrerPolicy="no-referrer" src={'https://ccdn.thunderstore.io/live/repository/icons/'+p.id+'-'+p.version+'.png'} onError={e => e.currentTarget.hidden=true}/></div>
            <div className="details"><h3 title={nice(p.name)}>{nice(p.name)} <small>v{p.version}</small></h3>
              <p className="author">{p.owner}　·　{p.downloads.toLocaleString('zh-CN')} 次下载　·　{bytes(p.bytes)}</p>
              <div className="thunder-summary"><PublicText text={p.description}/></div></div>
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
