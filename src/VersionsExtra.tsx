import {PackPanel} from './PackPanel'
import { ask } from './Confirm'
import { useEffect, useState } from 'react'
import { bytes, call, desktop, loaderId, type Pack } from './api'
import { record } from './Preferences'
import { getFeed, type Asset } from './Server'
import { DownloadSimple, Archive, ArrowSquareOut, FolderOpen } from './icons'
import type {Actions} from './main'

export const historical=[
  ['正式版','2026-11-14','5370764972064754355'],
  ['正式版','2026-11-11','4259866568700524104'],
  ['正式版','2026-11-09','7864174436108981140'],
  ['正式版','oldver 分支','1715356757839010553'],
  ['试玩版','2026-08-17','419854421620503848'],
  ['试玩版','2026-06-04','5427298816966176308'],
  ['试玩版','2026-04-23','6323647739931699181'],
  ['试玩版','2026-04-20','3822928931536691632'],
  ['试玩版','2026-04-20','730400884583691018']
]
export const officialIcon=(id:string)=>id==='4576510'?'/steam-demo.jpg':id==='4576490'?'/steam-game.jpg':'/mark.png'
function useAssets(kind:string){
  const [assets,set]=useState<Asset[]>([])
  useEffect(()=>{let active=true;if(desktop)void getFeed().then(f=>{if(active)set(f.assets.filter(a=>a.kind===kind))}).catch(()=>{});return ()=>{active=false}},[kind])
  return assets
}
export function LoaderPanel(state:Pick<Actions,'game'|'task'|'refresh'|'choose'|'go'>){
  const {game,task,refresh}=state
  const cml=useAssets('cml')[0]
  const ready=['CML','BepInEx'].includes(game.loader)
  const disabled=!game.path || !!game.loader
  async function bundle(){
    if(!await ask('将启动所选 CML 包里的安装程序。请只选择可信的原始发行包。'))return
    void task('安装 CML',async()=>{
      if(await call<boolean>('bundle_action',{id:game.id,action:'cml',configs:false})){
        await refresh();return 'CML 安装器已完成'
      }
    })
  }
  function installB(){
    void task('检测 BepInEx 版本',async()=>{
      const all=await call<Pack[]>('catalog')
      const loader=all.find(p=>p.id===loaderId)
      if(!loader)throw Error('未找到 BepInExPack。')
      if(!await ask('从 Thunderstore 安装 BepInExPack '+loader.version+' 到 '+game.name+'？'))return
      await call('install',{id:game.id,package:loader.id,approved:[loader.id+'-'+loader.version]})
      await refresh();record('BepInEx '+loader.version,game.name,'已安装');return '已安装 BepInEx'
    })
  }
  return <>
    <p>{game.loader==='冲突'?'检测到两套加载器，请先处理冲突。':ready?'当前使用 '+game.loader+'。要更换加载器，请先使用原安装器卸载，或为另一套加载器添加独立版本。':'请为已安装的干净游戏版本选择一套加载器。'}</p>
    <div className="setting"><div><h3>Casualties Mod Loader</h3><p>CML · 支持 Mods 目录、ZIP 和 Lua 模组</p></div>
      <div className="tools wrap">{cml && <button className="primary" disabled={disabled} onClick={()=>void task('下载并安装 CML',async()=>{
        if(!await ask('从已配置的服务器下载并运行 CML '+cml.version+' 安装器？'))return
        await call('server_install',{id:game.id,asset:cml,server:localStorage.server||''});await refresh();return 'CML 安装器已完成'
      })}>安装 {cml.version}</button>}
      <button className="outline" disabled={disabled} onClick={()=>bundle()}>{game.loader==='CML'?'已安装':'本地发行包'}</button></div></div>
    <div className="setting"><div><h3>BepInExPack</h3><p>从 Thunderstore 获取加载器与核心组件</p></div><button className="outline" disabled={disabled} onClick={installB}>{game.loader==='BepInEx'?'已安装':'下载安装'}</button></div>
    <PackPanel {...state}/>
  </>
}
