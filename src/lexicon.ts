// 配置键、注释和本地说明只读处理，原始值从不作为翻译输入。
const terms:Record<string,string> = {
  'online co-op multiplayer mod for the game casualties: unknown':'《未知伤亡》在线多人合作模组',
  'this mod adds new items to the game.':'此模组为游戏添加了新物品。',
  'enable this plugin':'启用此插件','enable the plugin':'启用此插件','enable debug logging':'启用调试日志',
  'movement speed multiplier':'移动速度倍率','max players':'最大玩家数','enable friendly fire':'启用友军伤害',
  'true to enable':'设为 true 启用','false to disable':'设为 false 禁用','default is':'默认为','default value is':'默认值为',
  'enable or disable this mod':'启用或禁用此模组','enable or disable the mod':'启用或禁用此模组',
  'general':'常规','main':'主要设置','basic':'基础','advanced':'高级','global':'全局','gameplay':'玩法','settings':'设置','options':'选项',
  'setting type':'数据类型','acceptable values':'可选值','acceptable value range':'允许范围','default value':'默认值','default':'默认',
  'config':'配置','configuration':'配置','config file':'配置文件','section':'分组','version':'版本','value':'数值','range':'范围','step':'步长',
  'enabled':'已启用','disabled':'已禁用','enable':'启用','disable':'禁用','allow':'允许','use':'使用','force':'强制','toggle':'切换',
  'enable this mod':'启用此模组','whether to enable this mod':'是否启用此模组','enable the mod':'启用此模组','enable or disable':'启用或禁用',
  'on':'开启','off':'关闭','key':'按键','keyboard shortcut':'快捷键','controls':'操作','control':'控制','hotkey':'快捷键','shortcut':'快捷键',
  'keybind':'按键绑定','keybindings':'按键绑定','input':'输入','mouse':'鼠标','controller':'手柄','sensitivity':'灵敏度','invert':'反转',
  'graphics':'图形','visuals':'视觉效果','visual':'视觉','quality':'质量','screen':'屏幕','fullscreen':'全屏','resolution':'分辨率','display':'显示',
  'window':'窗口','width':'宽度','height':'高度','size':'大小','scale':'缩放','zoom':'缩放','ui':'界面','interface':'界面','hud':'状态栏',
  'show':'显示','hide':'隐藏','always':'始终','only':'仅','visibility':'可见性','visible':'可见','position':'位置','offset':'偏移','rotation':'旋转',
  'transparency':'透明度','opacity':'不透明度','alpha':'透明通道','brightness':'亮度','contrast':'对比度','color':'颜色','background':'背景',
  'text':'文字','font':'字体','language':'语言','translation':'翻译','subtitles':'字幕','icons':'图标','icon':'图标','menu':'菜单','bar':'条',
  'camera':'摄像机','field of view':'视野','fov':'视野','shake':'晃动','fps':'帧率','limit':'上限','vsync':'垂直同步','shadow':'阴影',
  'effects':'效果','particles':'粒子','animation':'动画','lighting':'光照','texture':'纹理','textures':'纹理','model':'模型','custom':'自定义',
  'volume':'音量','audio':'音频','music':'音乐','sound':'声音','sounds':'音效','sfx':'音效','master':'主','mute':'静音','voice':'语音',
  'player':'玩家','players':'玩家','character':'角色','skin':'皮肤','skins':'皮肤','body':'身体','head':'头部','tail':'尾巴','name':'名称',
  'health':'生命值','hp':'生命值','max health':'最大生命值','stamina':'耐力','hunger':'饥饿','thirst':'口渴','oxygen':'氧气','food':'食物',
  'water':'水','temperature':'温度','damage':'伤害','fall damage':'坠落伤害','multiplier':'倍率','speed':'速度','move':'移动','movement':'移动',
  'walk':'行走','sprint':'冲刺','jump':'跳跃','run':'奔跑','acceleration':'加速度','gravity':'重力','distance':'距离','radius':'半径',
  'duration':'持续时间','delay':'延迟','seconds':'秒','second':'秒','minutes':'分钟','cooldown':'冷却时间','interval':'间隔','time':'时间',
  'max':'最大','min':'最小','maximum':'最大','minimum':'最小','count':'数量','amount':'数量','number':'数量','rate':'速率','chance':'概率',
  'random':'随机','spawn':'生成','respawn':'重生','death':'死亡','infinite':'无限','infinity':'无限','god mode':'无敌模式','difficulty':'难度',
  'inventory':'物品栏','item':'物品','items':'物品','slots':'栏位','slot':'栏位','stack':'堆叠','weight':'重量','capacity':'容量','pickup':'拾取',
  'drop':'掉落','loot':'战利品','equipment':'装备','weapon':'武器','weapons':'武器','ammo':'弹药','attack':'攻击','enemy':'敌人','enemies':'敌人',
  'friendly fire':'友军伤害','multiplayer':'多人游戏','online co-op':'在线合作','online':'在线','singleplayer':'单人游戏','network':'网络',
  'server':'服务器','client':'客户端','host':'主机','port':'端口','chat':'聊天','sync':'同步','connection':'连接','timeout':'超时',
  'debug':'调试','log':'日志','logs':'日志','logging':'日志记录','level':'等级','console':'控制台','error':'错误','warning':'警告',
  'performance':'性能','compatibility':'兼容性','mode':'模式','auto':'自动','automatic':'自动','automatically':'自动','save':'保存',
  'save file':'存档','load':'加载','reload':'重新加载','reset':'重置','update':'更新','updates':'更新','check for updates':'检查更新',
  'game':'游戏','mod':'模组','mods':'模组','plugin':'插件','this mod':'此模组','this plugin':'此插件','mod loader':'模组加载器',
  'install':'安装','installation':'安装说明','uninstall':'卸载','extract':'解压','copy':'复制','folder':'文件夹','file':'文件','files':'文件',
  'features':'功能','description':'介绍','notes':'说明','requirements':'前置要求','required':'必需','optional':'可选','dependencies':'依赖项',
  'requires':'需要','supported':'已支持','support':'支持','supports':'支持','compatible with':'兼容','not compatible with':'不兼容',
  'adds':'添加','new':'新','fix':'修复','fixes':'修复','bug fixes':'问题修复','changes':'更改','changelog':'更新日志','known issues':'已知问题',
  'miscellaneous':'杂项','utilities':'工具','quality of life':'便利功能','user interface':'用户界面','other':'其他','extra':'额外',
  'press':'按下','hold':'按住','to toggle':'以切换','to open':'以打开','to enable':'以启用','to disable':'以禁用','for the game':'，适用于游戏',
  'in seconds':'（秒）','in milliseconds':'（毫秒）','in minutes':'（分钟）','is enabled':'已启用','is disabled':'已禁用',
  'whether to':'是否','when enabled':'启用时','when disabled':'禁用时','if enabled':'启用后','if disabled':'禁用后',
  'true':'开启','false':'关闭','boolean':'布尔值','string':'文本','single':'浮点数','int32':'整数','double':'双精度数','float':'浮点数'
}
const matcher=new RegExp('\\b(?:'+Object.keys(terms).sort((a,b)=>b.length-a.length).join('|')+')\\b','gi')
export function localize(text:string, key=false) {
  if(!text||typeof text!=='string')return ''
  const source=key?text.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/([A-Z])([A-Z][a-z])/g,'$1 $2').replace(/[_-]+/g,' '):text
  const direct=terms[source.trim().toLowerCase()]
  if(typeof direct==='string')return direct
  // 保留链接、键位、路径、文件名和代码，未知专有名词不作猜测。
  let changed=false
  const result=source.split(/(https?:\/\/\S+|[A-Za-z]:[\\/]\S+|[\w.-]+\.\w{2,6}\b|\x60[^\x60]*\x60|\{[^}]*\})/g)
    .map((part,i)=>i%2?part:part.replace(matcher,word=>{
      changed=true
      return terms[word.toLowerCase()]
    }).replace(/([\u3400-\u9fff]) +(?=[\u3400-\u9fff])/g,'$1')).join('')
  return changed?result:text
}

export type TextLanguage='en'|'ru'|'zh-CN'|'zh-TW'
export function detect(text:string):TextLanguage {
  const count=(re:RegExp)=>text.match(re)?.length||0
  const han=count(/[\u3400-\u9fff]/g), ru=count(/[а-яё]/gi), en=count(/[a-z]/gi)
  return han&&han*3>=Math.max(ru,en)?'zh-CN':ru>en?'ru':'en'
}
export function publicSegments(text:string,target:TextLanguage='zh-CN') {
  const encoder=new TextEncoder()
  const parts:{text:string;send:boolean}[]=[]
  const add=(value:string,send:boolean)=>{if(value)parts.push({text:value,send})}
  // 不把链接、电子邮箱、文件路径和行内代码发给翻译服务。每段限制为 500 UTF-8 字节。
  const protectedText=/(https?:\/\/\S+|[A-Za-z]:[\\/]\S+|\S*\\\S*|\S+@\S+|\x60[^\x60]*\x60|\r?\n+)/g
  for(const [index,part] of text.split(protectedText).entries()){
    if(index%2){add(part,false);continue}
    let chunk='',size=0
    function flush(){
      const body=chunk.trim()
      if(!body)add(chunk,false)
      else{
        add(chunk.slice(0,chunk.indexOf(body)),false)
        const source=detect(body)
        add(body,/[a-z]{2}|[а-яё]{2}|[\u3400-\u9fff]/i.test(body)&&source!==target)
        add(chunk.slice(chunk.indexOf(body)+body.length),false)
      }
      chunk='';size=0
    }
    for(const word of part.match(/\S+|\s+/gu)||[]){
      const len=encoder.encode(word).length
      if(size+len>490)flush()
      if(len>490){
        for(const c of word){
          const n=encoder.encode(c).length
          if(size+n>490)flush()
          chunk+=c;size+=n
        }
        continue
      }
      chunk+=word;size+=len
    }
    flush()
  }
  return parts
}
