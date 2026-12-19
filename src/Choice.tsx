import { Children, isValidElement, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { CaretDown, Check } from './icons'
import './choice.css'

type Item={value:string;label:string;group?:string}
type Props={value:string|number;onChange:(value:string)=>void;children:ReactNode;'aria-label'?:string;title?:string;disabled?:boolean;className?:string}
function items(nodes:ReactNode,group?:string):Item[]{
  return Children.toArray(nodes).flatMap(child=>{
    if(!isValidElement<{children:ReactNode;label?:string;value?:string|number}>(child))return []
    if(child.type==='optgroup')return items(child.props.children,child.props.label)
    const label=Children.toArray(child.props.children).join('')
    return [{label,value:String(child.props.value??label),group}]
  })
}

// 选项层挂到应用根节点，避开滚动区域的裁切和 WebView2 系统菜单。
export function Choice({value,onChange,children,disabled,title,className,'aria-label':label}:Props){
  const list=items(children)
  const index=Math.max(0,list.findIndex(i=>i.value===String(value)))
  const [open,show]=useState(false),[cursor,move]=useState(index)
  const id=useId()
  const trigger=useRef<HTMLButtonElement>(null),box=useRef<HTMLDivElement>(null)
  const typing=useRef({last:0,text:''})
  const current=list[index]
  function toggle(){move(index);show(!open)}
  function choose(i:number){
    const item=list[i]
    show(false)
    trigger.current?.focus({preventScroll:true})
    if(item && item.value!==String(value))onChange(item.value)
  }
  useLayoutEffect(()=>{
    if(!open || !box.current || !trigger.current)return
    const menu=box.current,button=trigger.current
    if(menu.hasAttribute('popover') && !menu.matches(':popover-open'))menu.showPopover()
    const place=()=>{
      const r=button.getBoundingClientRect()
      const gap=6,edge=10
      const below=innerHeight-r.bottom-gap-edge,above=r.top-gap-edge
      menu.style.minWidth=Math.max(160,r.width)+'px'
      const up=below<Math.min(menu.scrollHeight,310) && above>below
      menu.style.maxHeight=Math.max(80,Math.min(350,up?above:below))+'px'
      menu.style.top=(up?r.top-menu.offsetHeight-gap:r.bottom+gap)+'px'
      menu.style.left=Math.max(edge,Math.min(r.left,innerWidth-menu.offsetWidth-edge))+'px'
      menu.style.transformOrigin=up?'bottom':'top'
    }
    const outside=(e:Event)=>{if(!menu.contains(e.target as Node)&&!button.contains(e.target as Node))show(false)}
    const close=()=>show(false)
    place()
    document.addEventListener('pointerdown',outside,true)
    document.addEventListener('scroll',outside,true)
    window.addEventListener('resize',close)
    window.addEventListener('blur',close)
    return ()=>{
      document.removeEventListener('pointerdown',outside,true)
      document.removeEventListener('scroll',outside,true)
      window.removeEventListener('resize',close)
      window.removeEventListener('blur',close)
    }
  },[open])
  useLayoutEffect(()=>{
    const menu=box.current,item=menu?.querySelector<HTMLElement>('[data-cursor=true]')
    if(!open||!menu||!item)return
    const r=item.getBoundingClientRect(),bounds=menu.getBoundingClientRect()
    if(r.top<bounds.top+5)menu.scrollTop-=bounds.top+5-r.top
    else if(r.bottom>bounds.bottom-5)menu.scrollTop+=r.bottom-bounds.bottom+5
  },[open,cursor])
  function keyboard(e:KeyboardEvent<HTMLButtonElement>){
    if(e.key==='Tab'){show(false);return}
    if(e.key==='Escape'){
      if(open){e.stopPropagation();e.preventDefault();show(false)}
      return
    }
    if(e.key==='Enter'||e.key===' '){
      e.preventDefault();if(open)choose(cursor);else toggle()
      return
    }
    const pos=open?cursor:index
    let next=pos
    if(e.key==='ArrowDown')next=Math.min(pos+1,list.length-1)
    else if(e.key==='ArrowUp')next=Math.max(pos-1,0)
    else if(e.key==='Home')next=0
    else if(e.key==='End')next=list.length-1
    else if(e.key.length===1 && !e.ctrlKey && !e.altKey && !e.metaKey){
      const now=Date.now(),q=typing.current
      q.text=(now-q.last<750?q.text:'')+e.key.toLowerCase();q.last=now
      next=list.findIndex(i=>i.label.toLowerCase().startsWith(q.text))
      if(next<0)return
    }else return
    e.preventDefault();show(true);move(next)
  }
  return <>
    <button ref={trigger} type="button" role="combobox" aria-haspopup="listbox" aria-expanded={open}
      aria-controls={open?id:undefined} aria-activedescendant={open?id+'-'+cursor:undefined}
      className={'cu-choice '+(className||'')} aria-label={label||title||current?.label}
      title={title||current?.label} disabled={disabled||!list.length} onClick={toggle} onKeyDown={keyboard}>
      <span>{current?.label}</span><CaretDown size={14} weight="bold"/>
    </button>
    {open && createPortal(<div className="cu-menu" popover={typeof HTMLElement!=='undefined'&&'showPopover' in HTMLElement.prototype?'manual':undefined} ref={box} role="listbox" aria-label={label||title} id={id} onMouseDown={e=>e.preventDefault()}>
      {list.map((item,i)=><div key={i}>
        {item.group && item.group!==list[i-1]?.group && <div className="cu-group">{item.group}</div>}
        <div id={id+'-'+i} role="option" aria-selected={i===index} data-cursor={cursor===i}
          onPointerMove={e=>{if(e.pointerType==='mouse' && (e.movementX||e.movementY))move(i)}} onClick={()=>choose(i)}>
          <span>{item.label}</span>{i===index && <Check weight="bold" size={15}/>}
        </div>
      </div>)}
    </div>,trigger.current?.closest('dialog,.app')||document.body)}
  </>
}
