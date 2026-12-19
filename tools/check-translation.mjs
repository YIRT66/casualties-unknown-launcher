import assert from 'node:assert/strict'
import {localize,publicSegments} from '../src/lexicon.ts'

for(const [key,label] of [
  ['MovementSpeedMultiplier','移动速度倍率'],['EnableDebugMode','启用调试模式'],
  ['master_volume','主音量'],['MaxPlayers','最大玩家数'],['EnableHUD','启用状态栏'],
  ['UnknownPluginId','UnknownPluginId']
]) {
  const translated=localize(key,true)
  if(key==='UnknownPluginId')assert.match(translated,/Unknown.*Id/)
  else assert.equal(translated,label)
}
assert.equal(localize('Enable debug logging'),'启用调试日志')
assert.equal(localize('Default value: 1'),'默认值: 1')
assert.equal(localize('C:\\Game\\Player.ini'),'C:\\Game\\Player.ini')
const example='More items are available.\nUse https://example.org/docs?id=2 or C:\\Game\\Test.cfg\n'+
  'Contact info@example.org. '+('English translation with 中文字符. '.repeat(50))+' 🎵'
const parts=publicSegments(example)
assert.equal(parts.map(v=>v.text).join(''),example)
const requests=parts.filter(v=>v.send)
assert.ok(requests.length>3)
for(const p of requests){
  assert.ok(Buffer.byteLength(p.text)<=500)
  assert.doesNotMatch(p.text, /[\\@]|https?:\/\//)
}
assert.ok(publicSegments('这是中文。').every(p=>!p.send))
console.log('配置字段、注释、路径保护、分段和原文还原通过')
