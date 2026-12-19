import { useEffect, useRef, useState } from 'react'
import { X } from './icons'
type Request={body:string;title:string;accept:string;resolve:(ok:boolean)=>void}
let present:((r:Request)=>void)|undefined
export function ask(body:string,title='确认操作',accept='确认'):Promise<boolean>{
  return new Promise(resolve=>{if(present)present({body,title,accept,resolve});else resolve(false)})
}
export function ConfirmHost(){
  const [request,set]=useState<Request>()
  const el=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    present=r=>set(prev=>{prev?.resolve(false);return r})
    return ()=>{present=undefined}
  },[])
  useEffect(()=>{if(request)el.current?.showModal()},[request])
  if(!request)return null
  function finish(ok:boolean){el.current?.close();request?.resolve(ok);set(undefined)}
  return <dialog className="cu-confirm" ref={el} aria-label={request.title} onCancel={e=>{e.preventDefault();finish(false)}} onClick={e=>{if(e.target===el.current)finish(false)}}>
    <section><div className="heading"><h3>{request.title}</h3><button className="icon" aria-label="关闭提示" onClick={()=>finish(false)}><X/></button></div>
    <p>{request.body}</p><div className="buttons"><button className="outline" autoFocus onClick={()=>finish(false)}>取消</button><button className="primary" onClick={()=>finish(true)}>{request.accept}</button></div></section>
  </dialog>
}
