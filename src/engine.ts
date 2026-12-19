import variant from '@jitl/quickjs-wasmfile-release-sync'
import wasmLocation from '@jitl/quickjs-wasmfile-release-sync/wasm?url'
import { newQuickJSWASMModuleFromVariant, newVariant, shouldInterruptAfterDeadline } from 'quickjs-emscripten-core'
import type { Game } from './api'
const engine=newQuickJSWASMModuleFromVariant(newVariant(variant,{wasmLocation}))
export type Result={title:string;text:string;target:'profile'|'mods'|'saves'|'settings'|'versions';accent?:string}
export async function runPlugin(code:string,game:Game,settings:string):Promise<Result>{
  if(code.length>32000||settings.length>4000)throw Error('插件代码或参数过长。')
  const runtime=await engine
  const context={name:game.name,loader:game.loader,build:game.build,installed:!!game.path,mods:game.mods.map(m=>({name:m.name,enabled:m.enabled})),settings:JSON.parse(settings),hour:new Date().getHours()}
  const script='"use strict";JSON.stringify((function(ctx){\n'+code+'\n})('+JSON.stringify(context)+'))'
  const raw=runtime.evalCode(script,{memoryLimitBytes:4*1024*1024,shouldInterrupt:shouldInterruptAfterDeadline(Date.now()+65),maxStackSizeBytes:128*1024})
  if(typeof raw!=='string'||raw.length>5000)throw Error('请返回包含 title 和 text 的对象。')
  const output=JSON.parse(raw)
  if(!output || typeof output.title!=='string'||typeof output.text!=='string')throw Error('插件的 title 和 text 必须是文本。')
  return {title:output.title.slice(0,42),text:output.text.slice(0,190),target:['profile','mods','saves','settings','versions'].includes(output.target)?output.target:'profile',accent:typeof output.accent==='string' && /^#[a-f0-9]{6}$/i.test(output.accent)?output.accent:undefined}
}
