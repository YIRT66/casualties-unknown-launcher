import { ask } from './Confirm'
import { call, type Game } from './api'
import type { Actions } from './main'
import { record } from './Preferences'
import { DownloadSimple } from './icons'

// 与 Rust 的固定发行文件配对。选择具体文件，不按名称猜测版本。
const releases=[
  {modId:67,fileId:4600,name:'Casualties Together',version:'5.5.9',target:'4576490',note:'正式版 1.1.0 · 联机模组，含作者的自动更新补丁'},
  {modId:67,fileId:3031,name:'Casualties Together',version:'5.4.1',target:'4576510',note:'试玩版 7.0.1 · 联机模组，含作者的自动更新补丁'},
  {modId:15,fileId:4013,name:'Player Sprite Replacer',version:'2.3.0',target:'',note:'多角色皮肤替换 · BepInEx 5 插件，已有内置换肤功能时请勿重复安装'}
]
type Release=typeof releases[number]
export const authorFile=(modId?:number,fileId?:number)=>releases.find(r=>r.modId===modId && r.fileId===fileId)
export const wrongVersion=(game:Game,r?:Release)=>!!r?.target && ['4576490','4576510'].includes(game.id) && game.id!==r.target
export async function fetchAuthorFile(state:Actions,r:Release,saveOnly:boolean,local:()=>void){
  const {game,go,task,refresh}=state
  if(!saveOnly){
    if(!game.path){go('versions');return}
    if(!['CML','BepInEx'].includes(game.loader)){sessionStorage.profileTab='5';go('profile');return}
    if(wrongVersion(game,r))return
    const warning=game.loader==='CML'?'\n作者面向 BepInEx 发布，CML 兼容性需在游戏内确认。':''
    if(!await ask(r.name+' '+r.version+'\n'+r.note+'\n安装到 '+game.name+' · '+game.loader+'\n下载自作者 GitHub，校验通过后安装。'+warning,'安装模组','下载安装'))return
  }
  void task(saveOnly?'正在下载作者文件':'正在下载并安装',async()=>{
    const title=r.name+' '+r.version
    try{
      const text=await call<string>('upstream_file',{id:game.id,modId:r.modId,file:r.fileId,saveOnly})
      record(title,saveOnly?'下载文件夹':game.name,saveOnly?'已下载 · GitHub':'已安装 · GitHub')
      if(!saveOnly){await refresh();local()}
      return text
    }catch(e){
      if(!saveOnly && String(e).includes('已保存至'))record(title,'下载文件夹','已下载 · 未安装')
      else record(title,game.name,saveOnly?'下载失败':'安装失败')
      throw e
    }
  })
}
export function AuthorFiles({state,query,local}:{state:Actions;query:string;local:()=>void}){
  const {game}=state
  const list=releases.filter(r=>(r.name+' '+r.note+' '+r.version).toLowerCase().includes(query.toLowerCase()))
    .sort((a,b)=>Number(wrongVersion(game,a))-Number(wrongVersion(game,b)))
  return <>
    <p className="author-note">直接从作者 GitHub 下载并校验文件，无需连接 N 网账号。「仅下载」会保存到 Windows 下载文件夹。</p>
    {list.map(r=><div className="row author-row" key={r.fileId}>
      <div className="details"><h3>{r.name} <small>{r.version}</small></h3><p>{r.note}</p></div>
      <div className="tools"><button className="outline" onClick={()=>void fetchAuthorFile(state,r,true,local)}>仅下载</button>
      <button className="primary" disabled={wrongVersion(game,r)} onClick={()=>void fetchAuthorFile(state,r,false,local)}>
        {wrongVersion(game,r)?'版本不符':!game.path?'安装游戏':!game.loader?'配置加载器':<><DownloadSimple/>下载安装</>}
      </button></div>
    </div>)}
    {!list.length && <div className="empty">没有匹配的作者直下文件。</div>}
  </>
}
