import { useEffect, useRef, useState, type CSSProperties } from 'react'
import { flushSync } from 'react-dom'
import { SunIcon } from '@phosphor-icons/react/Sun'
import { MoonIcon } from '@phosphor-icons/react/Moon'
import { ImageIcon } from '@phosphor-icons/react/Image'
import { SwatchesIcon } from '@phosphor-icons/react/Swatches'
import { UserCircleIcon } from '@phosphor-icons/react/UserCircle'
import { CloudIcon } from '@phosphor-icons/react/Cloud'
import { HeartbeatIcon } from '@phosphor-icons/react/Heartbeat'
import { ClockCounterClockwiseIcon } from '@phosphor-icons/react/ClockCounterClockwise'
import { CardsIcon } from '@phosphor-icons/react/Cards'
import { Check, Desktop, SlidersHorizontal, MusicNotes, PuzzlePiece, Package, Info as InfoIcon, Plug, GearSix, Archive, GlobeHemisphereWest, Play } from './icons'

export const iconFor=(label:string)=>({
  '启动与窗口':Desktop,'外观与动画':SwatchesIcon,'背景音乐':MusicNotes,'Nexus Mods':GlobeHemisphereWest,
  '下载记录':ClockCounterClockwiseIcon,'启动器插件':Plug,'服务器与更新':CloudIcon,'偏好管理':SlidersHorizontal,
  '关于启动器':InfoIcon,'版本概览':CardsIcon,'启动选项':Play,'画面设置':ImageIcon,'模组设置':PuzzlePiece,
  '存档管理':Archive,'加载器与整合包':Package,'角色皮肤':UserCircleIcon,'故障诊断':HeartbeatIcon
}[label] || GearSix)
type Theme='dark'|'light'
export function applyTheme(){
  const next=localStorage.theme==='light'?'light':'dark'
  document.documentElement.dataset.theme=next
  document.documentElement.style.colorScheme=next
}
let switching=false
function changeTheme(next:Theme,render:()=>void){
  if(switching || document.documentElement.dataset.theme===next)return
  const apply=()=>{localStorage.theme=next;applyTheme();flushSync(render);window.dispatchEvent(new Event('preferences'))}
  if(!document.startViewTransition || localStorage.motion==='false'||matchMedia('(prefers-reduced-motion: reduce)').matches){apply();return}
  switching=true
  document.documentElement.classList.add('theme-shift')
  const transition=document.startViewTransition(apply)
  void transition.finished.finally(()=>{switching=false;document.documentElement.classList.remove('theme-shift')})
}
export function ThemeControl({compact=false}:{compact?:boolean}){
  const [theme,set]=useState<Theme>(localStorage.theme==='light'?'light':'dark')
  useEffect(()=>{
    const update=()=>set(localStorage.theme==='light'?'light':'dark')
    window.addEventListener('preferences',update)
    return ()=>window.removeEventListener('preferences',update)
  },[])
  if(compact)return <button className="quick-theme" title={theme==='light'?'切换到黑色主题':'切换到白色主题'} onClick={()=>changeTheme(theme==='light'?'dark':'light',()=>set(theme==='light'?'dark':'light'))}>{theme==='light'?<MoonIcon/>:<SunIcon/>}</button>
  return <div className="segment theme-choices" aria-label="界面主题">{(['light','dark'] as const).map(t=><button key={t} aria-pressed={theme===t} onClick={()=>changeTheme(t,()=>set(t))}>{t==='light'?<SunIcon/>:<MoonIcon/>}{t==='light'?'白色':'黑色'}</button>)}</div>
}
export function Range({label,value,min=0,max=100,step=1,unit='%',change}:{label:string;value:number;min?:number;max?:number;step?:number;unit?:string;change:(n:number)=>void}){
  return <div className="range-field"><input aria-label={label} type="range" min={min} max={max} step={step} value={value} style={{'--fill':(value-min)*100/(max-min)+'%'} as CSSProperties} onChange={e=>change(+e.target.value)}/><output>{value}{unit}</output></div>
}
export function ColorChoices({change}:{change:(c:string)=>void}){
  const color=localStorage.accent||'#82c8ff'
  return <div className="tints">{['#82c8ff','#b3e998','#bea8ff','#f3ba70','#fb94b2','#70daca'].map(c=><button key={c} className="tint" aria-label={'使用主题色 '+c} aria-pressed={color===c} style={{backgroundColor:c}} onClick={()=>change(c)}>{color===c && <Check size={15} weight="bold"/>}</button>)}
    <label className="custom-tint" title="自定义主题色"><input type="color" aria-label="自定义主题色" value={color} onChange={e=>change(e.target.value)}/></label></div>
}
export function Segmented({label,values,value,change}:{label:string;values:string[][];value:string;change:(s:string)=>void}){
  return <div className="segment" aria-label={label}>{values.map(([key,name])=><button type="button" key={key} aria-pressed={key===value} onClick={()=>change(key)}>{name}</button>)}</div>
}
export function Toggle({label,on,change}:{label:string;on:boolean;change:()=>void}){
  const start=useRef<number|undefined>(undefined)
  const skip=useRef(false)
  const [drag,offset]=useState<number>()
  return <button type="button" role="switch" className="toggle" aria-label={label} aria-checked={on}
    onPointerDown={e=>{e.currentTarget.setPointerCapture(e.pointerId);start.current=e.clientX;skip.current=false}}
    onPointerMove={e=>{if(start.current!==undefined && Math.abs(e.clientX-start.current)>3)offset(Math.max(0,Math.min(18,(on?18:0)+e.clientX-start.current)))}}
    onPointerCancel={()=>{start.current=undefined;offset(undefined)}}
    onPointerUp={()=>{if(drag!==undefined){skip.current=true;if((drag>9)!==on)change()}offset(undefined);start.current=undefined}}
    onClick={e=>{if(!skip.current||!e.detail)change();skip.current=false}}>
    <i style={drag===undefined?undefined:{transform:'translateX('+drag+'px)',transition:'none'}}/></button>
}
