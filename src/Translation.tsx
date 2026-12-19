import {useEffect, useMemo, useRef, useState, useSyncExternalStore} from 'react'
import {TranslateIcon} from '@phosphor-icons/react/Translate'
import {desktop, message} from './api'
import {ask} from './Confirm'
import {languages,validLanguage} from './locale'
import {Choice} from './Choice'
import {localize,publicSegments} from './lexicon'
import {cached} from './CatalogCache'
import {Toggle} from './Controls'
import {engineName,translationJob,translationKey} from './fullTranslation'

export function LocalLabel({text, on, field=false,translation}:{text:string;on:boolean;field?:boolean;translation?:string}) {
  const label=on?(translation||gloss(text,field)):text
  return label===text?<span translate="no">{text}</span>:<span className="local-caption">{label}<small translate="no">{text}</small></span>
}

export function ConfigGlossary({text}:{text:string}) {
  const keys=new Set<string>()
  for(const line of text.split(/\r?\n/)){
    const key=line.trim().match(/^["']?([A-Za-z][\w. -]{0,75}?)["']?\s*[:=]/)?.[1]
    if(key && gloss(key,true)!==key)keys.add(key)
    if(keys.size===100)break
  }
  return keys.size?<details className="fold"><summary>配置项对照 · {keys.size}</summary>
    <div className="glossary">{[...keys].map(key=><LocalLabel key={key} text={key} field on/>)}</div></details>:null
}

export function gloss(text:string,field=false) {
  const language=validLanguage(localStorage.language)
  if(language==='en')return text
  if(language==='ru')return russianGloss(text,field)
  return localize(text,field)
}

const ru:Record<string,string>={
  'general':'Общие','default value':'По умолчанию','setting type':'Тип параметра','acceptable values':'Допустимые значения',
  'acceptable value range':'Допустимый диапазон','movement speed multiplier':'Множитель скорости движения',
  'enable debug logging':'Включить отладочный журнал','enable debug mode':'Включить режим отладки','max players':'Максимум игроков',
  'enable this mod':'Включить мод','enabled':'Включено','enable':'Включить','disable':'Выключить','debug':'Отладка','mode':'Режим',
  'graphics':'Графика','screen':'Экран','fullscreen':'Полный экран','width':'Ширина','height':'Высота','video':'Видео','camera':'Камера',
  'controls':'Управление','hotkey':'Клавиша','key':'Клавиша','keyboard shortcut':'Сочетание клавиш','position':'Положение',
  'player':'Игрок','health':'Здоровье','stamina':'Выносливость','hunger':'Голод','inventory':'Инвентарь','damage':'Урон',
  'speed':'Скорость','size':'Размер','scale':'Масштаб','time':'Время','seconds':'Секунды','multiplier':'Множитель','duration':'Длительность',
  'max':'Максимум','min':'Минимум','count':'Количество','game':'Игра','gameplay':'Игровой процесс','settings':'Настройки',
  'multiplayer':'Сетевая игра','network':'Сеть','server':'Сервер','port':'Порт','mod':'Мод','plugin':'Плагин','skin':'Скин',
  'audio':'Звук','master volume':'Общая громкость','sound':'Звук','music':'Музыка','volume':'Громкость','color':'Цвет',
  'language':'Язык','advanced':'Дополнительно','interface':'Интерфейс','miscellaneous':'Разное','utilities':'Утилиты'
}
function russianGloss(text:string,field:boolean){
  const input=field?text.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]/g,' '):text
  const value=ru[input.toLowerCase()]
  if(typeof value==='string')return value
  const translated=input.replace(/\b(?:default value|setting type|acceptable values|[a-z]+)\b/gi,s=>Object.hasOwn(ru,s.toLowerCase())?ru[s.toLowerCase()]:s)
  return translated===input?text:translated
}

export function autoTranslateMods(){
  return localStorage.autoTranslateMods!=='false'
}
function subscribe(fn:()=>void){
  window.addEventListener('preferences',fn)
  return ()=>window.removeEventListener('preferences',fn)
}
function savePreference(name:string,value:string){
  localStorage.setItem(name,value)
  window.dispatchEvent(new Event('preferences'))
}
function preferredTarget(){
  return validLanguage(localStorage.translationTarget||localStorage.language)
}
export function AutoTranslation(){
  const on=useSyncExternalStore(subscribe,autoTranslateMods,autoTranslateMods)
  return <span className="auto-translate" title="仅翻译公开的模组文字，译文会自动保存在本机。">
    <span>自动翻译</span>
    <Toggle label="自动翻译模组页面" on={on} change={()=>savePreference('autoTranslateMods',String(!on))}/>
  </span>
}

export function useTranslation(texts:string[],ready=true,article=false){
  const auto=useSyncExternalStore(subscribe,autoTranslateMods,autoTranslateMods)
  const engine=useSyncExternalStore(subscribe,engineName,engineName)
  const target=useSyncExternalStore(subscribe,preferredTarget,preferredTarget)
  const [translated,show]=useState(false),[result,set]=useState<string[]>()
  const [notice,report]=useState(''),[progress,step]=useState(''),[fromCache,markCached]=useState(false)
  const ticket=useRef(0),job=useRef<ReturnType<typeof translationJob>|null>(null)
  const microsoft=engine==='microsoft'
  const content=JSON.stringify(texts)
  const segments=useMemo(()=>(JSON.parse(content) as string[]).map(text=>publicSegments(text||'',target)),[content,target])
  const available=segments.some(g=>g.some(p=>p.send))
  function cancel(){
    ticket.current++
    job.current?.close()
    job.current=null
  }
  function reset(){
    show(false);set(undefined);report('');step('');markCached(false)
  }
  useEffect(()=>{
    reset()
    if(ready&&available&&auto&&desktop)void run(true)
    return cancel
  },[segments,ready,engine,auto])

  async function run(automatic:boolean){
    const id=++ticket.current
    const groups=segments.map(g=>g.map(p=>({...p})))
    const pending=new Map<string,typeof groups[number]>()
    for(const group of groups)for(const part of group)if(part.send){
      const entries=pending.get(part.text)??[]
      entries.push(part);pending.set(part.text,entries)
    }
    const display=()=>set(groups.map(g=>g.map(p=>p.text).join('')))
    // 先还原全部命中片段。网络不可用或额度不足时仍能读到已经翻译的部分。
    const queue:{value:string;key:string;parts:typeof groups[number]}[]=[]
    try{
      const keys=await Promise.all([...pending.keys()].map(value=>translationKey(value,engine,target)))
      if(id!==ticket.current)return
      let n=0
      for(const [value,parts] of pending){
        const key=keys[n++],hit=cached<string>(key)
        if(hit){for(const p of parts)p.text=hit.value}
        else queue.push({value,key,parts})
      }
    }catch(e){if(id===ticket.current)report(message(e));return}
    if(!queue.length){
      markCached(true);display();show(true);report('');step('');return
    }
    if(queue.length<pending.size){display();show(true)}
    if(!desktop){report('请在桌面客户端使用在线翻译。');return}
    if(!automatic){
      const consent=microsoft?'优先用微软设备翻译，首次可能下载语言包。本机不支持时，将本页公开文字经分发服务器发给微软翻译。不会发送账号、配置或存档。':'将本页公开文字发送给 MyMemory 翻译。不会发送账号、配置或存档。'
      if(!await ask(consent,'翻译本页？','开始翻译')||id!==ticket.current){
        if(id===ticket.current)reset()
        return
      }
    }
    const task=translationJob(engine,target,automatic)
    job.current=task
    const total=queue.length
    let count=0,failed=0,reason='',stopped=false
    show(true);report('');step('翻译中 0 / '+total)
    async function worker(){
      while(id===ticket.current&&queue.length&&!stopped){
        const {value,key,parts}=queue.shift()!
        try{
          const out=await task.translate(value,key)
          if(id!==ticket.current)return
          for(const p of parts)p.text=out
        }catch(e){
          if(id!==ticket.current)return
          reason=message(e);failed++
          if(/额度|MyMemory|无法连接|暂时不可用/.test(reason)||failed>=3)stopped=true
        }
        step('翻译中 '+(++count)+' / '+total)
        display()
      }
    }
    try{await Promise.all([worker(),worker()])}finally{task.close()}
    if(id!==ticket.current)return
    if(failed)report(reason+' '+(failed+queue.length)+' 段保留原文。')
    step('')
  }
  function translate(){
    if(progress){cancel();reset();return}
    if(translated&&!notice){show(false);return}
    if(result&&!notice){show(true);return}
    void run(false)
  }
  const controls=<span className={'translation-actions'+(article?' article-translation':'')}>
    <button type="button" className="link" disabled={!ready||!available} onClick={translate}>
      <TranslateIcon/>{progress?'停止翻译':notice?'重试':translated?'查看原文':result?'查看译文':!ready?'正在载入正文':!available?'已是目标语言':article?'翻译全文':'翻译'}</button>
    {article&&<Choice aria-label="全文翻译引擎" value={engine} disabled={!!progress} onChange={v=>savePreference('translationEngine',v)}>
      <option value="memory">MyMemory</option><option value="microsoft">微软翻译</option>
    </Choice>}
    <Choice aria-label="翻译目标语言" value={target} disabled={!!progress} onChange={v=>savePreference('translationTarget',validLanguage(v))}>
      {languages.map(([code,label])=><option key={code} value={code}>{label}</option>)}
    </Choice>
    {article&&<AutoTranslation/>}
    {notice&&translated&&<button className="link" onClick={reset}>查看原文</button>}
    <span role="status">{notice||progress||(translated?(fromCache?'已缓存译文':microsoft?'微软机器翻译':'MyMemory 机器翻译'):'')}</span>
  </span>
  return {controls,render:(i:number,fallback=texts[i])=><span translate="no">{translated&&result?result[i]:fallback}</span>}
}

// 仅在滚动到简介时启动翻译，避免预加载目录或快速滚动耗尽在线额度。
export function PublicText({text,summary=false,paused=false}:{text:string;summary?:boolean;paused?:boolean}){
  const ref=useRef<HTMLSpanElement>(null)
  const [visible,setVisible]=useState(false)
  useEffect(()=>{
    const el=ref.current
    if(!el||!text||paused)return
    if(typeof IntersectionObserver==='undefined'){setVisible(true);return}
    const observer=new IntersectionObserver(([entry])=>setVisible(entry.isIntersecting))
    observer.observe(el)
    return ()=>observer.disconnect()
  },[text,paused])
  const {controls,render}=useTranslation([text],visible&&!paused)
  if(!text)return null
  const fallback=summary&&autoTranslateMods()&&localStorage.modChinese!=='false'&&preferredTarget()===validLanguage(localStorage.language)?gloss(text):text
  return <span ref={ref} className="public-text" title={summary?text:undefined}>
    {render(0,fallback)}{!summary&&controls}
  </span>
}
