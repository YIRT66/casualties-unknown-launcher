import { existsSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../', import.meta.url))
process.chdir(root)
const version = JSON.parse(readFileSync(join(root,'package.json'),'utf8')).version
const binary = join(root, 'release', 'v'+version, 'dev', 'CU-Dev.exe')
const address = 'http://127.0.0.1:43217/'
async function serving() {
  let response
  try { response = await fetch(address, {signal: AbortSignal.timeout(2500)}) }
  catch {return false}
  if (!response.ok || !(await response.text()).includes('<title>未知伤亡启动器</title>')) {
    throw new Error('端口 43217 已被其他程序占用，无法打开开发版。')
  }
  return true
}
if (!existsSync('node_modules/vite/bin/vite.js')) {
  console.log('首次启动，请先执行 npm ci 安装前端依赖。')
  process.exit(1)
}
let server
if (!await serving()) {
  const {createServer} = await import('vite')
  server = await createServer({server:{host:'127.0.0.1',port:43217,strictPort:true}})
  await server.listen()
}
console.log('正在打开开发版，修改界面后客户端会自动刷新。')
let child
if (existsSync(binary)) {
  child = spawn(binary, [], {cwd:root,stdio:'inherit'})
} else {
  child = spawn(process.execPath, ['node_modules/@tauri-apps/cli/tauri.js','dev','--config',JSON.stringify({build:{beforeDevCommand:''}})],{cwd:root,stdio:'inherit'})
}
child.once('error', async error => {console.error(error.message);await server?.close();process.exitCode=1})
child.once('exit', async code => {await server?.close();process.exitCode=code ?? 1})
