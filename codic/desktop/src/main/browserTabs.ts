import type { ProviderStore } from './providerStore'
import { naradMicRequest } from '../shared/narad'
import { dialog, BrowserWindow, WebContentsView, ipcMain, shell, type WebContents } from 'electron'
import type { BrowserCommand, BrowserState } from '../shared/contracts'
import type { BrowserGuideCommand, BrowserGuideResult } from '../shared/contracts'
import { askBrowser, readBrowser } from './browserGuide'
import {sessionPartition} from '../shared/browserProfiles'

function allowed(url: string) {
  try {
    const u = new URL(url)
    return !u.username && !u.password && (u.protocol === 'https:' ||
      (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)))
  } catch { return false }
}

// Each workspace owns its child views. Hiding a tab preserves its history and page state.
export function installBrowserTabs(authorize: (event: Electron.IpcMainInvokeEvent) => void, provider:Parameters<typeof askBrowser>[0], providers:Pick<ProviderStore,'resolve'>) {
  const parents = new WeakMap<WebContents, {view:WebContentsView; owner:BrowserWindow}>()
  const asking = new WeakSet<WebContents>()
  const owners = new Map<WebContents, Map<string, WebContentsView>>()
  const guides = new WeakMap<WebContents, { controller:AbortController; snapshot?:Awaited<ReturnType<typeof readBrowser>>; destination?:string }>()
  const cancel = (wc:WebContents) => {
    guides.get(wc)?.controller.abort()
    guides.delete(wc)
  }
  const watching = new WeakSet<WebContents>()
  let privateCounter = 0
  let generation = 0
  function release(host: WebContents) {
    const tabs = owners.get(host)
    owners.delete(host)
    tabs?.forEach(view => { cancel(view.webContents); if (!view.webContents.isDestroyed()) view.webContents.close() })
    tabs?.clear()
  }
  ipcMain.handle('codic:browser-guide', async (event,id:string,cmd:BrowserGuideCommand):Promise<BrowserGuideResult>=>{
    authorize(event)
    const view = owners.get(event.sender)?.get(id)
    if (!view || view.webContents.isDestroyed()) throw new Error('Open a browser page first.')
    const wc = view.webContents
    if(cmd.type==='cancel') {cancel(wc);return {}}
    const ready = ()=>!wc.isDestroyed() && view.getVisible() && !wc.isLoadingMainFrame() && allowed(wc.getURL())
    if(!ready()) throw new Error('Wait for the page to load and try again.')
    const changed = 'The page changed. Refresh the excerpt before continuing.'
    const tabs=owners.get(event.sender)!
    const eligible=(other:WebContents)=>other!==wc && !other.isDestroyed() &&
      other.session===wc.session && !other.isLoadingMainFrame() && allowed(other.getURL())
    if (cmd.type==='sources') return {choices:[...tabs].flatMap(([id,tab])=>{
      const other=tab.webContents
      return eligible(other)?[{id,title:other.getTitle().slice(0,160),url:other.getURL()}]:[]
    })}
    const sourceTab=(source:{id:string;url:string})=>{
      const other=tabs.get(source?.id)?.webContents
      if (!other || !eligible(other) || other.getURL()!==source.url) throw new Error(changed)
      return other
    }
    if(cmd.type==='read') {
      const sources=cmd.sources??[]
      if (!Array.isArray(sources) || sources.length>3 || new Set(sources.map(s=>s?.id)).size!==sources.length) throw new Error('Select up to three other tabs.')
      cancel(wc)
      const controller = new AbortController()
      guides.set(wc,{controller})
      const snapshot = await readBrowser(wc)
      if (sources.length) snapshot.reading.sources=await Promise.all(sources.map(async source=>{
        const other=sourceTab(source)
        const extra=await readBrowser(other)
        return {id:source.id,title:other.getTitle().slice(0,160),url:extra.url,text:extra.reading.text}
      }))
      if(controller.signal.aborted || !ready() || snapshot.url!==wc.getURL()) throw new Error(changed)
      guides.set(wc,{controller,snapshot})
      return {reading:snapshot.reading}
    }
    const guide = guides.get(wc)
    const snapshot = guide?.snapshot
    if(!guide || !snapshot || snapshot.url!==wc.getURL()) throw new Error(changed)
    if(cmd.type==='ask') {
      if(JSON.stringify(cmd.reading)!==JSON.stringify(snapshot.reading)) throw new Error(changed)
      snapshot.reading.sources?.forEach(sourceTab)
      guide.controller.abort()
      guide.destination=undefined
      guide.controller=new AbortController()
      const signal = AbortSignal.any([guide.controller.signal, AbortSignal.timeout(45000)])
      const suggestion = await askBrowser(provider,cmd.question,snapshot.reading,snapshot.targets,signal,cmd.model,providers)
      if(signal.aborted || !ready() || wc.getURL()!==snapshot.url) throw new Error(changed)
      snapshot.reading.sources?.forEach(sourceTab)
      guide.destination=suggestion.destination
      return {suggestion}
    }
    if(cmd.type==='follow' && guide.destination && guide.destination===cmd.destination) {
      const current = await readBrowser(wc)
      if(!ready() || guide.controller.signal.aborted || guide.destination!==cmd.destination ||
        current.url!==snapshot.url || !current.targets.includes(cmd.destination)) throw new Error(changed)
      cancel(wc)
      await wc.loadURL(cmd.destination)
      return {}
    }
    throw new Error('Choose a suggested link on the current page.')
  })
  ipcMain.handle('codic:browser-tab', async (event, id: string, cmd: BrowserCommand) => {
    authorize(event)
    const host = event.sender
    const owner = BrowserWindow.fromWebContents(host)
    if (!owner || !/^tab-[a-z0-9-]{1,64}$/.test(id)) throw new Error('Invalid browser tab.')
    if (!owners.has(host)) owners.set(host, new Map())
    if (!watching.has(host)) {
      watching.add(host)
      host.once('destroyed', () => release(host))
      host.on('did-start-navigation', (_, _url, sameDocument, main) => {
        if (main && !sameDocument) release(host)
      })
    }
    const tabs = owners.get(host)!
    let view = tabs.get(id)
    if (cmd.type === 'navigate') {
      if (!allowed(cmd.url)) throw new Error('Use HTTPS or a local development address.')
      if (!view) {
        const profile=cmd.private?'private':cmd.profile??'default'
        view = new WebContentsView({ webPreferences: {
          sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
          partition: sessionPartition(generation,profile,++privateCounter),
        } })
        const child = view
        const wc = child.webContents
        tabs.set(id, child)
        child.setVisible(false)
        owner.contentView.addChildView(child)
        parents.set(wc,{view:child,owner})
        // Sessions may be shared by tabs. Check the actual sender again after the dialog.
        wc.session.setPermissionRequestHandler((sender, permission, answer, details) => {
          const tab=parents.get(sender)
          if(permission!=='media'||!tab||asking.has(sender))return answer(false)
          const eligible=()=>!sender.isDestroyed() && !tab.owner.isDestroyed() && tab.owner.isVisible() &&
            tab.view.getVisible() && naradMicRequest(sender.getURL(),details)
          if(!eligible()||!tab.owner.isFocused())return answer(false)
          const frame=sender.mainFrame
          asking.add(sender)
          void dialog.showMessageBox(tab.owner,{
            type:'question',title:'Naarad voice call',message:'Allow the microphone for this Naarad call?',
            detail:'Codeva processes speech online. End the call to stop recording.',
            buttons:['Cancel','Allow microphone'],defaultId:0,cancelId:0,
          }).then(({response})=>response===1 && eligible() && sender.mainFrame===frame)
            .catch(()=>false).then(allowed=>{asking.delete(sender);answer(allowed)})
        })
        wc.session.setPermissionCheckHandler(() => false)
        wc.setWindowOpenHandler(({url}) => {
          if (allowed(url)) void wc.loadURL(url).catch(() => {})
          return { action: 'deny' }
        })
        const guard = (e: Electron.Event, url: string) => { if (!allowed(url)) e.preventDefault() }
        wc.on('will-navigate', guard)
        wc.on('will-redirect', guard)
        wc.on('did-start-navigation',(_event,_url,_sameDocument,main)=>{if(main) cancel(wc)})
        wc.once('destroyed',()=>cancel(wc))
        let error = ''
        const publish = () => {
          if (wc.isDestroyed() || host.isDestroyed() || tabs.get(id) !== child) return
          const history = wc.navigationHistory
          const state: BrowserState = {
            id, profile, title: wc.getTitle(), url: wc.getURL(), loading: wc.isLoadingMainFrame(),
            back: history.canGoBack(), forward: history.canGoForward(), error
          }
          host.send('codic:browser-state', state)
        }
        wc.on('did-start-loading', () => { error = ''; publish() })
        wc.on('did-fail-load', (_e, code, message, _url, main) => {
          if (main && code !== -3) { error = message; publish() }
        })
        wc.on('render-process-gone', () => { error = 'Page stopped. Reload to try again.'; publish() })
        wc.on('did-stop-loading', publish)
        wc.on('did-navigate-in-page', publish)
        wc.on('page-title-updated', publish)
        wc.once('destroyed', () => {
          if (tabs.get(id) === child) tabs.delete(id)
          if (!owner.isDestroyed()) owner.contentView.removeChildView(child)
        })
        wc.on('before-input-event', (e, key) => {
          if (key.type === 'keyDown' && (key.control || key.meta) && ['l', 'r', 'w', 't'].includes(key.key.toLowerCase())) {
            e.preventDefault()
            if (!host.isDestroyed()) host.send('codic:browser-key', id, key.key.toLowerCase())
          }
        })
      }
      void view.webContents.loadURL(cmd.url).catch(() => { /* did-fail-load reports the error */ })
      return
    }
    if (!view || view.webContents.isDestroyed()) return
    const wc = view.webContents
    switch (cmd.type) {
      case 'capture': {
        if (!view.getVisible() || wc.isLoadingMainFrame() || !allowed(wc.getURL())) throw new Error('Wait for the page to finish loading.')
        const url = wc.getURL()
        const image = await wc.capturePage()
        if (image.isEmpty() || wc.isDestroyed() || !view.getVisible() || wc.getURL() !== url) throw new Error('The visible page changed. Try again.')
        const size = image.getSize()
        const scale = Math.min(1, 1600 / Math.max(size.width, size.height))
        const preview = scale < 1 ? image.resize({width: Math.max(1, Math.round(size.width * scale))}) : image
        const bytes = preview.toJPEG(86)
        if (bytes.length > 2 * 1024 * 1024) throw new Error('The screenshot is too large. Try a smaller viewport.')
        return 'data:image/jpeg;base64,' + bytes.toString('base64')
      }
      case 'bounds': {
        if (!cmd.rect) { view.setVisible(false); return }
        const [width, height] = owner.getContentSize()
        const zoom = host.getZoomFactor()
        const [x,y,w,h] = cmd.rect.map(n => Math.max(0, Math.round(n * zoom)))
        if (![x,y,w,h].every(Number.isFinite) || x >= width || y >= height || !w || !h) { view.setVisible(false); return }
        view.setBounds({ x, y, width: Math.min(w, width-x), height: Math.min(h, height-y) })
        if (cmd.zoom >= 50 && cmd.zoom <= 200) wc.setZoomFactor(cmd.zoom / 100)
        view.setVisible(true)
        break
      }
      case 'close': tabs.delete(id); wc.close(); break
      case 'back': if (wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack(); break
      case 'forward': if (wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward(); break
      case 'reload': wc.reload(); break
      case 'stop': wc.stop(); break
      case 'external': if (allowed(wc.getURL())) return shell.openExternal(wc.getURL())
    }
  })
  return () => { generation++; owners.forEach((_tabs, host) => release(host)) }
}
