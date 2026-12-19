import { invoke, isTauri } from '@tauri-apps/api/core'
import { getCurrentWindow } from '@tauri-apps/api/window'

export type LocalMod = { name: string; enabled: boolean; kind: string; marker: boolean }
export type Game = {
  id: string; name: string; path: string | null; build: string; loader: string;
  progress: number | null; mods: LocalMod[]; manifest?:string
}
export type Pack = {
  id: string; name: string; owner: string; version: string; description: string;
  downloads: number; bytes: number; dependencies: string[]; categories: string[]
}
export type Progress = { label: string; done: number; total: number; pack?: boolean; finished?:boolean }
export const configureTray = (hide=false) => call<void>('tray_options',{onClose:localStorage.trayClose==='true',hide})
export type Page = 'home' | 'versions' | 'mods' | 'settings' | 'profile'
export const desktop = isTauri()
export const win = desktop ? getCurrentWindow() : null
export function call<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (!desktop) return Promise.reject('请在 Windows 桌面启动器中使用此功能。')
  return invoke<T>(command, args)
}
export const initialGames: Game[] = ['Steam 正式版', 'Steam 试玩版'].map((name, i) => ({
  id: i ? '4576510' : '4576490', name, path: null, build: '', loader: '', progress: null, mods: []
}))
export const bytes = (n: number) => n > 1048576 ? (n / 1048576).toFixed(1) + ' MB' : Math.ceil(n / 1024) + ' KB'
export const versionText = (game: Game) => game.path ? (game.build ? 'Build ' + game.build : '本地版本') : game.progress !== null ? '下载中 ' + game.progress + '%' : '未安装'
export const loaderId = 'BepInEx-BepInExPack'
export const nice = (name: string) => name.replaceAll('_', ' ')
export const message = (err: unknown) => {
  const text = String(err)
  if (/error sending request|timed out|dns error|connect error|status (client|server) error/i.test(text)) return '无法连接下载源，请检查网络后重试。'
  if (/zip archive|central directory/i.test(text)) return '无法解压，请检查下载内容是否为完整的 ZIP 文件。'
  return text
}
