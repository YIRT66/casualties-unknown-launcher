import { Choice } from './Choice'
import { ask } from './Confirm'
import { useEffect, useState } from 'react'
import { bytes, call, desktop, loaderId, type Pack } from './api'
import { record } from './Preferences'
import { getFeed, type Asset } from './Server'
import { DownloadSimple, Archive, ArrowSquareOut, FolderOpen } from './icons'
import type {Actions} from './main'

const historical=[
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
export function VersionsExtra({task,refresh,choose,go}:Pick<Actions,'task'|'refresh'|'choose'|'go'>){
  const assets=useAssets('game')
  const [index,setIndex]=useState(1)
  const demo=historical[index][0]==='试玩版'
  const app=demo?'4576510':'4576490',depot=demo?'4576511':'4576491'
  const command='download_depot '+app+' '+depot+' '+historical[index][2]
  return <>
    {assets.length>0 && <h3 className="section-title">服务器版本库</h3>}
    {assets.map(a=><div key={a.id} className="row version-row"><img className="game-tile" src="/mark.png" alt=""/><div className="details"><h3>{a.name}</h3><p>{a.notes||a.version} · {bytes(a.size)}</p></div>
      <button className="primary" onClick={()=>void task('正在下载独立版本',async()=>{
        const key=await call<string|null>('server_install',{id:'',asset:a,server:localStorage.server||''})
        if(key){await refresh();choose(key);record(a.name,'版本库','安装成功');go('home');return '已添加 '+a.name}
      })}><DownloadSimple/>下载并安装</button></div>)}
    <h3 className="section-title">历史版本</h3>
    <div className="row version-row"><img className="game-tile" src={officialIcon(app)} alt=""/><div className="details"><h3>Steam 历史构建</h3><p>使用自己的 Steam 授权，单独下载到 content 目录</p></div>
      <Choice aria-label="历史版本" value={index} onChange={choice=>setIndex(Number(choice))}>{historical.map(([name,date,id],i)=><option key={id} value={i}>{name} · {date}{i>=7?' · '+id.slice(-4):''}</option>)}</Choice>
      <button className="primary" onClick={()=>void task('准备 Steam 下载',async()=>{
        await navigator.clipboard.writeText(command);await call('steam_console');record(historical[index].slice(0,2).join(' · '),'Steam 历史版本','已复制下载命令')
        return '已复制命令，在 Steam 控制台粘贴并回车即可开始下载。'
      })}>复制命令并打开</button></div>
    <details className="fold historical"><summary>如何安装历史构建？</summary>
      <p>在 Steam 控制台粘贴下方命令并回车，等待出现 Depot download complete。Steam 可能限制部分历史构建。</p><pre>{command}</pre>
      <p>下方按钮会复制 Steam 中的 steamapps\content\app_{app}\depot_{depot}，并按所选清单编号命名。请先核对控制台的下载结果，避免把上次下载的构建当作当前版本。</p>
      <button className="outline" onClick={()=>void task('复制并注册历史版本',async()=>{
        if(!await ask('确认 Steam 已完成当前选中的清单 '+historical[index][2]+'？'))return
        const key=await call<string|null>('add_game',{mode:'depot',name:app,url:historical[index][2]})
        if(key){await refresh();choose(key);record(historical[index].slice(0,2).join(' · '),'Steam 历史版本','已导入独立目录');go('home');return '历史版本已添加'}
      })}><FolderOpen/>检测并导入已下载构建</button>
    </details>
    <div className="row version-row"><img className="game-tile" src="/mark.png" alt=""/><div className="details"><h3>独立试玩版 <small>v5.1</small></h3><p>Orsoniks · itch.io · 286 MB　下载后可导入 ZIP</p></div>
      <button className="outline" onClick={()=>void task('打开作者发布页',async()=>{await call('official_demo')})}>获取旧版 <ArrowSquareOut/></button></div>
  </>
}

export function LoaderPanel({game,task,refresh}:Pick<Actions,'game'|'task'|'refresh'>){
  const cml=useAssets('cml')[0]
  const [configs,include]=useState(false)
  const ready=['CML','BepInEx'].includes(game.loader)
  const disabled=!game.path || !!game.loader
  async function bundle(action:string){
    if(action==='import' && !await ask('仅导入可信整合包。模组会在游戏中运行，已有同名模组将阻止本次导入。'))return
    if(action==='cml' && !await ask('将启动所选 CML 包里的安装程序。请只选择可信的原始发行包。'))return
    void task('处理'+(action==='cml'?' CML':'整合包'),async()=>{
      if(await call<boolean>('bundle_action',{id:game.id,action,configs})){
        await refresh()
        return action==='export'?'整合包已导出':action==='import'?'整合包已导入':'CML 安装器已完成'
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
      <button className="outline" disabled={disabled} onClick={()=>bundle('cml')}>{game.loader==='CML'?'已安装':'本地发行包'}</button></div></div>
    <div className="setting"><div><h3>BepInExPack</h3><p>从 Thunderstore 获取加载器与核心组件</p></div><button className="outline" disabled={disabled} onClick={installB}>{game.loader==='BepInEx'?'已安装':'下载安装'}</button></div>
    <h3 className="section-title">管理整合包</h3><p>导出已启用模组和清单。游戏本体、存档、启动器凭据和加载器不包含在内。分享前请检查模组内是否有私人信息，并确认分发许可。</p>
    <div className="setting"><div><h3>包含加载器配置</h3><p>导入时保留已有配置。模组目录内部文件始终随模组导出。</p></div><button role="switch" className="toggle" aria-checked={configs} onClick={()=>include(!configs)}><i/></button></div>
    <div className="tools wrap" style={{marginTop:16}}><button className="primary" disabled={!ready} onClick={()=>bundle('export')}><Archive/>导出整合包</button><button className="outline" disabled={!ready} onClick={()=>bundle('import')}><FolderOpen/>导入整合包</button></div>
  </>
}
