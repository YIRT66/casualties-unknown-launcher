// 仅转发公开纯文本。Azure 凭据仅读取服务器环境变量，不写入清单或下载包。
const languages=new Map([['zh-CN','zh-Hans'],['zh-TW','zh-Hant'],['en','en'],['ru','ru']])
const limits=new Map()
let minute=0, used=0, day=0, daily=0
export async function translate(req,res,json,request=fetch){
  const key=process.env.AZURE_TRANSLATOR_KEY
  if(!key)return json(res,503,'{}')
  if(!/^application\/json\b/i.test(req.headers['content-type']||''))return json(res,415,'{}')
  const now=Math.floor(Date.now()/60000)
  if(now!==minute){minute=now;limits.clear();used=0}
  if(day!==Math.floor(now/1440)){day=Math.floor(now/1440);daily=0}
  const ip=req.socket.remoteAddress, count=limits.get(ip)||0
  if(count>=90||used>=300)return json(res,429,'{}')
  limits.set(ip,count+1);used++
  let bytes=0
  const chunks=[]
  for await(const chunk of req){
    bytes+=chunk.length
    if(bytes>4096)return json(res,413,'{}')
    chunks.push(chunk)
  }
  let body
  try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'))}catch{return json(res,400,'{}')}
  const text=body?.text,to=languages.get(body?.target)
  if(!to||typeof text!=='string'||!text.trim()||Buffer.byteLength(text)>500||/https?:\/\/|\\/.test(text))return json(res,400,'{}')
  const cap=Number(process.env.CU_TRANSLATION_DAILY_LIMIT??50000)
  if(!Number.isSafeInteger(cap)||daily+text.length>cap)return json(res,429,'{}')
  daily+=text.length
  const headers={'Content-Type':'application/json','Ocp-Apim-Subscription-Key':key}
  if(process.env.AZURE_TRANSLATOR_REGION)headers['Ocp-Apim-Subscription-Region']=process.env.AZURE_TRANSLATOR_REGION
  try{
    const response=await request('https://api.cognitive.microsofttranslator.com/translate?api-version=3.0&to='+to,{
      method:'POST',headers,body:JSON.stringify([{Text:text}]),signal:AbortSignal.timeout(14000),redirect:'error'
    })
    if(!response.ok)return json(res,response.status===429?429:502,'{}')
    const out=(await response.json())?.[0]?.translations?.[0]?.text
    if(typeof out!=='string'||!out.trim())return json(res,502,'{}')
    return json(res,200,JSON.stringify({text:out}))
  }catch{return json(res,502,'{}')}
}
