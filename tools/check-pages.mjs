import {createServer} from 'vite'
import React from 'react'
import {renderToStaticMarkup} from 'react-dom/server'
globalThis.Audio=class {}
globalThis.localStorage={getItem:()=>null}
globalThis.sessionStorage={}
const v=await createServer({appType:'custom',server:{middlewareMode:true,hmr:false,watch:null},optimizeDeps:{noDiscovery:true}})
try{
  const {Profile,Settings}=await v.ssrLoadModule('/src/Preferences.tsx')
  const game={id:'4576490',name:'Steam 正式版',loader:'CML',path:'X:/CU',mods:[{name:'testmod.zip',enabled:true,kind:'ZIP'}]}
  const state={game,games:[game],motionOn:true,minimize:false}
  for(const [i,text] of ['显示名称','附加启动参数','游戏分辨率','testmod.zip','存档目录','管理整合包','角色皮肤','导出问题报告'].entries()){
    sessionStorage.profileTab=String(i)
    const html=renderToStaticMarkup(React.createElement(Profile,state))
    if(!html.includes(text)) throw new Error('缺少 '+text)
    console.log('版本设置',i,text,'OK')
  }
  for(const [i,text] of ['记住上次选择的版本','背景图片','选择音乐','连接个人账号','下载记录','启动器插件','服务器与更新','偏好管理','关于启动器'].entries()){
    sessionStorage.prefTab=String(i)
    const html=renderToStaticMarkup(React.createElement(Settings,state))
    if(!html.includes(text)) throw new Error('缺少 '+text)
    console.log('全局设置',i,text,'OK')
  }
}finally{await v.close()}
