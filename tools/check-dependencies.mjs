import assert from 'node:assert/strict'
import {resolveRequirements} from '../src/dependencies.ts'

const req=(id,name='Mod '+id,notes='')=>({gameId:'8391',modId:String(id),modName:name,notes,externalRequirement:false})
const file=(fileId,name='File')=>({fileId,name,category:'MAIN',version:'1.0'})
const info=(files=[],children=[])=>({modFiles:files,mod:{modRequirements:{nexusRequirements:{nodes:children}}}})
const game={id:'4576490',mods:[],loader:'BepInEx'}
const pack={id:'BepInEx-BepInExPack',name:'BepInEx',version:'5.4.23'}
const core={id:'Jimmyking-CUCoreLib',name:'CUCoreLib',version:'1.2.0'}
const resolver={assets:[],installed:[],connected:false,author:id=>id===67,
  info:async id=>id===67?info([file(4600),file(3031)]):info([file(499)]),
  thunder:async name=>name===pack.id?[pack]:[pack,core]}
const external=name=>({...req(0,name),gameId:'0',externalRequirement:true})
const skin=[req(341,'CUCoreLib'),external('BepInEx 5.4.23.5'),req(341)]
const plan=await resolveRequirements({...game,loader:''},15,skin,resolver)
assert.deepEqual(plan.entries.map(e=>e.choices[0].item.package),[pack.id,core.id])
assert.equal((await resolveRequirements(game,15,skin,{...resolver,installed:[341]})).entries.length,0)
await assert.rejects(resolveRequirements({...game,mods:[{name:'Jimmyking-CUCoreLib-1.2.0',enabled:false}]},15,skin,resolver),/停用/)
for(const [id,expected] of [['4576490',4600],['4576510',3031]]){
  const plan=await resolveRequirements({...game,id},74,[req(67),external('Krokosha Multiplayer')],resolver)
  assert.equal(plan.entries.length,1)
  assert.deepEqual(plan.entries[0].choices.map(c=>c.item.file),[expected])
}
const optional=req(32,'RshLib','Optional')
const blocked=await resolveRequirements(game,40,[optional,req(32,'RshLib'),external('Website')],resolver)
assert.deepEqual(blocked.entries.map(e=>e.manual),[true,true])
const asset={kind:'mod',modId:32,fileId:499}
const server=await resolveRequirements(game,40,[req(32)],{...resolver,assets:[asset]})
assert.equal(server.entries[0].choices[0].item.asset,asset)
const graph={...resolver,connected:true,info:async id=>info([file(10),file(11)],id===2?[req(3)]:[])}
const nested=await resolveRequirements(game,1,[req(2),req(3)],graph)
assert.deepEqual(nested.entries.map(e=>e.id),[3,2])
assert.equal(nested.entries[1].choices.length,2)
await assert.rejects(resolveRequirements(game,3,[req(2)],graph),/循环/)
console.log('依赖递归、去重、冲突、已停用、加载器、正式版与试玩版、签名源及手动选择检查通过')
