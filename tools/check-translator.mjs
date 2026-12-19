import assert from 'node:assert/strict'
import {Readable} from 'node:stream'
import {translate} from '../server/translator.mjs'

async function send(body,request,mime='application/json'){
  const req=Readable.from([Buffer.from(JSON.stringify(body))])
  req.headers={'content-type':mime}
  req.socket={remoteAddress:'127.0.0.1'}
  return translate(req,null,(_,status,data)=>({status,data:JSON.parse(data)}),request)
}
const payload={text:'Download this mod.',target:'zh-CN'}
delete process.env.AZURE_TRANSLATOR_KEY
assert.equal((await send(payload)).status,503)
process.env.AZURE_TRANSLATOR_KEY='test-only'
process.env.AZURE_TRANSLATOR_REGION='example'
process.env.CU_TRANSLATION_DAILY_LIMIT='500'
let params
const output=await send(payload,async (url,options)=>{
  params={url,options}
  return {ok:true,json:async()=>[{translations:[{text:'下载此模组。'}]}]}
})
assert.deepEqual(output,{status:200,data:{text:'下载此模组。'}})
assert.equal(params.url,'https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to=zh-Hans')
assert.equal(params.options.headers['Ocp-Apim-Subscription-Key'],'test-only')
assert.equal(params.options.headers['Ocp-Apim-Subscription-Region'],'example')
assert.deepEqual(JSON.parse(params.options.body),[{Text:payload.text}])
assert.equal((await send({...payload,target:'de'})).status,400)
assert.equal((await send({...payload,text:'https://example.org'})).status,400)
assert.equal((await send({...payload,text:'字'.repeat(170)})).status,400)
assert.equal((await send({...payload,text:'a'.repeat(4100)})).status,413)
assert.equal((await send(payload,null,'text/plain')).status,415)
assert.equal((await send(payload,async()=>({ok:false,status:429}))).status,429)
assert.equal((await send(payload,async()=>{throw Error('unavailable')})).status,502)
process.env.CU_TRANSLATION_DAILY_LIMIT='20'
assert.equal((await send(payload)).status,429)
console.log('微软翻译代理的模拟请求、语言映射、缺少凭据、输入限制、限额和错误处理检查通过')
