import { ask } from './Confirm'
import { useEffect,useRef,useState } from 'react'
import type { Game,Page } from './api'
import type { Result } from './engine'
import { ArrowLeft, CaretRight, Plus } from './icons'

type Extension={name:string;code:string;settings:string;enabled:boolean}
const sample:Extension={name:'出发前检查',enabled:false,settings:'{\n  "greeting": "准备下潜"\n}',code:[
  'const count = ctx.mods.filter(m => m.enabled).length',
  'return {',
  '  title: ctx.settings.greeting,',
  '  text: ctx.name + " · " + (ctx.loader || "原版") + " · 已启用 " + count + " 个模组",',
  '  target: "saves",',
  '  accent: "#a7d9ff"',
  '}'
].join('\n')}
function list():Extension[]{return JSON.parse(localStorage.cuPlugins||'[]')}
export function exportJSON(filename:string,obj:unknown){
  const url=URL.createObjectURL(new Blob([JSON.stringify(obj,null,2)],{type:'application/json'}))
  const a=document.createElement('a');a.href=url;a.download=filename;a.click()
  setTimeout(()=>URL.revokeObjectURL(url),5000)
}
async function execute(p:Extension,g:Game){return (await import('./engine')).runPlugin(p.code,g,p.settings)}
export function PluginHome({game,go}:{game:Game;go:(p:Page)=>void}){
  const [items,set]=useState<Result[]>([])
  const [rev,change]=useState(0)
  useEffect(()=>{
    const update=()=>change(v=>v+1)
    window.addEventListener('plugins-change',update)
    return ()=>window.removeEventListener('plugins-change',update)
  },[])
  useEffect(()=>{
    let active=true
    const tasks=list().filter(p=>p.enabled).slice(0,12).map(p=>execute(p,game))
    void Promise.allSettled(tasks).then(res=>{if(active)set(res.flatMap(v=>v.status==='fulfilled'?[v.value]:[]))})
    return ()=>{active=false}
  },[game,rev])
  return items.length?<div className="widgets">{items.map((item,i)=><button className="widget" key={i} style={{borderLeftColor:item.accent}} onClick={()=>{
    if(item.target==='saves'){sessionStorage.profileTab='4';go('profile')}else go(item.target)
  }}><span><strong style={{color:item.accent}}>{item.title}</strong><small>{item.text}</small></span><CaretRight/></button>)}</div>:null
}
export function Plugins({game}:{game:Game}){
  const [plugins,set]=useState(list)
  const [draft,edit]=useState<Extension>(),[index,at]=useState(-1),[output,log]=useState('')
  const picker=useRef<HTMLInputElement>(null)
  function save(next:Extension[]){
    if(next.length>12){log('最多可保存 12 个插件。');return}
    localStorage.cuPlugins=JSON.stringify(next);set(next);window.dispatchEvent(new Event('plugins-change'))
    edit(undefined);log('')
  }
  function start(p:Extension,i=-1){at(i);edit({...p});log('')}
  async function test(store:boolean){
    if(!draft)return
    try{
      if(!draft.name.trim())throw Error('请填写插件名称。')
      const result=await execute(draft,game)
      if(store)save(index===-1?[...plugins,draft]:plugins.map((p,i)=>i===index?draft:p))
      else log(JSON.stringify(result,null,2))
    }catch(e){log('运行失败 · '+String(e))}
  }
  if(draft)return <div className="plugin-editor">
    <button className="link" onClick={()=>edit(undefined)}><ArrowLeft/>返回插件列表</button>
    <label className="field">插件名称<input value={draft.name} maxLength={40} onChange={e=>edit({...draft,name:e.target.value})}/></label>
    <p>在独立 QuickJS 环境中编写 JavaScript。ctx 提供 name、loader、build、installed、mods、hour、settings。返回 title、text、accent 和 target，目标可选 profile、saves、mods、settings、versions。</p>
    <label className="field">脚本<textarea spellCheck={false} value={draft.code} onChange={e=>edit({...draft,code:e.target.value})}/></label>
    <label className="field">自定义参数 · JSON<textarea className="parameters" spellCheck={false} value={draft.settings} onChange={e=>edit({...draft,settings:e.target.value})}/></label>
    <div className="tools wrap"><button className="outline" onClick={()=>void test(false)}>试运行</button><button className="primary" onClick={()=>void test(true)}>校验并保存</button></div>
    {output && <pre className="plugin-help">{output}</pre>}
  </div>
  return <>
    <div className="tools wrap"><button className="primary" onClick={()=>start(sample)}><Plus/>从示例新建</button><button className="outline" onClick={()=>picker.current?.click()}>导入插件</button></div>
    <input ref={picker} hidden type="file" accept=".json" onChange={async e=>{
      const file=e.target.files?.[0];e.target.value=''
      if(!file)return
      try{
        if(file.size>160000)throw Error('文件过大')
        const obj=JSON.parse(await file.text())
        if(!obj||typeof obj.name!=='string'||typeof obj.code!=='string'||typeof obj.settings!=='string')throw Error('格式错误')
        start({name:obj.name.slice(0,40),code:obj.code,settings:obj.settings,enabled:false})
      }catch{log('无法读取此插件，请选择导出的插件 JSON 文件。')}
    }}/>
    <p>创建自己的启动页组件，读取当前版本和模组状态，设置文字、颜色和快捷入口。保存后手动启用。脚本没有文件、网络或账号权限。</p>
    {output && <p className="error">{output}</p>}
    {plugins.map((p,i)=><div className="setting" key={i}><div><h3>{p.name}</h3><p>{p.enabled?'已启用':'已停用'}</p></div><div className="tools wrap">
      <button className="link" onClick={()=>start(p,i)}>编辑</button><button className="link" onClick={()=>exportJSON(p.name+'.cu.json',p)}>导出</button><button className="link archive" onClick={async()=>{if(await ask('删除插件「'+p.name+'」？'))save(plugins.filter((_,j)=>i!==j))}}>删除</button>
      <button className="toggle" role="switch" aria-label={p.name} aria-checked={p.enabled} onClick={()=>save(plugins.map((item,j)=>i===j?{...p,enabled:!p.enabled}:item))}><i/></button></div></div>)}
    {!plugins.length && <div className="empty">还没有插件。新建示例后可以直接试运行。</div>}
  </>
}
