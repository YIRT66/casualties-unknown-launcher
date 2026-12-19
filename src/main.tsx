import { TrayArrowDownIcon } from '@phosphor-icons/react/TrayArrowDown'
import { configureTray } from './api'
import { setLanguage } from './locale'
import { ReviewHost } from './QuickInstall'
import { Setup } from './Setup'
import { useCallback, useEffect, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { AnimatePresence, motion, MotionConfig, useReducedMotion } from 'motion/react'
import { listen } from '@tauri-apps/api/event'
import { Cavern } from './Ambience'
import { call, desktop, win, initialGames, versionText, message, bytes, type Game, type Page, type Progress } from './api'
import { House, DownloadSimple, PuzzlePiece, GearSix, Minus, Square, X, Play, CaretDown, FolderOpen, Check, Desktop, SteamLogo, SpinnerGap, WarningCircle, Plus, CheckCircle } from './icons'
import { warmMods } from './Nexus'
import { Panels } from './Panels'
import '@fontsource/silkscreen/latin-400.css'
import './style.css'
import { Media, getProfile, record, stopMusic } from './Preferences'
import { SlidersHorizontal } from './icons'
import { repo, updates, current } from './Server'
import { officialIcon } from './VersionsExtra'
import { PluginHome } from './Plugins'
import './finish.css'
import { applyTheme, ThemeControl } from './Controls'
import './interface.css'
import './flow.css'
import { ask, ConfirmHost } from './Confirm'
import { fault, type Run } from './Diagnostics'

const navigation = [
  ['home', '启动', House], ['versions', '版本下载', DownloadSimple],
  ['mods', '模组中心', PuzzlePiece], ['settings', '设置', GearSix]
] as const
const transition = { duration: .29, ease: [.22, .8, .2, 1] as const }

export type Task = (label: string, callback: () => Promise<string | void>) => Promise<void>
export type Actions = {
  game: Game; games: Game[]; go: (page: Page) => void; choose: (id: string) => void;
  task: Task; refresh: () => Promise<Game[]>; action: (action: string, game?: Game) => void;
  motionOn: boolean; minimize: boolean; preference: (key: 'motion' | 'minimize', value: boolean) => void
}

function App() {
  const [page, setPage] = useState<Page>('home')
  const [games, setGames] = useState<Game[]>(initialGames)
  const [id, setId] = useState(localStorage.remember !== 'false' && localStorage.gameId || initialGames[0].id)
  const preferPack=useRef(true)
  const [loading, setLoading] = useState(desktop)
  const [busy, setBusy] = useState('')
  const [progress, setProgress] = useState<Progress>()
  const [toast, setToast] = useState<{text: string; error: boolean}>()
  const [expanded, setExpanded] = useState(false)
  const [motionOn, setMotion] = useState(localStorage.motion !== 'false')
  const [minimize, setMinimize] = useState(localStorage.minimize === 'true')
  const [installing, setInstalling] = useState(false)
  const [updateVersion,setUpdateVersion]=useState('')
  const [problem,setProblem]=useState<Run>()
  const [profileRev,reopenProfile]=useState(0)
  const [,rerender]=useState(0)
  useEffect(()=>{
    let close=localStorage.trayClose
    const changed=()=>{
      rerender(n=>n+1)
      if(desktop&&close!==localStorage.trayClose){
        close=localStorage.trayClose
        void configureTray().catch(e=>{localStorage.trayClose='false';notify(message(e),true)})
      }
    }
    if(desktop)void configureTray().catch(e=>{if(close==='true'){localStorage.trayClose='false';notify(message(e),true)}})
    window.addEventListener('preferences',changed)
    if(desktop && repo && localStorage.autoUpdate!=='false')void updates().then(r=>{
      if(r?.newer)setUpdateVersion(r.tag)
    }).catch(()=>{})
    const warm=window.setTimeout(warmMods,1400)
    return ()=>{clearTimeout(warm);window.removeEventListener('preferences',changed)}
  },[])
  const reduced = useReducedMotion() || !motionOn
  const timer = useRef<number>(0)
  const picker = useRef<HTMLDivElement>(null)
  const game = games.find(g => g.id === id) ?? games[0]
  const loaded = game.mods.filter(m => m.enabled).length
  const profile = getProfile(game.id)
  const choose = (key: string) => { localStorage.gameId = key; setId(key); setExpanded(false) }
  const go = (key: Page) => { setExpanded(false); setPage(key) }
  const notify = useCallback((text: string, error = false) => {
    clearTimeout(timer.current)
    setToast({text, error})
    timer.current = window.setTimeout(() => setToast(undefined), error ? 6500 : 3500)
  }, [])
  const refresh = useCallback(async () => {
    if (!desktop) return initialGames
    const list = await call<Game[]>('inventory')
    if(preferPack.current && list[0]?.id.startsWith('local-pack-'))setId(list[0].id)
    preferPack.current=false
    setGames(list)
    return list
  }, [])
  useEffect(() => {
    if (!desktop) return
    const load = () => refresh().catch(e => notify(message(e), true)).finally(() => setLoading(false))
    void load()
    const stop = listen<Progress>('transfer', event => setProgress(event.payload))
    const result = listen<Run>('game-result', ({payload})=>{
      if(fault(payload)){
        setProblem(payload)
        void win?.isMinimized().then(v=>{if(v)void win?.unminimize()}).catch(()=>{})
      }else if(payload.state==='pending')setProblem(undefined)
    })
    window.addEventListener('focus', load)
    return () => { window.removeEventListener('focus', load); void stop.then(off => off());void result.then(off=>off()) }
  }, [refresh, notify])
  useEffect(() => {
    if (!installing && !games.some(g => g.progress !== null)) return
    const tick = window.setInterval(() => void refresh().catch(() => {}), 4000)
    return () => clearInterval(tick)
  }, [installing, games, refresh])
  useEffect(() => {
    function outside(e: PointerEvent) { if (!picker.current?.contains(e.target as Node)) setExpanded(false) }
    function escape(e: KeyboardEvent) {
      if (e.key !== 'Escape' || e.defaultPrevented || document.querySelector('dialog[open]') || busy) return
      if (document.querySelector('.cu-menu')) return
      const back=document.querySelector<HTMLButtonElement>('.mod-back,.back-local')
      if(back){back.click();return}
      if (expanded) setExpanded(false)
      else go('home')
    }
    window.addEventListener('pointerdown', outside)
    window.addEventListener('keydown', escape)
    return () => { window.removeEventListener('pointerdown', outside); window.removeEventListener('keydown', escape) }
  }, [expanded, busy])
  const task: Task = async (label, callback) => {
    if (busy) return
    setToast(undefined)
    setBusy(label)
    setProgress(undefined)
    try {
      const result = await callback()
      if (result) notify(result)
    } catch (e) { notify(message(e), true) }
    finally { setBusy(''); setProgress(undefined) }
  }
  function action(key: string, target = game) {
    void task(key === 'play' ? '正在启动游戏' : '正在打开', async () => {
      const options = getProfile(target.id)
      if (key === 'play' && localStorage.confirmPlay === 'true' && !await ask('即将启动' + target.name + '。','启动游戏','启动')) return
      await call('game_action', {id: target.id, action: key, options})
      if (key === 'install') {
        setInstalling(true)
        record('安装游戏',target.name,'已交给 Steam')
        window.setTimeout(() => setInstalling(false), 600000)
        return '已请求 Steam 安装，请在客户端确认下载。'
      }
      if (key === 'play') {
        stopMusic()
        if (options.minimize === 'yes' || (options.minimize === 'inherit' && minimize)) await win?.minimize()
        return options.direct || target.id.startsWith('local-') ? '已启动游戏进程' : '已向 Steam 发送启动请求'
      }
    })
  }
  const state: Actions = {
    games, game, choose, go, task, refresh, action, minimize, motionOn,
    preference(key, value) { localStorage[key] = String(value); (key === 'motion' ? setMotion : setMinimize)(value) }
  }
  return <MotionConfig reducedMotion={reduced ? 'always' : 'never'} transition={transition}>
    <div className={'app' + (reduced ? ' still' : '')} data-page={page}>
      <Media/><ConfirmHost/><ReviewHost/>
      <Cavern animated={!reduced}/>
      <div className={'dimmer' + (page === 'home' ? '' : ' show')} />
      <header data-tauri-drag-region>
        <button className="brand" onClick={() => go('home')} aria-label="启动器首页">
          <img src="/mark.png" alt=""/><img className="official-brand" src="/official-logo.png" alt="Casualties Unknown"/>
        </button>
        <nav>
          {navigation.map(([key, label, Icon]) => <button key={key} aria-current={page === key ? 'page' : undefined} onClick={() => go(key)}>
            <Icon size={19} weight={key === page ? 'fill' : 'regular'} />{label}
            <i aria-hidden="true"/>
          </button>)}
        </nav>
        <div className="window-controls">
          <ThemeControl compact/>
          {desktop ? <>
            <button title="隐藏到系统托盘" aria-label="隐藏到系统托盘" onClick={()=>void configureTray(true).catch(e=>notify(message(e),true))}><TrayArrowDownIcon/></button>
            <button title="最小化" onClick={() => void win?.minimize()}><Minus/></button>
            <button title="最大化或还原" onClick={() => void win?.toggleMaximize()}><Square size={15}/></button>
            <button title={localStorage.trayClose==='true'?'关闭到系统托盘':'关闭'} className="close" onClick={() => void win?.close()}><X/></button>
          </> : <small>开发预览</small>}
        </div>
      </header>
      <>
        {page === 'home' ?
        <main key="home" className="home">
          <h1><img className="steam-title" src={game.id==='4576510'?'/steam-demo-logo.png':'/official-logo.png'} alt="未知伤亡" draggable={false}/></h1>
          <div className="launch-group">
            <div className="picker" ref={picker}>
              <button className="version" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
                <img className="game-mini" src={officialIcon(game.id)} alt=""/>
                <b title={game.name}>{profile.alias || game.name}</b><span>{loading ? '正在检测' : !desktop ? '开发预览' : versionText(game)}</span><CaretDown className={expanded ? 'turn' : ''} weight="bold" size={15}/>
              </button>
              <AnimatePresence>
                {expanded && <motion.div className="options" initial={{opacity:0,y:8}} animate={{opacity:1,y:0}} exit={{opacity:0,y:4}}>
                  {games.map(g => <button key={g.id} onClick={() => choose(g.id)}>
                    <img className="game-mini" src={officialIcon(g.id)} alt=""/><span>{getProfile(g.id).alias || g.name}</span><small>{versionText(g)}</small>{g.id === game.id && <Check weight="bold"/>}
                  </button>)}
                  <button onClick={() => go('versions')}><Plus/>添加或下载版本</button>
                </motion.div>}
              </AnimatePresence>
            </div>
            <div className="launch-row">
              <button className="launch" disabled={loading} onClick={() => game.path ? action('play') : go('versions')}>
                {game.path || !desktop ? <Play size={26} weight="fill"/> : <DownloadSimple size={26} weight="bold"/>}
                {loading ? '检测版本' : game.path || !desktop ? '启动游戏' : game.progress !== null ? '查看下载' : '下载游戏'}<i/>
              </button>
              <button className="folder" title={game.path ? '打开游戏目录' : '添加游戏目录'} onClick={() => game.path ? action('folder') : go('versions')}><FolderOpen size={27}/></button>
            </div>
            <button className="profile-entry" onClick={()=>go('profile')}><SlidersHorizontal/>版本设置</button>
          </div>
          <PluginHome game={game} go={go}/>
        </main> :
        <main key={page} className={'panel '+page+'-panel'}>
          <Panels key={page==='profile'?profileRev:0} page={page} {...state}/>
        </main>}
      </>
      <footer>
        <div className="status">
          <i className={game.path ? 'ready' : ''}/>{!desktop ? '界面预览' : loading ? '检测游戏中' : game.path ? '游戏已就绪' : game.progress !== null ? 'Steam 下载中' : '尚未安装'}
          <b/>{game.path ? <span><PuzzlePiece size={16}/>{game.loader || '未安装加载器'} · {loaded} 个模组已启用</span> : <span>CU Launcher v{current} · 正式版</span>}
        </div>
        {updateVersion && <button className="link" onClick={()=>{sessionStorage.prefTab='6';go('settings')}}><DownloadSimple/>发现新版 {updateVersion}</button>}
      </footer>
      <AnimatePresence>{toast && <motion.button role="status" className={'toast' + (toast.error ? ' warning' : '')} onClick={() => setToast(undefined)} initial={{opacity:0,y:12}} animate={{opacity:1,y:0}} exit={{opacity:0,y:6}}>
        {toast.error ? <WarningCircle size={20}/> : <CheckCircle size={20}/>} {toast.text} <X size={14}/>
      </motion.button>}</AnimatePresence>
      {problem && !busy && <div className="fault-notice" role="alert"><WarningCircle size={24}/>
        <div><strong>{problem.state==='failed'?'游戏启动失败':'游戏异常退出'}</strong><p>{problem.text}</p></div>
        <button className="primary" onClick={async()=>{
          if(document.querySelector('[data-dirty=true]')&&!await ask('放弃未保存的修改并打开诊断报告？'))return
          sessionStorage.profileTab='7';choose(problem.id);reopenProfile(n=>n+1);go('profile');setProblem(undefined);setToast(undefined)
        }}>查看报告</button>
        <button className="icon" aria-label="收起问题提示" onClick={()=>setProblem(undefined)}><X/></button>
      </div>}
      {busy && <div className="blocker" role="status"><div className="busy"><SpinnerGap className="spin"/>{busy}
        {progress && <TransferStatus progress={progress}/>}
        {desktop && <button className="link" onClick={()=>void configureTray(true).catch(()=>win?.minimize())}><TrayArrowDownIcon/>隐藏到托盘</button>}
      </div></div>}
    </div>
  </MotionConfig>
}
function TransferStatus({progress:p}:{progress:Progress}) {
  const pct=p.finished?100:p.total?Math.min(p.pack?99:100, Math.floor(100*p.done/p.total)):undefined
  return <div className="transfer-status">
    <div><span>{p.label}</span><b>{pct!==undefined?pct+'%':''}</b></div>
    <progress value={pct} max={100} aria-label={p.label}/>
    {p.total>0&&<small>{bytes(p.done)} / {bytes(p.total)}</small>}
  </div>
}

function Root(){
  const [setup,open]=useState(localStorage.setupComplete!=='true')
  useEffect(()=>{
    const start=()=>open(true)
    window.addEventListener('setup',start)
    return ()=>window.removeEventListener('setup',start)
  },[])
  if(setup)return <Setup close={()=>open(false)}/>
  return <App/>
}
applyTheme()
void setLanguage(localStorage.language).catch(()=>setLanguage('zh-CN')).then(()=>{
  createRoot(document.getElementById('root')!).render(<Root/>)
})
