import type {Game,Pack} from './api'
import type {Asset} from './Server'

export type Requirement={gameId:string;modId:string;modName:string;notes:string;externalRequirement:boolean}
export type FileInfo={fileId:number;category:string;version:string;name:string}
export type ModInfo={mod:{modRequirements?:{nexusRequirements?:{nodes:Requirement[]}}};modFiles:FileInfo[]}
export type Source={source:'author'|'nexus';id:number;file:number}|{source:'server';asset:Asset}|{source:'thunder';package:string;version:string}
export type Candidate={title:string;item:Source}
export type Entry={id:number;title:string;choices:Candidate[];note?:string;manual?:boolean;optional?:boolean}
export type Plan={entries:Entry[];found:string[]}
type Resolver={
  info:(id:number)=>Promise<ModInfo>;thunder:(name:string)=>Promise<Pack[]>
  installed:number[];connected:boolean;assets:Asset[];author:(id:number,file:number)=>boolean
}

export async function resolveRequirements(game:Game,root:number,reqs:Requirement[],api:Resolver):Promise<Plan>{
  const seen=new Set([root]),stack=new Set([root]),packages=new Set<string>()
  const plan:Plan={entries:[],found:[]}
  const add=(entry:Entry)=>{
    if(plan.entries.length>=32)throw Error('依赖数量超过限制。')
    plan.entries.push(entry)
  }
  async function thunder(key:string) {
    if(packages.has(key))return
    const list=await api.thunder(key)
    if(!list.length)throw Error('找不到依赖 '+key)
    for(const p of list){
      if(packages.has(p.id))continue
      packages.add(p.id)
      add({id:0,title:p.name,choices:[{title:'Thunderstore · '+p.version,item:{source:'thunder',package:p.id,version:p.version}}]})
    }
  }
  if(!game.loader)await thunder('BepInEx-BepInExPack')
  else if(game.loader==='冲突')throw Error('检测到两套加载器，请先处理冲突。')
  else plan.found.push(game.loader)
  const normal=(s:string)=>s.toLowerCase().replace(/(?:\.zip|\.dll)$/i,'').replace(/[^a-z0-9]/g,'')
  const external=new Set<string>()
  async function visit(r:Requirement,level:number){
    const id=Number(r.modId),title=r.modName||'Nexus #'+id
    if(level>12||seen.size>32)throw Error('依赖数量超过限制。')
    if((id===918&&Number(r.gameId)===8391)||r.externalRequirement&&/^bepinex(?:\s+5[\d.]*)?$/i.test(title))return
    if(r.externalRequirement||Number(r.gameId)!==8391||!Number.isSafeInteger(id)||id<=0){
      if(external.has(title))return
      external.add(title)
      if(/krokosha multiplayer/i.test(title)&&(reqs.some(d=>Number(d.modId)===67)||api.installed.includes(67)))return
      add({id:0,title,choices:[],manual:true,note:r.notes})
      return
    }
    if(stack.has(id))throw Error('发现循环依赖 · '+title)
    if(seen.has(id))return
    const existing=game.mods.find(m=>
      (normal(title).length>2&&normal(m.name)===normal(title))||
      (id===341&&/^jimmyking-cucorelib(?:-|\.|$)/i.test(m.name))||
      (id===67&&/^(?:together|krokmp)(?:\.zip)?$/i.test(m.name))||
      new RegExp('^mod-'+id+'-\\d+-','i').test(m.name))
    if(existing&&!existing.enabled)throw Error('请先启用已停用的模组 · '+existing.name)
    if(existing||api.installed.includes(id)){seen.add(id);plan.found.push(title);return}
    const optional=/\b(optional|recommended only|not required)\b/i.test(r.notes||'')
    if(optional){
      if(!plan.entries.some(e=>e.id===id))add({id,title,note:r.notes,choices:[],optional:true})
      return
    }
    seen.add(id)
    plan.entries=plan.entries.filter(e=>!e.optional||e.id!==id)
    // CUCoreLib 的稳定版由同一作者在 Thunderstore 发布。明确要求 nightly 时不替换。
    if(id===341&&!/nightly/i.test(r.notes||'')){
      try{await thunder('Jimmyking-CUCoreLib');return}catch{ /* 继续检查 Nexus 或已签名的服务器文件 */ }
    }
    stack.add(id)
    const data=await api.info(id)
    for(const nested of data.mod.modRequirements?.nexusRequirements?.nodes??[])await visit(nested,level+1)
    stack.delete(id)
    const files=data.modFiles.filter(f=>f.category==='MAIN'&&
      !(id===67&&((game.id==='4576490'&&f.fileId===3031)||(game.id==='4576510'&&f.fileId===4600)))&&
      !(game.id==='4576490'&&/\bdemo\b/i.test(f.name))&&!(game.id==='4576510'&&/\bfull\s?game\b/i.test(f.name))&&
      (!/nightly/i.test(r.notes||'')||/nightly/i.test(f.name)))
    const choices:Candidate[]=[]
    for(const f of files){
      const file=f.fileId,asset=api.assets.find(a=>a.kind==='mod'&&a.modId===id&&a.fileId===file)
      const item:Source|undefined=asset?{source:'server',asset}:api.author(id,file)?{source:'author',id,file}:api.connected?{source:'nexus',id,file}:undefined
      if(item)choices.push({title:f.name+' · '+f.version+' · '+sourceName(item),item})
    }
    add({id,title,choices,manual:!choices.length,note:r.notes})
  }
  for(const r of reqs)await visit(r,0)
  return plan
}
export function sourceName(item:Source){
  return {server:'分发服务器',nexus:'Nexus Mods',author:'GitHub',thunder:'Thunderstore'}[item.source]
}
