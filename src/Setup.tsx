import {useEffect,useState,useRef,type CSSProperties} from 'react'
import {useReducedMotion} from 'motion/react'
import {ArrowRightIcon} from '@phosphor-icons/react/ArrowRight'
import {SunIcon} from '@phosphor-icons/react/Sun'
import {MoonIcon} from '@phosphor-icons/react/Moon'
import {ArrowLeft,Check,Minus,X,Play,FolderOpen,CaretDown,SlidersHorizontal} from './icons'
import {Toggle,applyTheme,Range} from './Controls'
import {Waves} from './Waves'
import {win,desktop,configureTray} from './api'
import {current} from './Server'
import {mediaStore} from './Preferences'
import {setLanguage,languages,validLanguage} from './locale'
import './setup.css'

const colors=['#82c8ff','#b3e998','#bea8ff','#f3ba70','#fb94b2','#70daca']
const chapters=['语言','外观','启动偏好','版本说明']
function saved(){
  return {
    language:validLanguage(localStorage.language),
    theme:localStorage.theme==='light'?'light':'dark',
    accent:localStorage.accent||colors[0],shade:Number(localStorage.shade??14),
    motion:localStorage.motion!=='false',autoTranslateMods:localStorage.autoTranslateMods!=='false',modChinese:localStorage.modChinese!=='false',
    trayClose:localStorage.trayClose==='true',minimize:localStorage.minimize==='true',
    remember:localStorage.remember!=='false',autoUpdate:localStorage.autoUpdate!=='false',
    warmMods:localStorage.warmMods!=='false',showLogo:localStorage.showLogo!=='false'
  }
}
type Preferences=ReturnType<typeof saved>
type Flag={[K in keyof Preferences]:Preferences[K] extends boolean?K:never}[keyof Preferences]
function Sample({prefs:p}:{prefs:Preferences}){
  const [art,setArt]=useState('/steam-hero.jpg')
  useEffect(()=>{
    let active=true,url=''
    if(localStorage.wallpaper)void mediaStore('wallpaper').then(blob=>{
      if(active&&blob){url=URL.createObjectURL(blob);setArt(url)}
    }).catch(()=>{})
    return ()=>{active=false;if(url)URL.revokeObjectURL(url)}
  },[])
  return <figure className="setup-figure">
    <div className={'home-sample '+p.theme} style={{'--swatch':p.accent} as CSSProperties}>
      <img className={'sample-art'+(art[0]==='/'?' official':'')} src={art} alt="" style={{objectPosition:(localStorage.focusX??(localStorage.wallpaper?50:10))+'% '+(localStorage.focusY??50)+'%',filter:'brightness('+(1-p.shade/100)+')'}}/>
      <div className="sample-tint"/>
      <div className="sample-navigation"><img src="/mark.png" alt=""/><span>启动</span>版本下载　 模组中心　 设置</div>
      <div className="sample-hero">
        {p.showLogo&&<img src="/official-logo.png" alt="未知伤亡"/>}
        <div className="sample-version"><img src="/steam-game.jpg" alt=""/>Steam 正式版<CaretDown/></div>
        <div className="sample-play"><b><Play weight="fill"/>启动游戏</b><i><FolderOpen/></i></div>
        <div className="sample-profile"><SlidersHorizontal/>版本设置</div>
      </div>
    </div>
    <figcaption>首页实时预览</figcaption>
  </figure>
}
function ReleasePreview(){
  const [index,pick]=useState(0)
  const shots=[['/setup-home.jpg','启动首页'],['/setup-settings.jpg','外观与动画']]
  return <figure className="setup-figure">
    <button className="shot" aria-label="切换版本截图" onClick={()=>pick(1-index)}>
      <img key={index} src={shots[index][0]} alt={'版本截图 · '+shots[index][1]}/>
    </button>
    <figcaption>{shots.map((s,i)=><button key={s[0]} aria-pressed={i===index} onClick={()=>pick(i)}>{s[1]}</button>)}</figcaption>
  </figure>
}
const pause=(ms:number)=>new Promise<void>(resolve=>window.setTimeout(resolve,ms))
export function Setup({close}:{close:()=>void}){
  const [p,change]=useState(saved)
  const [page,go]=useState(0),[welcome,reveal]=useState(false)
  const [pending,lock]=useState(false),[finishing,finish]=useState(false),[error,warn]=useState('')
  const hasStarted=useRef(false)
  const reduced=useReducedMotion()||!p.motion
  const repeat=localStorage.setupComplete==='true'
  useEffect(()=>{
    if(desktop)void configureTray().catch(()=>{})
    const timer=window.setTimeout(()=>reveal(true),reduced||repeat?0:2650)
    return ()=>clearTimeout(timer)
  },[])
  async function chooseLanguage(lang:Preferences['language']) {
    if(pending||lang===p.language)return
    lock(true)
    try{await setLanguage(lang);change({...p,language:lang});warn('')}
    catch{warn('暂时无法加载语言包，请重试。')}
    finally{lock(false)}
  }
  async function enter(skip:boolean){
    if(hasStarted.current||pending)return
    hasStarted.current=true
    lock(true);warn('')
    try{
      if(skip){
        await setLanguage(localStorage.language||'zh-CN')
      }else{
        if(desktop&&p.trayClose)await configureTray()
        if(localStorage.language!==p.language)delete localStorage.translationTarget
        for(const [key,value] of Object.entries(p))localStorage.setItem(key,String(value))
        finish(true)
        await pause(reduced?450:2900)
      }
      localStorage.setupComplete='true'
      applyTheme()
      close()
    }catch(e){
      warn(typeof e==='string'?e:'无法保存偏好，请检查本地存储空间。')
      finish(false);lock(false);hasStarted.current=false
    }
  }
  const flag=(key:Flag,label:string,note?:string)=><div className="setup-choice" key={key}>
    <div>{label}{note&&<small>{note}</small>}</div>
    <Toggle label={label} on={p[key]} change={()=>change({...p,[key]:!p[key]})}/>
  </div>
  return <div className={'setup'+(reduced?' calm':'')+(page?' configuring':'')+(finishing?' finishing':'')} role="main" aria-label="启动器引导">
    <Waves still={!!reduced||!!page&&!finishing}/>
    {!finishing&&<div className="setup-top" data-tauri-drag-region>
      {page>0&&<div className="setup-title" data-tauri-drag-region><img src="/mark.png" alt=""/>未知伤亡启动器</div>}
      {desktop&&<div><button title="最小化" onClick={()=>void win?.minimize()}><Minus/></button><button title="关闭" onClick={()=>void win?.close()}><X/></button></div>}
    </div>}
    {finishing?<div className="setup-center final-center" role="status">
      <div className="setup-spin" aria-hidden="true"/><h1>正在完成程序配置</h1><p>马上就好</p>
    </div>:page===0?<div className={'setup-center hello'+(welcome?' ready':'')}>
      <h1 aria-label="Hi 你好">{p.language==='en'?'Hello':p.language==='ru'?'Привет':<>Hi<span>你好</span></>}</h1>
      {welcome&&<div className="hello-copy">
        <h2>欢迎使用未知伤亡启动器</h2>
        <p>跟随引导，选择语言、外观和启动方式。也可以跳过，稍后在设置里调整。</p>
        <div className="hello-actions">
          <button className="setup-secondary" disabled={pending} onClick={()=>void enter(true)}>跳过引导</button>
          <button className="setup-next" disabled={pending} onClick={()=>go(1)}>继续 <ArrowRightIcon/></button>
        </div>
      </div>}
    </div>:<div className="setup-body">
      <div className="setup-slide" key={page}>
        <div className="setup-left">
          <div className="chapter">{chapters[page-1]} <span>{'0'+page} / 04</span></div>
          <h1>{['','选择你的语言','喜欢哪种外观？','按你的习惯启动','一切就绪'][page]}</h1>
          {page===1&&<>
            <p>选择界面语言和模组翻译偏好。</p>
            <div className="setup-languages">
              {languages.map(([code,label])=><button key={code} aria-pressed={p.language===code} disabled={pending} onClick={()=>void chooseLanguage(code)}>
                <span translate="no">{label}</span>{p.language===code&&<Check weight="bold"/>}
              </button>)}
            </div>
            {flag('autoTranslateMods','自动翻译模组页面','由所选引擎翻译公开文字，译文保存在本机。')}
            {p.language!=='en'&&flag('modChinese','模组本地汉化','常用术语和配置注释在本机处理。')}
          </>}
          {page===2&&<>
            <div className="pick-theme">{['light','dark'].map((theme,i)=><button aria-pressed={p.theme===theme} key={theme} onClick={()=>change({...p,theme})}>{i?<MoonIcon/>:<SunIcon/>}{i?'黑色':'白色'}</button>)}</div>
            <div className="setup-choice">强调色<div className="setup-colors">{colors.map((color,i)=><button key={color} style={{backgroundColor:color}} aria-label={['海蓝','青柠','紫罗兰','琥珀','蔷薇','薄荷'][i]} aria-pressed={p.accent===color} onClick={()=>change({...p,accent:color})}>{p.accent===color&&<Check weight="bold"/>}</button>)}</div></div>
            <div className="setup-choice">背景暗度<Range label="背景暗度" value={p.shade} max={80} change={v=>change({...p,shade:v})}/></div>
            {flag('showLogo','显示游戏标志')}{flag('motion','界面动画')}
          </>}
          {page===3&&<>
            {flag('trayClose','关闭时隐藏到托盘','左键恢复，右键可退出启动器。')}
            {flag('minimize','启动游戏后最小化')}
            {flag('remember','记住上次选择的版本')}
            {flag('autoUpdate','自动检查 GitHub 新版本')}
            {flag('warmMods','提前加载热门模组')}
          </>}
          {page===4&&<>
            <p>未知伤亡启动器　v{current} · 正式版</p>
            <div className="setup-notes">
              <p>安装模组时，一并检查和安装所需依赖。</p>
              <p>阅读模组全文翻译，编辑配置时对照原文。</p>
              <p>导出整合包时，查看压缩进度与签名状态。</p>
            </div>
            <div className="setup-author"><img src="/author.jpg" alt="朱翎"/><div>朱翎<small>开发者　·　@YIRT66</small></div></div>
          </>}
        </div>
        {page===1?<div className="lingua-preview">
          <div className="lingua-glyph" translate="no">{p.language==='en'?'Aa':p.language==='ru'?'Я':p.language==='zh-TW'?'語':'语'}</div>
          <div><strong>{p.modChinese?'移动速度倍率':'MovementSpeedMultiplier'}</strong>
            <p>{p.modChinese?'默认值为 1，调高后移动更快。':'Default value is 1. Increase it to move faster.'}</p>
            <small>模组配置预览</small></div>
        </div>:page===2?<Sample prefs={p}/>:page===3?<div className="preference-preview">
          <div className="tray-picture"><img src="/mark.png" alt=""/><div><strong>未知伤亡启动器</strong>
            <small>{p.trayClose?'已隐藏到系统托盘':'关闭窗口时退出程序'}</small></div></div>
          <p>{p.remember?'自动选择上次使用的版本':'每次从默认版本开始'}<br/>{p.minimize?'进入游戏后收起窗口':'进入游戏后保留窗口'}</p>
        </div>:<ReleasePreview/>}
      </div>
      <div className="setup-bottom">
        <button className="setup-back" disabled={pending} onClick={()=>go(page-1)}><ArrowLeft/>上一步</button>
        <div className="step-dots" aria-label={'第 '+page+' 步，共 4 步'}>{chapters.map((c,i)=><i key={c} className={i+1===page?'here':''}/>)}</div>
        <div><button className="setup-skip" disabled={pending} onClick={()=>void enter(true)}>{repeat?'取消':'跳过引导'}</button>
          <button disabled={pending} className="setup-next" onClick={()=>page===4?void enter(false):go(page+1)}>{page===4?'完成':'继续'}{page===4?<Check/>:<ArrowRightIcon/>}</button>
        </div>
      </div>
    </div>}
    {error&&<div className="setup-error" role="alert">{error}</div>}
  </div>
}
