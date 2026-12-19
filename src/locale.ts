import dictionary from './messages.json'
export const languages=[['zh-CN','简体中文'],['zh-TW','繁體中文'],['en','English'],['ru','Русский']] as const
export type Language=typeof languages[number][0]
export function validLanguage(lang:unknown):Language {
  return languages.find(([code])=>code===lang)?.[0]??'zh-CN'
}
let convert: ((text: string) => string) | undefined
let active:Language='zh-CN'
const catalog:Record<string,string[]>=dictionary
const phrases=Object.keys(catalog)
  .filter(k=>k.length>1 && !k.includes('\n') && k!=='朱翎')
  .sort((a,b)=>b.length-a.length)
  .map(k=>k.replace(/[.*+?^$\x7b\x7d()|[\]\\]/g,'\\$&'))
const compound=new RegExp(phrases.join('|'),'g')

export async function setLanguage(lang: string) {
  if (lang === 'zh-TW' && !convert) {
    const { Converter } = await import('opencc-js/cn2t')
    convert = Converter({ from: 'cn', to: 'tw' })
  }
  active=validLanguage(lang)
  document.documentElement.lang=active
  document.title=ui('未知伤亡启动器')
}
export function ui(value:string) {
  if(active==='zh-CN'||!/[\u3400-\u9fff]/.test(value)||languages.some(([,label])=>label===value))return value
  const key=value.trim()
  if(active==='zh-TW')return /[\\]|https?:\/\//.test(value)?value:convert!(value)
  const col=active==='en'?0:1
  if(Object.hasOwn(catalog,key))return value.replace(key,()=>catalog[key][col])
  if(/(?:[a-z]:[\\/]|https?:\/\/|\\|[.][a-z0-9]{2,6}$)/i.test(value))return value
  // 数量、版本、动态提示中穿插的文案保留原有数值和专有名称。
  return value.replace(compound,(text,i:number)=>{
    const left=i>0&&/[\w\u0400-\u04ff]/.test(value[i-1])?' ':''
    const right=i+text.length<value.length&&/[\w\u0400-\u04ff]/.test(value[i+text.length])?' ':''
    return left+catalog[text][col]+right
  })
}
function display(value:unknown){return typeof value==='string'?ui(value):value}

// 仅转换原生元素的可见文案。组件参数、表单值、选项标识和编辑器原文保持不变。
export function localized(type: unknown, props: unknown) {
  if (active==='zh-CN' || typeof type !== 'string' || !props ||
      ['option','optgroup','pre','code','textarea','kbd'].includes(type)) return props
  const item = props as Record<string,unknown>
  if (item.translate === 'no') return props
  const copy = {...item}
  for (const k of ['aria-label','title','placeholder','alt']) if (k in item) copy[k]=display(item[k])
  if ('children' in item) copy.children=Array.isArray(item.children)?item.children.map(display):display(item.children)
  return copy
}
