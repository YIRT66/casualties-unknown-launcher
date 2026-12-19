import {languages} from './locale'
import {autoTranslateMods} from './Translation'
import {NotesDialog,releaseInfo} from './InstallPlan'
import {Origin} from './Origin'
import { cacheSize, clearCatalog } from './CatalogCache'
import { Choice } from './Choice'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { call, desktop, type LocalMod } from './api'
import { LocalDetails, LocalLink, SaveManager } from './Library'
import { LoaderPanel, officialIcon } from './VersionsExtra'
import { current, ServerSettings, GitHubLink, repo } from './Server'
import { Plugins, exportJSON } from './Plugins'
import { ColorChoices, iconFor, Range, Segmented, ThemeControl, Toggle } from './Controls'
import { ask } from './Confirm'
import { Skins } from './Skins'
import { Diagnostics } from './Diagnostics'
import type { Actions } from './main'
import { FolderOpen, ArrowCounterClockwise, MusicNotes, ArrowSquareOut, PuzzlePiece, Play, X, GearSix, DownloadSimple, Desktop } from './icons'
import './preferences.css'

const defaults = {direct:false, screen:'auto', width:0, height:0, graphics:'auto', extra:'', alias:'', minimize:'inherit'}
export const getProfile = (id:string): typeof defaults => ({...defaults,...JSON.parse(localStorage.getItem('profile-'+id) || '{}')})
export const update = () => window.dispatchEvent(new Event('preferences'))
export type RecordItem = {title:string; game:string; time:string; result:string}
export const history = ():RecordItem[] => JSON.parse(localStorage.getItem('transfers') || '[]')
export function record(title:string, game:string, result:string) {
  localStorage.transfers=JSON.stringify([{title,game,result,time:new Date().toLocaleString('zh-CN')},...history()].slice(0,80))
}

const Switch=Toggle
function Setting({label,note,children}:{label:string;note?:string;children:ReactNode}) {
  return <div className="setting"><div><h3>{label}</h3>{note && <p>{note}</p>}</div>{children}</div>
}
function Layout({title,items,selected,pick,children,selector,scope=''}:{scope?:string;title:string;items:string[];selected:number;pick:(n:number)=>void;children:ReactNode;selector?:ReactNode}) {
  return <div className="pref-layout">
    <div className="pref-heading"><h2>{title}</h2><div><h2 key={selected} className="cu-transition" id="section-title">{items[selected]}</h2>{selector}</div></div>
    <aside aria-label={title}>{items.map((name,i)=>{
      const Icon=iconFor(name)
      return <button key={name} aria-current={selected===i?'page':undefined} aria-controls="section-content" className={selected===i ? 'active' : ''} onClick={()=>pick(i)}><Icon size={18} weight={selected===i?'fill':'regular'}/>{name}</button>
    })}</aside>
    <div id="section-content" aria-labelledby="section-title" className="scroll settings-page cu-transition" key={scope+':'+selected}>{children}</div>
  </div>
}

export function Profile({game,games,action,choose,go,task,refresh}:Actions) {
  const [page,setPage]=useState(()=>Number(sessionStorage.profileTab || 0))
  const [showNotes,read]=useState(false)
  const [filter,setFilter]=useState('')
  const [mod,setMod]=useState<LocalMod>()
  useEffect(()=>{sessionStorage.removeItem('profileTab')},[])
  const [p,setP]=useState(()=>getProfile(game.id))
  useEffect(()=>setP(getProfile(game.id)),[game.id])
  function save(delta:Partial<typeof defaults>) {
    const next={...p,...delta}
    localStorage.setItem('profile-'+game.id,JSON.stringify(next))
    setP(next)
    update()
  }
  const list=game.mods.filter(m=>m.name.toLowerCase().includes(filter.toLowerCase()))
  return <Layout title="版本设置" scope={game.id+(mod?.name||'')} items={['版本概览','启动选项','画面设置','模组设置','存档管理','加载器与整合包','角色皮肤','故障诊断']} selected={page} pick={i=>{setMod(undefined);setPage(i)}} selector={
    <Choice className="profile-select" aria-label="正在编辑的版本" value={game.id} onChange={async choice=>{const id=choice;if(document.querySelector('[data-dirty=true]')&&!await ask('放弃未保存的修改？'))return;setMod(undefined);choose(id)}}>
      {games.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}
    </Choice>}>
    {page===0 && <>
      <div className="version-summary"><img src={officialIcon(game.id)} alt=""/><div><h3>{p.alias || game.name}</h3>
        <p>{game.build ? 'Build '+game.build : game.path ? '本地版本' : '未检测到安装'} · {game.loader || '无加载器'} · {game.mods.filter(m=>m.enabled).length} 个模组已启用</p></div></div>
      <Setting label="显示名称" note="只更改启动器中的名称"><input maxLength={28} placeholder={game.name} value={p.alias} onChange={e=>save({alias:e.target.value})}/></Setting>
      <Setting label="安装位置" note={game.path || '未添加游戏目录'}><button className="outline" onClick={()=>game.path?action('folder'):go('versions')}><FolderOpen/>{game.path?'打开':'添加'}</button></Setting>
      <Setting label="版本记录" note="查看此版本的更新说明与 Steam 公告"><button className="outline" onClick={()=>read(true)}>更新日志</button></Setting>
      {showNotes&&<NotesDialog info={releaseInfo(game)} close={()=>read(false)}/>}
      <Setting label="恢复此版本的默认设置" note="保留模组、游戏文件和存档"><button className="outline" onClick={()=>save(defaults)}><ArrowCounterClockwise/>重置</button></Setting>
    </>}
    {page===1 && <>
      <Setting label="启动方式" note="冷启动直接运行游戏 EXE，不预先打开 Steam。游戏自身的授权要求仍然生效。"><Choice aria-label="启动方式" disabled={game.id.startsWith('local-')} value={game.id.startsWith('local-')||p.direct?'direct':'steam'} onChange={choice=>save({direct:choice==='direct'})}><option value="steam">通过 Steam</option><option value="direct">独立冷启动 · EXE</option></Choice></Setting>
      <Setting label="游戏启动后"><Choice aria-label="游戏启动后" value={p.minimize} onChange={choice=>save({minimize:choice})}><option value="inherit">跟随全局设置</option><option value="yes">最小化启动器</option><option value="no">保留启动器窗口</option></Choice></Setting>
      <label className="field">附加启动参数<textarea maxLength={2048} spellCheck={false} value={p.extra} placeholder={'例：-logFile "D:\\Games\\Player.log"'} onChange={e=>save({extra:e.target.value})}/></label>
      <p>参数会传给当前版本的游戏进程。含空格的路径请加英文双引号。</p>
    </>}
    {page===2 && <>
      <Setting label="显示模式"><Choice aria-label="显示模式" value={p.screen} onChange={choice=>save({screen:choice})}><option value="auto">沿用游戏设置</option><option value="fullscreen">全屏</option><option value="window">窗口化</option><option value="borderless">无边框窗口</option></Choice></Setting>
      <Setting label="游戏分辨率"><Choice aria-label="游戏分辨率" value={p.width+'x'+p.height} onChange={choice=>{const [width,height]=choice.split('x').map(Number);save({width,height})}}><option value="0x0">沿用游戏设置</option>{['1280x720','1366x768','1600x900','1920x1080','1920x1200','2560x1440','2560x1600','3440x1440','3840x2160'].map(s=><option key={s} value={s}>{s.replace('x',' × ')}</option>)}</Choice></Setting>
      <Setting label="图形接口" note="可用接口取决于游戏版本和显卡驱动。"><Choice aria-label="图形接口" value={p.graphics} onChange={choice=>save({graphics:choice})}><option value="auto">自动选择</option><option value="d3d11">Direct3D 11</option><option value="d3d12">Direct3D 12</option><option value="vulkan">Vulkan</option><option value="glcore">OpenGL Core</option></Choice></Setting>
    </>}
    {page===3 && mod && <LocalDetails game={game} mod={mod} task={task} close={()=>setMod(undefined)}/>}
    {page===3 && !mod && <>
      <div className="tools mod-tools">
        <button className="primary" onClick={()=>go('mods')}><PuzzlePiece/>下载模组</button>
        <button className="outline" disabled={!game.loader} onClick={()=>void task('导入本地模组',async()=>{
          if(await call<boolean>('import_mod',{id:game.id})){await refresh();record('本地模组',game.name,'已导入');return '已导入，下次启动时生效。'}
        })}>导入文件</button>
        <button className="outline" disabled={!game.loader} onClick={()=>action('plugins')}><FolderOpen/>模组目录</button>
      </div>
      <div className="setting mod-filter"><span>{game.loader || '尚未安装加载器'} · 已启用 {game.mods.filter(m=>m.enabled).length} / {game.mods.length}</span>
        <input value={filter} onChange={e=>setFilter(e.target.value)} placeholder="搜索本地模组"/></div>
      {list.map(m=><div className="setting" key={m.name+String(m.enabled)}>
        <LocalLink mod={m} open={()=>{setMod(m);document.querySelector('.settings-page')?.scrollTo(0,0)}}/>
        <button className="toggle" role="switch" aria-label={m.name} aria-checked={m.enabled} disabled={m.marker} onClick={()=>void task('更新模组状态',async()=>{
          await call('toggle_mod',{id:game.id,name:m.name,enabled:!m.enabled});await refresh()
        })}><i/></button>
      </div>)}
      {!list.length && <div className="empty">{filter?'没有匹配的模组。':'此版本还没有可管理的模组。'}</div>}
    </>}
    {page===4 && <SaveManager task={task} action={action}/>}
    {page===5 && <LoaderPanel key={game.id} game={game} refresh={refresh} task={task} choose={choose} go={go}/>}
    {page===6 && <Skins key={game.id} game={game} refresh={refresh} task={task} go={go}/>}
    {page===7 && <Diagnostics key={game.id} game={game} task={task} openLog={()=>action('log')} mods={()=>{setMod(undefined);setPage(3)}}/>}
  </Layout>
}

export async function mediaStore(key:'music'|'wallpaper', file?:File|null):Promise<File|undefined> {
  return new Promise((resolve,reject)=>{
    const request=indexedDB.open('cu-media',1)
    request.onupgradeneeded=()=>request.result.createObjectStore('local')
    request.onerror=()=>reject(request.error)
    request.onsuccess=()=>{
      const db=request.result
      const tx=db.transaction('local',file===undefined?'readonly':'readwrite')
      const store=tx.objectStore('local')
      if(file===null) store.delete(key)
      else if(file) store.put(file,key)
      const read=store.get(key)
      tx.oncomplete=()=>{db.close();resolve(read.result)}
      tx.onabort=()=>{db.close();reject(tx.error)}
    }
  })
}

const player = new Audio()
export function Media() {
  useEffect(()=>{
    let active=true
    let music='',art=''
    function prefs(){
      player.volume=Number(localStorage.volume ?? 35)/100
      player.loop=localStorage.loop!=='false'
      const css=document.documentElement.style
      css.setProperty('--dark',String(Number(localStorage.shade ?? 14)/100))
      css.setProperty('--accent',localStorage.accent || '#82c8ff')
      const [r,g,b]=(localStorage.accent||'#82c8ff').slice(1).match(/../g)!.map((v:string)=>parseInt(v,16))
      css.setProperty('--accent-ink',r*.299+g*.587+b*.114<138?'#ffffff':'#172510')
      css.setProperty('--focus-x',(localStorage.focusX??(localStorage.wallpaper?50:10))+'%')
      css.setProperty('--focus-y',(localStorage.focusY??50)+'%')
      css.setProperty('--blur',(localStorage.blur??0)+'px')
      css.setProperty('--panel-opacity',String(Number(localStorage.theme==='light'?localStorage.lightPanelOpacity??100:localStorage.panelOpacity??86)/100))
      document.body.classList.toggle('plain-pages',localStorage.globalArt==='false')
      css.setProperty('--bg-size',localStorage.fit||'cover')
      document.body.classList.toggle('no-status',localStorage.statusBar==='false')
      document.body.classList.toggle('no-title',localStorage.showLogo==='false')
      document.body.classList.toggle('no-dust',localStorage.dust==='false')
    }
    async function load(){
      const [track,bg]=await Promise.all([mediaStore('music'),mediaStore('wallpaper')])
      if(!active)return
      if(music) URL.revokeObjectURL(music)
      if(art) URL.revokeObjectURL(art)
      music=track ? URL.createObjectURL(track) : ''
      art=bg ? URL.createObjectURL(bg) : ''
      document.body.classList.toggle('custom-bg',!!art)
      document.documentElement.style.setProperty('--artwork',art?'url("'+art+'")':'url("/steam-hero.jpg")')
      player.pause()
      player.removeAttribute('src')
      if(music){
        player.src=music
        if(localStorage.autoplay==='true') void player.play().catch(()=>{})
      }
    }
    prefs(); void load().catch(()=>{})
    window.addEventListener('preferences',prefs)
    window.addEventListener('media-refresh',load)
    return ()=>{active=false;player.pause();if(music) URL.revokeObjectURL(music);if(art) URL.revokeObjectURL(art);window.removeEventListener('preferences',prefs);window.removeEventListener('media-refresh',load)}
  },[])
  return null
}
export function stopMusic(){if(localStorage.pauseGame!=='false') player.pause()}

function PreferencesBackup({task}:{task:Actions['task']}){
  const picker=useRef<HTMLInputElement>(null)
  const flags=['remember','confirmPlay','minimize','dust','motion','statusBar','showLogo','autoplay','loop','pauseGame','autoUpdate','globalArt','warmMods','trayClose','modChinese','autoTranslateMods']
  const ranges:Record<string,[number,number]>={volume:[0,100],shade:[0,80],blur:[0,20],focusX:[0,100],focusY:[0,100],panelOpacity:[50,100],lightPanelOpacity:[50,100]}
  const keys=[...flags,...Object.keys(ranges),'accent','source','fit','theme','language','translationEngine','translationTarget']
  const read=()=>Object.fromEntries(keys.filter(k=>localStorage.getItem(k)!=null).map(k=>[k,localStorage[k]]))
  function valid(k:string,v:unknown){
    if(typeof v!=='string'||!keys.includes(k))return false
    if(flags.includes(k))return v==='true'||v==='false'
    if(k==='translationEngine')return v==='microsoft'||v==='memory'
    if(k==='language'||k==='translationTarget')return languages.some(([code])=>code===v)
    if(k==='theme')return v==='dark'||v==='light'
    if(ranges[k])return Number.isInteger(+v)&&+v>=ranges[k][0]&&+v<=ranges[k][1]
    return k==='accent'?/^#[a-f0-9]{6}$/i.test(v):k==='fit'?['cover','contain','100% 100%'].includes(v):['nexus','thunder'].includes(v)
  }
  async function apply(obj:Record<string,unknown>){
    if(!obj || !Object.entries(obj).every(([k,v])=>valid(k,v)))throw Error('文件包含无法识别的偏好设置。')
    if(!await ask('替换全局偏好并重新加载启动器？'))return
    keys.forEach(k=>localStorage.removeItem(k))
    Object.entries(obj).forEach(([k,v])=>localStorage.setItem(k,String(v)))
    window.location.reload()
  }
  return <>
    <p>备份外观、窗口、音乐选项、下载来源和自动检查偏好。账号、插件、媒体文件、服务器地址和版本启动参数单独保留。</p>
    <div className="setting"><div><h3>全局偏好</h3></div><div className="tools"><button className="outline" onClick={()=>exportJSON('CU-preferences.json',{schema:1,preferences:read()})}>导出</button><button className="outline" onClick={()=>picker.current?.click()}>导入</button></div></div>
    <input type="file" ref={picker} hidden accept=".json" onChange={e=>{
      const file=e.target.files?.[0];e.target.value=''
      if(file)void task('加载全局偏好',async()=>{if(file.size>65536)throw Error('配置文件过大。');const obj=JSON.parse(await file.text());if(obj.schema!==1)throw Error('不支持的备份版本。');await apply(obj.preferences)})
    }}/>
    <div className="setting"><div><h3>恢复默认偏好</h3><p>已下载的游戏、模组和存档不受影响。</p></div><button className="outline" onClick={()=>apply({})}>恢复默认</button></div>
  </>
}

export function Settings({task,preference,minimize,motionOn,go,game}:Actions) {
  const [page,setPage]=useState(()=>Number(sessionStorage.prefTab || 0))
  useEffect(()=>{sessionStorage.removeItem("prefTab")},[])
  const [,redraw]=useState(0)
  const [key,setKey]=useState('')
  const [connected,setConnected]=useState(false)
  useEffect(()=>{if(desktop)void call<boolean>('nexus_credentials').then(setConnected).catch(()=>{})},[])
  const [playing,setPlaying]=useState(!player.paused)
  const music=useRef<HTMLInputElement>(null), wallpaper=useRef<HTMLInputElement>(null)
  const save=(key:string,value:string|number|boolean)=>{localStorage[key]=String(value);redraw(x=>x+1);update()}
  function toggle(key:string,label:string,fallback=true){
    const on=(localStorage[key]??String(fallback))==='true'
    return <Setting label={label}><Switch label={label} on={on} change={()=>save(key,!on)}/></Setting>
  }
  useEffect(()=>{
    const changed=()=>setPlaying(!player.paused)
    player.addEventListener('play',changed);player.addEventListener('pause',changed)
    return ()=>{player.removeEventListener('play',changed);player.removeEventListener('pause',changed)}
  },[])
  function setMedia(type:'music'|'wallpaper',file?:File|null) {
    if(file===undefined) return
    void task('正在保存本地文件',async()=>{
      if(file && file.size>100*1024*1024) throw Error('请选择小于 100 MB 的文件。')
      if(file && type==='wallpaper'){
        if(!['image/png','image/jpeg','image/webp'].includes(file.type))throw Error('请选择 PNG、JPG 或 WebP。')
        const bitmap=await createImageBitmap(file);bitmap.close()
      }
      if(file && type==='music' && !player.canPlayType(file.type)) throw Error('当前 WebView2 不支持这种音频，请换用 MP3、WAV 或 OGG。')
      await mediaStore(type,file)
      save(type,file?.name ?? '')
      window.dispatchEvent(new Event('media-refresh'))
    })
  }
  return <Layout title="全局设置" items={['启动与窗口','外观与动画','背景音乐','Nexus Mods','下载记录','启动器插件','服务器与更新','偏好管理','关于启动器']} selected={page} pick={setPage}>
    {page===0 && <>
      <Setting label="首次使用引导" note="重新选择语言、主题和启动偏好。"><button className="outline" onClick={()=>window.dispatchEvent(new Event('setup'))}>重新体验引导</button></Setting>
      <Setting label="界面语言"><Choice aria-label="界面语言" value={localStorage.language||'zh-CN'} onChange={value=>{localStorage.language=value;delete localStorage.translationTarget;location.reload()}}>{languages.map(([code,name])=><option key={code} value={code}>{name}</option>)}</Choice></Setting>
      <Setting label="自动翻译模组页面" note="自动翻译列表简介和当前标签页。仅将未缓存的公开文字交给所选引擎，译文保存在本机。"><Switch label="自动翻译模组页面" on={autoTranslateMods()} change={()=>save('autoTranslateMods',!autoTranslateMods())}/></Setting>
      <Setting label="全文翻译引擎" note="微软翻译优先在本机运行，不支持时使用分发服务器。MyMemory 使用在线服务。"><Choice aria-label="全文翻译引擎" value={localStorage.translationEngine||'memory'} onChange={v=>save('translationEngine',v)}><option value="memory">MyMemory</option><option value="microsoft">微软翻译</option></Choice></Setting>
      <Setting label="模组本地汉化" note="离线对照常用术语、配置项和注释。公开说明可按需翻译。"><Switch label="模组本地汉化" on={localStorage.modChinese!=='false'} change={()=>save('modChinese',localStorage.modChinese==='false')}/></Setting>
      <Setting label="关闭时隐藏到托盘" note="单击托盘图标恢复窗口，右键菜单可完全退出。"><Switch label="关闭时隐藏到托盘" on={localStorage.trayClose==='true'} change={()=>save('trayClose',localStorage.trayClose!=='true')}/></Setting>
      <Setting label="启动游戏后最小化" note="可在版本设置中单独覆盖。"><Switch label="启动游戏后最小化" on={minimize} change={()=>preference('minimize',!minimize)}/></Setting>
      {toggle('remember','记住上次选择的版本')}
      {toggle('confirmPlay','启动游戏前再次确认',false)}
      {toggle('statusBar','显示底部游戏状态')}
      {toggle('showLogo','显示首页游戏标志')}
      <Setting label="当前版本的启动参数" note="设置游戏窗口、分辨率、图形接口和启动方式。"><button className="outline" onClick={()=>go('profile')}><GearSix/>版本设置</button></Setting>
    </>}
    {page===1 && <>
      <Setting label="界面主题"><ThemeControl/></Setting>
      <Setting label="强调色"><ColorChoices change={c=>save('accent',c)}/></Setting>
      <div className="art-setting"><div><h3>全局背景图片</h3><p>{localStorage.wallpaper||'《未知伤亡》Steam 官方背景'}</p><div className="tools"><button className="outline" onClick={()=>wallpaper.current?.click()}>更换图片</button>{localStorage.wallpaper && <button className="link" onClick={()=>setMedia('wallpaper',null)}>恢复默认</button>}</div></div>
        <button className="wallpaper-preview" title="更换本地背景" onClick={()=>wallpaper.current?.click()} aria-label="预览并更换背景图片"/></div>
      <input hidden type="file" ref={wallpaper} accept="image/png,image/jpeg,image/webp" onChange={e=>{setMedia('wallpaper',e.target.files?.[0]);e.target.value=''}}/>
      <Setting label="在所有页面显示背景" note="调低页面底色浓度，即可透出背景图。黑白主题分别保存。"><Switch label="在所有页面显示背景" on={localStorage.globalArt!=='false'} change={()=>{
        if(localStorage.globalArt==='false'&&localStorage.theme==='light'&&Number(localStorage.lightPanelOpacity??100)===100)localStorage.lightPanelOpacity='93'
        save('globalArt',localStorage.globalArt==='false')
      }}/></Setting>
      <Setting label="背景适配"><Segmented label="背景适配" values={[['cover','铺满'],['contain','完整'],['100% 100%','拉伸']]} value={localStorage.fit||'cover'} change={v=>save('fit',v)}/></Setting>
      {([['shade','背景暗度',14,0,80],['blur','背景模糊',0,0,20],[localStorage.theme==='light'?'lightPanelOpacity':'panelOpacity','页面底色浓度',localStorage.theme==='light'?100:86,50,100],['focusX','水平焦点',localStorage.wallpaper?50:10,0,100],['focusY','垂直焦点',50,0,100]] as const).map(([k,label,d,min,max])=><Setting key={k} label={label}><Range label={label} value={Number(localStorage[k]??d)} min={min} max={max} unit={k==='blur'?' px':'%'} change={n=>save(k,n)}/></Setting>)}
      <Setting label="界面动画" note="跟随系统的减少动态效果设置。"><Switch label="界面动画" on={motionOn} change={()=>preference('motion',!motionOn)}/></Setting>
      {toggle('dust','背景飘尘')}
    </>}
    {page===2 && <>
      <Setting label="本地音乐" note={localStorage.music || '选择自己的 MP3、WAV 或 OGG 文件。'}><div className="tools">
        <button className="outline" onClick={()=>music.current?.click()}><MusicNotes/>选择音乐</button>
        {localStorage.music && <button title="移除音乐" className="icon" onClick={()=>setMedia('music',null)}><X/></button>}
      </div></Setting>
      <input hidden type="file" ref={music} accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/flac" onChange={e=>{setMedia('music',e.target.files?.[0]);e.target.value=''}}/>
      <Setting label="播放控制"><button className="outline" disabled={!localStorage.music} onClick={()=>playing?player.pause():void task('正在播放',async()=>{await player.play()})}>{playing?'暂停':'播放'}</button></Setting>
      <Setting label="音乐音量"><Range label="音乐音量" value={Number(localStorage.volume??35)} change={v=>save('volume',v)}/></Setting>
      {toggle('autoplay','打开启动器时自动播放',false)}{toggle('loop','循环播放')}{toggle('pauseGame','游戏启动后暂停音乐')}
    </>}
    {page===3 && <>
      <div className="setting"><div><h3>{connected?'已连接个人账号':'未连接个人账号'}</h3><p>浏览与服务器下载免登录。推荐和 N 网账号直下使用当前玩家的个人账号。凭据由 Windows 加密保存在本机。</p></div>
      {connected && <button className="outline" onClick={()=>void task('断开账号',async()=>{await call('nexus_credentials',{key:''});setConnected(false);setKey('');return '本机凭据已移除'})}>断开连接</button>}</div>
      <label className="field">{connected?'更换个人密钥':'连接个人账号'}<input type="password" autoComplete="off" placeholder="Nexus Mods API Key" value={key} onChange={e=>setKey(e.target.value)}/></label>
      <div className="tools"><button className="primary" disabled={!key.trim()} onClick={()=>void task('验证个人账号',async()=>{setConnected(await call<boolean>('nexus_credentials',{key:key.trim()}));setKey('');return '已验证并加密保存'})}>验证并保存</button>
      <button className="outline" onClick={()=>void task('打开 N 网',async()=>{await call('nexus_account')})}>获取密钥 <ArrowSquareOut/></button></div>
      {toggle('warmMods','启动后预加载 N 网热门目录')}
      <Setting label="模组缓存" note="清理公开目录、模组详情和已缓存的译文，保留收藏、模组和账号。"><button className="outline" onClick={()=>{clearCatalog();redraw(x=>x+1)}}>清理缓存 · {Math.ceil(cacheSize()/1024)} KB</button></Setting>
      <Setting label="模组中心默认来源" note="辅助源可自动解析部分模组的依赖。"><Choice aria-label="模组中心默认来源" value={localStorage.source || 'nexus'} onChange={choice=>save('source',choice)}><option value="nexus">Nexus Mods</option><option value="thunder">Thunderstore</option></Choice></Setting>
    </>}
    {page===4 && <>
      {!history().length && <div className="empty"><DownloadSimple/>暂无下载记录</div>}
      {history().map((item,i)=><Setting key={i} label={item.title} note={item.game+' · '+item.time}><small>{item.result}</small></Setting>)}
      {!!history().length && <button className="link" onClick={()=>save('transfers','[]')}>清空记录</button>}
    </>}
    {page===5 && <Plugins game={game}/>}
    {page===6 && <ServerSettings task={task}/>}
    {page===7 && <PreferencesBackup task={task}/>}
    {page===8 && <>
      <div className="about-product"><img src="/mark.png" alt=""/><div><h3>未知伤亡启动器</h3><p>版本 {current}　·　正式版</p></div></div>
      <div className="author-profile"><img src="/author.jpg" alt="作者头像"/>
        <div><p>原作者</p><h3>朱翎</h3><p>@YIRT66</p></div>
        <GitHubLink author task={task}/>
      </div>
      <div className="tools wrap"><button className="outline" onClick={()=>setPage(6)}>检查更新</button><GitHubLink task={task}/></div>
      <Origin/>
      <p>非官方社区启动器。游戏图标、标志和 Steam 库横幅归游戏原权利人所有。</p>
      <p>{desktop?'Rust · Tauri 2 · WebView2':'界面开发预览'}</p>
    </>}
  </Layout>
}
