import {useEffect,useState} from 'react'
import {Dialog} from './Panels'
import {authorFile} from './AuthorFiles'
import {Choice} from './Choice'
import {call, type Game,type Pack} from './api'
import {getFeed} from './Server'
import {publicData} from './CatalogCache'
import {resolveRequirements,sourceName,type ModInfo,type Requirement,type Source,type Plan} from './dependencies'
import {Package,CheckCircle} from './icons'
import {ui} from './locale'

type Review={id:number;plan:Plan;game:Game;main?:Source;name:string;done:(selection?:Source[])=>void}
let present:((review:Review)=>void)|undefined
export function ReviewHost(){
  const [review,set]=useState<Review>(),[selected,choose]=useState<Record<number,number>>({})
  useEffect(()=>{
    present=r=>{choose({});set(r)}
    return ()=>{present=undefined}
  },[])
  if(!review)return null
  const {plan,main,name,game,done}=review
  const items=plan.entries.flatMap((e,i)=>e.choices[selected[i]??(e.choices.length===1?0:-1)]?.item??[])
  const blocked=plan.entries.some((e,i)=>e.manual||e.choices.length>1&&!e.choices[selected[i]])
  function finish(result?:Source[]){set(undefined);done(result)}
  return <Dialog title="检查安装清单" close={()=>finish()}>
    <div className="dependency-plan">
      <p>{ui('安装到')}　{game.name} · {game.loader||'BepInEx'}</p>
      {main&&<div className="dep-line"><Package/><div><strong translate="no">{name}</strong><small>{sourceName(main)}</small></div></div>}
      {plan.found.length>0&&<div className="dep-line ok"><CheckCircle/><div>{ui('已就绪')}　{plan.found.join(' · ')}</div></div>}
      {plan.entries.map((e,i)=><div key={i} className="dep-line"><Package/><div>
        <strong translate="no">{e.title}</strong>
        {e.choices.length===1?<small>{e.choices[0].title}</small>:e.choices.length>1?<Choice aria-label={e.title} value={selected[i]??-1} onChange={v=>choose({...selected,[i]:Number(v)})}>
          <option value="-1">请选择依赖版本</option>
          {e.choices.map((c,j)=><option key={j} value={j}>{c.title}</option>)}</Choice>:<small>{e.optional?'可选依赖，已跳过':'需要手动安装'}</small>}
        {e.note&&<small translate="no">{e.note}</small>}</div>
        {e.manual&&e.id>0&&<button className="outline" onClick={()=>void call('nexus_page',{modId:e.id,files:true}).catch(()=>{})}>查看文件</button>}
      </div>)}
      {game.loader==='CML'&&<p>沿用 CML 加载这些包，不会替换现有加载器。部分插件需要原生 BepInEx。</p>}
      {plan.entries.some(e=>e.manual)&&<p>有依赖无法自动获取。请核对作者说明，手动补齐后再安装主模组。</p>}
      {!main&&!items.length&&!blocked&&<p>没有缺少的依赖。 <button className="link" onClick={()=>{finish();void call('nexus_page',{modId:review.id,files:true}).catch(()=>{})}}>查看文件</button></p>}
      <div className="buttons"><button className="outline" onClick={()=>finish()}>取消</button>
        {!main&&(blocked||items.length>0)&&<small>这里只安装依赖。主模组请从文件页下载。</small>}
        <button className="primary" disabled={blocked||!items.length&&!main} onClick={()=>finish(main?[...items,main]:items)}>{items.length?'一键安装':'确认安装'}</button>
      </div>
    </div>
  </Dialog>
}

export async function installWithDependencies(game:Game,id:number,name:string,main?:Source,requirements?:Requirement[]){
  let catalog: Promise<Pack[]>|undefined
  const info=(modId:number)=>publicData<ModInfo>('detail:'+modId,()=>call('nexus_detail',{modId}),900000)
  const explicit=()=>id===15?[{gameId:'8391',modId:'341',modName:'CUCoreLib',notes:'',externalRequirement:false}]:id===67?[]:null
  const reqs=requirements??explicit()??(await info(id)).mod.modRequirements?.nexusRequirements?.nodes??[]
  const [installed,connected,assets]=await Promise.all([
    call<number[]>('known_dependencies',{id:game.id}),
    call<boolean>('nexus_credentials').catch(()=>false),
    getFeed().then(f=>f.assets).catch(()=>[])
  ])
  const plan=await resolveRequirements(game,id,reqs,{
    installed,connected,assets,author:(m,f)=>!!authorFile(m,f),info,
    async thunder(key){
      const list=await (catalog??=call<Pack[]>('catalog'))
      if(!list.some(p=>p.id===key))throw Error('找不到依赖 '+key)
      return call<Pack[]>('preview',{id:game.id,package:key})
    }
  })
  const selection=await new Promise<Source[]|undefined>(done=>{
    if(present)present({id,game,plan,main,name,done})
    else done(undefined)
  })
  if(!selection)return false
  await call('install_mod_batch',{id:game.id,items:selection,server:localStorage.server||''})
  return true
}
