const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, net, shell, safeStorage, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const { openLibrary } = require('./library.cjs')
const { openMedia, openAccountMedia, formats } = require('./media.cjs')
const { createAccountSync } = require('./account-sync.cjs')
const { openCatalog } = require('./catalog.cjs')
const { catalogFetch } = require('./catalog-fetch.cjs')
const { openCatalogFailover } = require('./catalog-failover.cjs')
const { openSourceWindow } = require('./source-window.cjs')
const { decodeTitle,https,catalogDomain } = require('./catalog-format.cjs')
const { checkSource, blockedHost, browserCheck, isDnsError } = require('./source-check.cjs')
const { openNetworkSettings } = require('./network-settings.cjs')
const { createUpdater } = require('./public-updater.cjs')
const { autoSkip, destination, markerService, readSegments, segmentKey, timelineSegments } = require('./segments.js')
const { controller, keyAction, fallbackVariant } = require('./playback-controls.cjs')
const { createFullscreen } = require('./fullscreen.cjs')
const getMarkers = markerService(async url => {
  const response = await net.fetch(url, {signal:AbortSignal.timeout(4500)})
  return response.ok ? response.json() : null
})

const tv = require('./tv-playback.cjs').createTvPlayback()
const playerScript = "document.getElementById('video')"
const mediaTimeout = 12000
const webOptions = { sandbox: true, contextIsolation: true, nodeIntegration: false }
const control = controller(playerScript)
const catalogViews = new Set()
let updater, sync, win, fullscreen, player, playback, playToken, timer, library, deviceLibrary, media, deviceMedia, folder
let catalog, deviceCatalog, playbackRequest=0
let sourceWindow, downloads, accountFolder
let networkSettings, networkRestartPending = false
let sleepJob, sleepMinutes = null, sleepAtEnd = false
let audio, audioSave
let nextTimer, undoTimer
let firstWindow = true

app.setName('KinoTix')
if (process.platform === 'win32') app.setAppUserModelId('de.kinotix.desktop')
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required')
if (!app.requestSingleInstanceLock()) app.quit()

function notify(value) {
  if (win && !win.isDestroyed()) win.webContents.send('player-status', value)
}
function makeCatalogView(partition,topHosts,resourceHosts) {
  const permitted=(value,hosts)=>{
    try { return hosts.includes(https(value).hostname) } catch { return false }
  }
  const isolated=session.fromPartition(partition)
  isolated.setPermissionRequestHandler((_contents,_permission,finish)=>finish(false))
  isolated.setPermissionCheckHandler(()=>false)
  isolated.webRequest.onBeforeRequest((details,done)=>done({cancel:!permitted(details.url,
    ['mainFrame','subFrame'].includes(details.resourceType)?topHosts:resourceHosts)}))
  isolated.webRequest.onHeadersReceived((details,done)=>{
    const issue=details.resourceType==='mainFrame' && browserCheck(details.responseHeaders)
    done({})
    if (issue) details.webContents?.emit('catalog-browser-check',issue)
  })
  const view=new WebContentsView({webPreferences:{...webOptions,partition}})
  const contents=view.webContents
  // An unattached view owns its WebContents and must stay alive until the request closes it.
  catalogViews.add(view)
  contents.once('destroyed',()=>catalogViews.delete(view))
  contents.setWindowOpenHandler(()=>({action:'deny'}))
  const block=(event,value)=>{if (!permitted(typeof value==='string'?value:event.url,topHosts)) event.preventDefault()}
  contents.on('will-navigate',block)
  contents.on('will-redirect',block)
  return contents
}
const catalogOptions={
  makeView:makeCatalogView,
  makeParser:()=>makeCatalogView('kinotix-static-parser',[],[]),
  fetcher:(url,options)=>catalogFetch(net,url,options),
  detectBlock:hostname=>networkSettings.state().secureActive ? false : blockedHost(hostname),
  withDnsFallback:(operation,resultCode)=>networkSettings.withDnsFallback(operation,resultCode),
}
function openDesktopCatalog(location, ownerLibrary) {
  const raw = openCatalog(location, {
    ...catalogOptions,
    knownTitles: () => {
      const profile = ownerLibrary.profile()
      return [
        ...profile.lists.flatMap(list => Object.values(list.items)),
        ...Object.values(profile.history).filter(item => !item.hidden),
      ]
    },
  })
  if (process.platform !== 'darwin') return raw
  const knownTitle = url => {
    const profile = ownerLibrary.profile()
    return profile.history[url] || profile.lists.map(list => list.items[url]).find(Boolean) ||
      raw.shelfRows().flatMap(row => row.items).find(item => item.url === url)
  }
  return {...raw,...openCatalogFailover(raw,knownTitle)}
}
const getTitle=(url,hint)=>decodeTitle(url)?catalog.detail(url,hint):media.detail(url)
const inspectSource=(url,target)=>checkSource(url,{
  fetcher:catalogOptions.fetcher,
  detectBlock:catalogOptions.detectBlock,
  withDnsFallback:catalogOptions.withDnsFallback,
  verifyCatalog:source=>target.check(source),
})

function rememberMedia(item) {
  applyProgress(item.episodes.map(entry=>sync.remoteProgress(entry.id)).filter(Boolean))
  return {kind:'video',item}
}
function saveMediaLinks(records) {
  sync.recordMedia(records)
  if (media.apply(records)) notify({type:'library'})
}
function addDirectMedia(payload, recognizedURL) {
  if (media===deviceMedia) return deviceMedia.addURL(recognizedURL,payload)
  const input=String(payload.url ?? '').trim()
  const source=/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : 'https://'+input
  const row=media.makeLink(source,payload)
  saveMediaLinks([row])
  media.annotate(row.id,typeof payload.imdb==='string' ? payload.imdb.trim() : null)
  return media.detail(row.id)
}
function visibleLibrary() {
  const snapshot=library.snapshot()
  return {...snapshot,history:snapshot.history.filter(item=>!media.unavailable(item.url)),
    lists:snapshot.lists.map(list=>({...list,items:Object.fromEntries(Object.entries(list.items).filter(([id])=>!media.unavailable(id)))}))}
}

async function chooseSourceFile(payload) {
  const target=catalog
  const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[
    {name:'Videos, Medienlisten und Kataloge',extensions:[...formats].map(value=>value.slice(1)).concat('json')}]})
  if (result.canceled) return null
  if (target!==catalog) throw Error('Das Konto hat sich geändert. Wähle die Datei erneut.')
  const filename=result.filePaths[0]
  if (path.extname(filename).toLowerCase()!=='.json') return rememberMedia(media.addFile(filename,payload))

  const entry=fs.statSync(filename)
  if (!entry.isFile() || entry.size>2*1024*1024) throw Error('Wähle eine JSON-Datei bis 2 MB.')
  let data
  try { data=JSON.parse(fs.readFileSync(filename,'utf8').replace(/^\uFEFF/,'')) }
  catch { throw Error('Die Datei enthält kein gültiges JSON.') }
  const object=data && typeof data==='object' && !Array.isArray(data)
  const mediaList=object && (Object.hasOwn(data,'title') || Object.hasOwn(data,'episodes') || Object.hasOwn(data,'sources'))
  const catalogFile=object && (Object.hasOwn(data,'listing') || Object.hasOwn(data,'detail') ||
    (!mediaList && Object.hasOwn(data,'origin')))
  if (catalogFile) {
    if (entry.size>65536) throw Error('Die Katalogdatei darf höchstens 64 KB groß sein.')
    sync.recordCatalog(target.importSource(data,{allowOriginChange:true}))
    return {kind:'catalog'}
  }
  if (!mediaList) {
    throw Error('Die Datei enthält weder einen KinoTix-Katalog noch eine Medienliste.')
  }
  return rememberMedia(media.addList(filename,data))
}

function stop(leaveFullscreen = true) {
  clearInterval(timer)
  clearInterval(nextTimer)
  clearTimeout(undoTimer)
  playToken = undefined
  fullscreen?.detach(leaveFullscreen)
  if (player) {
    win.contentView.removeChildView(player)
    player.webContents.close()
    player = undefined
  }
  playback = undefined
}
const readVideo = `(() => {
  const video = ${playerScript}
  return video ? {time:video.currentTime, duration:video.duration, ended:video.ended, paused:video.paused, seeking:video.seeking,
    readyState:video.readyState, error:video.error?.code ?? null,
    level:video.volume, volumeReady:video[Symbol.for("kinotix-volume-ready")] === true,
  } : null;
})()`

function saveAudio() {
  if (!audioSave) return
  clearTimeout(audioSave)
  audioSave = undefined
  try { deviceLibrary.save() } catch (error) { console.error('Lautstärke konnte nicht gespeichert werden.',error) }
}
function updateAudio(level, muted) {
  const next = {level:Math.round(Math.max(0,Math.min(1,level))*100)/100,muted}
  if (next.level === audio.level && next.muted === audio.muted) return
  audio = next
  deviceLibrary.setAudio(audio)
  clearTimeout(audioSave)
  audioSave = setTimeout(saveAudio,250)
  fullscreen?.update({audio})
}
function updateOutputMute(info) {
  info.contents.setAudioMuted(!info.audioReady || audio.muted || audio.level === 0)
}
function videoCommand(action, value) {
  if (action === 'fullscreen') return fullscreen.toggle()
  if (action === 'exit-fullscreen') return fullscreen.escape()
  if (action === 'mute' || action === 'volume' || action === 'set-volume') {
    if (action !== 'mute' && !Number.isFinite(value)) return false
    const level = action === 'mute' ? audio.level : action === 'volume' ? audio.level + value : value
    updateAudio(level, action === 'mute' && !audio.muted)
    const info = playback
    if (info) {
      updateOutputMute(info)
      if (action !== 'mute') void control(info.frame,'set-volume',audio.level)
    }
    return true
  }
  return control(playback?.frame, action, value)
}
function playerKey(event, input) {
  if (!input.key.startsWith('Media')) return
  const command = keyAction(input)
  if (!command) return
  event.preventDefault()
  void videoCommand(...command)
}
function recordProgress(profile, title, episode, value, options) {
  const saved=library.record(profile,title,episode,value,options)
  if (profile===library.primaryProfile()) {
    sync.record(episode.id,saved,{url:title.url,title:title.title,isSeries:title.isSeries,
      season:episode.season,episode:episode.episode})
  }
  return saved
}
const recordPlayback=(info,value)=>recordProgress(info.profile,info.title,info.episode,value)
async function checkpoint(info = playback) {
  if (!info?.frame || !info.resumed) return
  const frame = info.frame
  const value = await frame.executeJavaScript(readVideo).catch(() => null)
  if (playback !== info || !value || value.error || value.seeking || !Number.isFinite(value.duration) ||
      value.time < 0 || !Number.isFinite(value.time)) return
  info.lastObserved = value
  if (value.time !== info.lastSaved || value.paused !== info.paused || value.ended !== info.ended) {
    info.lastSaved = value.time
    info.paused = value.paused
    recordPlayback(info,value)
  }
  return value
}
async function closePlayback() {
  const request=++playbackRequest
  const info=playback
  await Promise.race([checkpoint(info).catch(()=>{}),delay(850)])
  if (playback===info && request===playbackRequest) stop()
}
function applyProgress(records) {
  const profile = library.primaryProfile()
  let changed = false
  for (const value of records) {
    const item = value.catalog && catalog.has(value.catalog.url) ?
      {title:value.catalog,episode:value.catalog} : media.byProgressID(value.id)
    if (!item || (playback?.profile===profile && playback.episode.id===value.id)) continue
    if (library.record(profile,item.title,item.episode,value,
      {remote:value.updatedAt,force:true,keepHidden:true,save:false})) changed=true
  }
  if (changed) { library.save(); notify({type:'library'}) }
}

function bindDownloads(location=accountFolder) {
  if (process.platform!=='darwin') return
  void downloads?.close()
  if (win && !win.isDestroyed()) win.setProgressBar(-1)
  accountFolder=location
  let progressId
  downloads=require('./mac-downloads.cjs').openDownloads({
    location,library,catalog,network:catalogOptions,
    notify(message) {
      if (win && !win.isDestroyed()) {
        const {job}=message
        if (job?.state==='loading') {
          progressId=job.id
          win.setProgressBar(job.total ? job.bytes/job.total : 2)
        } else if (progressId && progressId===(job?.id || message.removed)) {
          progressId=undefined
          win.setProgressBar(-1)
        }
      }
      notify(message)
    },
    inspect:require('./mac-download-inspect.cjs').inspect,
    playing:id=>playback?.title.offline && playback.episode.id===id,
  })
}

function bindAccount(id) {
  sourceWindow?.view.destroy()
  tv.close()
  ++playbackRequest
  stop()
  const location = id ? path.join(folder,'accounts',id) : folder
  fs.mkdirSync(location,{recursive:true})
  library = id ? openLibrary(location) : deviceLibrary
  catalog = id ? openDesktopCatalog(location,library) : deviceCatalog
  media = id ? openAccountMedia(location,deviceMedia) : deviceMedia
  bindDownloads(location)
  notify({type:'account-library'})
}

function setSleep(input) {
  clearTimeout(sleepJob)
  sleepAtEnd = input === 'episode'
  sleepMinutes = [15,30,45,60,90].includes(input) ? input : null
  fullscreen?.update({sleep:sleepAtEnd?'episode':sleepMinutes})
  if (sleepMinutes) {
    sleepJob = setTimeout(() => {
      sleepMinutes = null
      void videoCommand('pause')
      fullscreen.update({sleep:null,notice:'Schlaftimer · Wiedergabe angehalten'})
    }, input * 60000)
  }
  return true
}
function nextEpisode(info) {
  return info.title.episodes[info.title.episodes.findIndex(item=>item.id===info.episode.id)+1]
}
async function goNext(info) {
  const next = info && nextEpisode(info)
  if (!next) return false
  clearInterval(nextTimer)
  await checkpoint(info)
  if (playback!==info) return false
  const {url,title,isSeries,year,imdb}=info.title
  return startPlayer({url,title,isSeries,year,imdb,season:next.season,episode:next.episode,offline:info.title.offline})
}
function countdown(info) {
  if (!nextEpisode(info)) return
  let seconds=8
  fullscreen.update({countdown:seconds})
  nextTimer=setInterval(()=>{
    if (--seconds) fullscreen.update({countdown:seconds})
    else { clearInterval(nextTimer); void goNext(info).catch(()=>fullscreen.update({error:'Die nächste Folge konnte nicht geöffnet werden.'})) }
  },1000)
}
async function switchVariant(info, action, value) {
  if (!info || !Number.isInteger(value)) return false
  const source = action==='source' ? value : info.selection.source
  const quality = action==='quality' ? value : 0
  if (!info.episode.sources[source]?.variants[quality] ||
      (!info.failed && info.selection.source===source && info.selection.quality===quality)) return false
  const current=await checkpoint(info)
  if (playback!==info || info.requestID!==playbackRequest) return false
  return mountVariant(info.title,info.episode,info.profile,{source,quality},{
    ...resumeDetails(info,current),attempted:new Set(),notice:null,
  },info.requestID)
}
function resumeDetails(info, current=info.lastObserved) {
  return {...info.request,position:current?.time ?? info.resumePosition,
    autoplay:current ? !current.paused : info.request.autoplay,skipped:info.skipped,audioChoice:info.audioChoice}
}
function recoverVariant(info, mediaFailed = false) {
  if (playback!==info || info.requestID!==playbackRequest || info.failed) return false
  if (mediaFailed && !info.resumed && info.startupDnsError) {
    info.startupDnsError=false
    if (networkSettings.retryDns('dns',info.startedWithSecureDns)) {
      return mountVariant(info.title,info.episode,info.profile,info.selection,{
        ...resumeDetails(info),attempted:info.attempted,notice:'Wiedergabe wird mit sicherem DNS erneut versucht.',
      },info.requestID)
    }
  }
  const {sources}=info.episode
  const attempted=info.attempted
  attempted.add(sources[info.selection.source].variants[info.selection.quality].url)
  const selection=fallbackVariant(sources,info.selection,attempted)
  if (selection) {
    const notice=selection.source===info.selection.source?'Andere Qualität wird geladen':
      'Andere Quelle wird geladen · '+sources[selection.source].name
    return mountVariant(info.title,info.episode,info.profile,selection,
      {...resumeDetails(info),attempted,notice},info.requestID)
  }
  clearInterval(timer)
  info.failed=true
  const primary=process.platform==='darwin' && !info.title.offline && decodeTitle(info.title.url)
  if (primary) {
    const excluded=new Set(info.excludedCatalogs)
    excluded.add(info.title.playbackCatalogId || primary.id)
    if (catalog.list().some(source=>!excluded.has(source.id))) return recoverCatalog(info,excluded)
  }
  fullscreen.update({ready:false,notice:null,error:'Dieses Video konnte nicht abgespielt werden. Prüfe die Datei oder den Link und öffne es erneut.'})
  return false
}
async function recoverCatalog(info,excluded) {
  fullscreen.update({ready:false,notice:'Weitere Kataloge werden geprüft …'})
  try {
    const {title,episode}=await catalog.playback(info.title.url,info.episode.season,info.episode.episode,
      info.title,{excludeCatalogIds:excluded})
    if (playback!==info || info.requestID!==playbackRequest) return false
    const provider=title.playbackProvider || catalog.list().find(source=>source.id===decodeTitle(title.url)?.id)?.name
    return mountVariant(title,episode,info.profile,{source:0,quality:0},{
      ...resumeDetails(info),excludedCatalogs:excluded,attempted:new Set(),
      notice:provider ? 'Wiedergabe über '+provider : 'Andere Quelle wird geladen',
    },info.requestID)
  } catch (error) {
    if (playback===info && info.requestID===playbackRequest) {
      fullscreen.update({ready:false,notice:null,error:error.message || 'Kein weiterer Katalog kann diese Folge abspielen.'})
    }
    return false
  }
}
async function poll(info, view, token) {
  if (info.polling || view.isDestroyed() || token !== playToken) return
  info.polling = true
  try {
    const initialAudio = audio
    const frame=view.mainFrame
    const value=await frame.executeJavaScript(readVideo).catch(()=>null)
    if (token !== playToken) return
    if (value?.error) return recoverVariant(info,true)
    const now=Date.now()
    if (!value || !Number.isFinite(value.duration) || value.duration<=0) {
      if (now-(info.stalledAt ??= now)>mediaTimeout) return recoverVariant(info)
      return
    }
    const stalled=value.seeking || (!info.resumed && value.readyState<2) || (!value.ended && !value.paused &&
      (value.readyState<2 || Math.abs(value.time-(info.lastObserved?.time ?? -1))<.05))
    if (stalled) {
      if (now-(info.stalledAt ??= now)>mediaTimeout) return recoverVariant(info)
    } else info.stalledAt=undefined
    if (info.resumed) info.lastObserved=value
    info.frame = frame
    if (info.duration!==value.duration) {
      info.duration=value.duration
      fullscreen.update({segments:timelineSegments(info.markers,info.duration)})
    }
    if (!value.volumeReady) {
      if (!await control(frame,'set-volume',audio.level) || token !== playToken) return
      info.audioReady = true
      updateOutputMute(info)
    } else if (initialAudio === audio && Number.isFinite(value.level) && Math.abs(value.level-audio.level) >= .005) {
      updateAudio(value.level,audio.muted)
      updateOutputMute(info)
    }
    if (!info.resumed) {
      const resume = Math.min(info.resumePosition,Math.max(0,value.duration-.1))
      if (value.readyState<2 || value.seeking) return
      if (resume>0 && !info.resumeRequested) {
        info.resumeRequested=true
        if (!await control(frame,'seek',resume) && token===playToken) recoverVariant(info)
        return
      }
      if (token!==playToken) return
      info.resumed = true
      info.lastObserved={...value,paused:info.request.autoplay===false}
      fullscreen.update({ready:true})
      if (info.request.autoplay!==false) void control(frame,'play')
      return
    }
    const justUndidSkip = Date.now() < (info.skipPausedUntil ?? 0)
    const skip = !justUndidSkip && !value.paused && !value.seeking && autoSkip(info.markers,info.skipped,value.time,value.duration)
    if (skip && await control(frame,'seek',skip.target) && token === playToken) {
      info.skipped.add(segmentKey(skip.mark))
      info.undo = {type:skip.mark.type,time:value.time}
      info.visibleMarker = null
      fullscreen.update({undo:info.undo,marker:null})
      clearTimeout(undoTimer)
      undoTimer=setTimeout(()=>{if(playback===info) {info.undo=null;fullscreen.update({undo:null})}},6000)
      return
    }
    const nextMarker = info.markers.find(mark => destination(mark, value.time, value.duration) !== null)
    if (nextMarker !== info.visibleMarker) {
      info.visibleMarker = nextMarker
      fullscreen.update({marker:nextMarker ?? null})
    }
    if (Math.abs(value.time-info.lastSaved) >= 4 || value.paused !== info.paused || (value.ended && !info.ended)) {
      info.lastSaved = value.time
      info.paused = value.paused
      recordPlayback(info,value)
    }
    const sleeping = sleepAtEnd && (value.ended || value.duration-value.time <= 1.25)
    if ((value.ended || sleeping) && !info.ended) {
      info.ended = true
      if (sleeping) {
        setSleep(null)
        await control(frame,'pause')
        fullscreen.update({notice:'Schlaftimer · Wiedergabe angehalten'})
      }
      else countdown(info)
    }
  } finally { info.polling = false }
}
async function playbackDetails(details) {
  return decodeTitle(details.url)?await catalog.playback(details.url,details.season,details.episode,details):
    {title:media.detail(details.url),episode:media.episode(details.url,details.season,details.episode)}
}
async function startPlayer(details) {
  const request=++playbackRequest
  const offline=downloads && decodeTitle(details.url) && downloads.playback(details)
  if (downloads && details.offline && !offline) throw Error('Öffne die Downloads und lade die Datei erneut.')
  let result
  if (offline && (details.offline || !net.isOnline())) result=offline
  else {
    try { result=await playbackDetails(details) }
    catch (error) {
      if (!offline) throw error
      result=offline
    }
  }
  const {title,episode}=result
  if (request!==playbackRequest || !win || win.isDestroyed()) return false
  const selection = {source:details.source ?? 0,quality:details.quality ?? 0}
  return mountVariant(title,episode,library.profile(),selection,details,request)
}
function mountVariant(title,episode,profile,selection,details,requestID) {
  const variant = episode?.sources[selection.source]?.variants[selection.quality]
  if (!variant) throw Error('Diese Quelle oder Qualitätsstufe ist nicht verfügbar.')
  stop(false)
  player = new WebContentsView({webPreferences:{...webOptions,enableBlinkFeatures:'AudioVideoTracks',
    partition:'kino-public-player',preload:path.join(__dirname,'preload.cjs'),
    ...(process.platform==='darwin' ? {backgroundThrottling:false} : {})}})
  player.setBackgroundColor('#000000')
  const view = player.webContents
  view.setWindowOpenHandler(()=>({action:'deny'}))
  view.on('will-navigate',event=>event.preventDefault())
  const token = playToken = Symbol()
  const local={...episode.segments,...variant.segments}
  const previous=profile.history[title.url]?.episodes[episode.season+':'+episode.episode]
  const resumePosition=Number.isFinite(details.position) && details.position>=0?details.position:
    previous && !previous.finished?previous.time:0
  const info = playback = {contents:view,audioReady:false,title,episode,profile,selection,
    excludedCatalogs:details.excludedCatalogs instanceof Set ? details.excludedCatalogs : new Set(),
    skipped:details.skipped instanceof Set ? details.skipped : new Set(),request:details,requestID,resumePosition,
    audioChoice:details.audioChoice,
    attempted:details.attempted instanceof Set ? details.attempted : new Set(),resumed:false,lastSaved:0,
    mediaURL:variant.url,startedWithSecureDns:networkSettings.state().secureActive,
    stalledAt:Date.now(),markers:readSegments(null,local)}
  updateOutputMute(info)
  view.on('before-input-event',playerKey)
  if (!title.offline) void getMarkers(title,episode,local).then(markers=>{
    if (token!==playToken) return
    info.markers=markers
    fullscreen.update({segments:timelineSegments(markers,info.duration)})
  })
  win.contentView.addChildView(player)
  fullscreen.bounds(details.bounds)
  fullscreen.attach(player,{title:title.title+(title.isSeries?' · S'+episode.season+' F'+episode.episode:''),audio,
    sources:episode.sources.map(value=>({name:value.name,heights:value.variants.map(item=>item.height)})),
    ...selection,next:Boolean(nextEpisode(info)),sleep:sleepAtEnd?'episode':sleepMinutes,segments:[],
    notice:details.notice ?? (title.offline ? 'Offline · Auf diesem Mac' : title.playbackProvider ? 'Wiedergabe über '+title.playbackProvider : null),
    audioChoice:info.audioChoice,audioLanguage:deviceLibrary.audioLanguage(),
    macOS:process.platform==='darwin'})
  void view.loadFile(path.join(__dirname,'media.html'),{hash:encodeURIComponent(variant.url)})
    .catch(()=>{if (token===playToken) recoverVariant(info)})
  timer=setInterval(()=>void poll(info,view,token).catch(()=>{}),750)
  return true
}

ipcMain.handle('kino', async (event, action, payload = {}) => {
  if (action === 'player-control' && fullscreen?.contains(event.sender)
      && event.senderFrame?.url === event.sender.getURL()) {
    if (payload.action === 'state') return fullscreen.snapshot()
    if (payload.action === 'back') { notify({type:'player-back'}); return true }
    if (payload.action === 'next') return goNext(playback)
    if (payload.action === 'cancel') {
      clearInterval(nextTimer)
      fullscreen.update({countdown:0})
      return
    }
    if (payload.action === 'marker' && playback?.visibleMarker) return videoCommand('seek',playback.visibleMarker.end)
    if (payload.action === 'undo' && playback?.undo) {
      const info=playback
      const time=info.undo.time
      info.undo=null
      info.skipPausedUntil=Date.now()+10000
      fullscreen.update({undo:null})
      return videoCommand('seek',time)
    }
    if (payload.action === 'source' || payload.action === 'quality') return switchVariant(playback,payload.action,payload.value)
    if (payload.action === 'audio-track') {
      if (!playback || !payload.value || typeof payload.value.language!=='string' ||
          typeof payload.value.label!=='string' || !Number.isInteger(payload.value.index) ||
          payload.value.index<0 || payload.value.index>255) return false
      const language=payload.value.language.trim().toLowerCase()
      if (language && (language.length>40 || !/^[a-z]{2,8}(?:-[a-z0-9]{1,8})*$/.test(language))) return false
      playback.audioChoice={language,label:payload.value.label.trim().slice(0,100),index:payload.value.index}
      if (language) deviceLibrary.setAudioLanguage(language)
      fullscreen.update({audioChoice:playback.audioChoice,audioLanguage:deviceLibrary.audioLanguage()})
      return true
    }
    if (payload.action === 'sleep') return setSleep(payload.value)
    if (['toggle','jump','seek','set-volume','mute','volume','fullscreen','exit-fullscreen'].includes(payload.action)) return videoCommand(payload.action,payload.value)
    return false
  }
  if (!win || event.sender !== win.webContents || event.senderFrame?.url !== win.webContents.getURL()) throw Error('Zugriff verweigert.')
  if (downloads && typeof action==='string' && action.startsWith('download-')) return downloads.handle(action,payload)
  if (action === 'tv-devices') return tv.list()
  if (action === 'tv-play') {
    const profile=library.profile()
    const {title,episode}=await playbackDetails(payload)
    if (profile!==library.profile()) throw Error('Das Profil hat sich geändert.')
    const variant=episode?.sources.find(source=>source.variants.length)?.variants[0]
    if (!variant) throw Error('Für diese Folge ist keine Videoquelle verfügbar.')
    const saved=profile.history[title.url]?.episodes[episode.season+':'+episode.episode]
    return tv.play(payload.target,variant.url,title.title,saved?.finished ? 0 : saved?.time)
  }
  if (action === 'updates-state') return updater.state()
  if (action === 'updates-check') return updater.check()
  if (action === 'updates-install') return updater.install()
  if (action === 'network-state') return networkSettings.state()
  if (action === 'network-set') return networkSettings.set(payload.mode)
  if (action === 'network-restart') {
    const { mode, activeMode } = networkSettings.state()
    if (mode === activeMode || quitting || networkRestartPending) return false
    if (['checking','downloading','ready'].includes(updater.state().phase)) {
      throw Error('Schließe zuerst das laufende Update ab. Die DNS-Einstellung gilt beim nächsten Start.')
    }
    networkRestartPending = true
    setImmediate(() => {
      app.relaunch()
      app.quit()
    })
    return true
  }
  if (action === 'sync-state') return sync.status()
  if (action === 'sync-sign-in') { await closePlayback(); return sync.signIn(payload.method==='phone' ? 'phone' : 'browser') }
  if (action === 'sync-phone-confirm') return sync.confirmPhone()
  if (action === 'sync-phone-cancel') return sync.cancelPhone()
  if (action === 'sync-sign-out') { await closePlayback(); return sync.signOut() }
  if (action === 'sync-refresh') { await sync.exchange(); return sync.status() }
  if (action === 'media-local-candidates') return media===deviceMedia ? [] : media.copyable()
  if (action === 'media-copy-local') {
    if (media===deviceMedia || !Array.isArray(payload.ids) || payload.ids.length>1000) {
      throw Error('Wähle lokale Videolinks in deinem KinoTix-Konto.')
    }
    const records=media.copy(new Set(payload.ids))
    if (records.length) {
      saveMediaLinks(records)
      applyProgress(records.map(row=>sync.remoteProgress(row.id)).filter(Boolean))
    }
    return records.length
  }
  if (action === 'media-remove-local') {
    deviceMedia.removeLocal(payload.id)
    return true
  }
  if (action === 'media-remove-link') {
    if (media===deviceMedia) throw Error('Öffne dein KinoTix-Konto.')
    saveMediaLinks([media.remove(payload.id)])
    return true
  }
  if (action === 'source-preview') {
    let origin
    try { origin=catalogDomain(payload.url) } catch {}
    const known=origin && (catalog.sourceByOrigin(origin) || deviceCatalog.sourceByOrigin(origin))
    if (known) return {kind:'domain',name:known.name,message:'Für diese Domain sind auf diesem PC bereits Katalogregeln gespeichert.'}
    const {source,...result}=await inspectSource(payload.url,catalog)
    if (origin && result.kind==='website') return {kind:'domain',name:new URL(origin).hostname,
      message:'KinoTix kann diese Domain speichern und auf der Startseite nach Titeln suchen.'}
    return result
  }
  if (action === 'source-add') {
    const target=catalog
    const result=await inspectSource(payload.url,target)
    if (target!==catalog) throw Error('Das Konto hat sich geändert. Prüfe die Adresse erneut.')
    if (result.kind==='video') return rememberMedia(addDirectMedia(payload,result.url))
    if (result.kind==='catalog') {
      sync.recordCatalog(target.importSource(result.source))
      return {kind:'catalog'}
    }
    throw Error(result.message)
  }
  if (action === 'source-file') return chooseSourceFile(payload)
  if (action === 'catalog-add-domain') {
    const target=catalog
    const source=await target.resolveDomain(payload.domain,deviceCatalog,origin=>checkSource(origin,catalogOptions))
    if (target!==catalog) throw Error('Das Konto hat sich geändert. Gib die Domain erneut ein.')
    if (!target.sourceByOrigin(source.origin)) sync.recordCatalog(target.importSource(source))
    return {kind:'catalog'}
  }
  if (action === 'catalog-home') return catalog.home()
  if (action === 'catalog-saved') return catalog.shelfRows()
  if (action === 'catalog-browse') return catalog.browse(payload.id,payload.page)
  if (action === 'catalog-cover') return catalog.cover(payload.url)
  if (action === 'catalog-state') return {sources:catalog.list(),available:catalog!==deviceCatalog && catalog.missingFrom(deviceCatalog).length>0}
  if (action === 'catalog-open-browser' && process.platform === 'darwin') {
    const address = catalog.browserAddress(payload.id, payload.title)
    await shell.openExternal(address)
    return
  }
  if (action === 'catalog-show-site') {
    const address=catalog.browserAddress(payload.id,payload.title)
    if (sourceWindow?.id===payload.id && new URL(sourceWindow.address).origin===new URL(address).origin) {
      const {view}=sourceWindow
      if (view.webContents.getURL()!==address) await view.loadURL(address)
      if (!view.isDestroyed()) view.focus()
      return
    }
    sourceWindow?.view.destroy()
    const target=catalog, profile=library.profile()
    const {view,ready}=openSourceWindow(win,address,(url,label)=>{
      if (target!==catalog || profile!==library.profile()) throw Error('Das Profil hat sich geändert. Öffne die Seite erneut.')
      const title=catalog.pageBookmark(payload.id,url,label)
      const list=profile.lists.find(list=>list.id==='default') || profile.lists[0]
      if (!list.items[title.url]) library.toggle(list,title)
      notify({type:'library'})
    })
    sourceWindow={view,address,id:payload.id}
    view.once('closed',()=>{if (sourceWindow?.view===view) sourceWindow=undefined})
    await ready
    return
  }
  if (action === 'catalog-import') {
    const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[{name:'Katalogdatei',extensions:['json']}]})
    if (result.canceled) return false
    const row=catalog.importFile(result.filePaths[0])
    sync.recordCatalog(row)
    return true
  }
  if (action === 'catalog-remove') {
    sync.recordCatalog(catalog.remove(payload.id))
    if (sourceWindow?.id===payload.id) sourceWindow.view.destroy()
    return true
  }
  if (action === 'catalog-copy-local' && catalog!==deviceCatalog) {
    for (const source of catalog.missingFrom(deviceCatalog)) sync.recordCatalog(catalog.importSource(source))
    return true
  }
  if (action === 'media-add') {
    let item
    if (payload.local) {
      const result=await dialog.showOpenDialog(win,{properties:['openFile'],filters:[
        {name:'Video oder Medienliste',extensions:[...formats].map(value=>value.slice(1)).concat('json')}]})
      if (result.canceled) return null
      const filename=result.filePaths[0]
      item=path.extname(filename).toLowerCase()==='.json'?media.addList(filename):media.addFile(filename,payload)
    } else if (media!==deviceMedia) {
      const target=catalog
      const result=await inspectSource(payload.url,target)
      if (target!==catalog) throw Error('Das Konto hat sich geändert. Prüfe die Adresse erneut.')
      if (result.kind!=='video') throw Error(result.message)
      item=addDirectMedia(payload,result.url)
    } else item=deviceMedia.addURL(payload.url,payload)
    applyProgress(item.episodes.map(entry=>sync.remoteProgress(entry.id)).filter(Boolean))
    return item
  }
  if (action === 'home') return media.all()
  if (action === 'search' || action === 'search-local') {
    const query=String(payload.query ?? '').trim().slice(0,125)
    const terms=query.toLocaleLowerCase('de-DE').normalize('NFD').replace(/\p{Diacritic}/gu,'').split(/\s+/).filter(Boolean)
    const known=[...media.all(),...catalog.localSearchRows()]
    const local=known.filter(item=>{
      const name=item.title.toLocaleLowerCase('de-DE').normalize('NFD').replace(/\p{Diacritic}/gu,'')
      return terms.every(term=>name.includes(term))
    })
    if (action==='search-local') return local.slice(0,100)
    const {items,issues}=await catalog.searchResults(query)
    const unique=new Map()
    for (const row of [...local.filter(row=>!decodeTitle(row.url)),...items,...local]) {
      if (!unique.has(row.url)) unique.set(row.url,row)
    }
    const entries=[...unique.values()].slice(0,100)
    return payload.reportIssues ? {items:entries,issues} : entries
  }
  if (action === 'title') {
    let title
    const owner=library.profile()
    try { title=await getTitle(payload.url,payload) }
    catch (error) {
      if (owner!==library.profile()) throw Error('Das Profil hat sich geändert.')
      const ref=decodeTitle(payload.url)
      if (payload.reportIssues && ref && error.code) {
        const saved=library.profile().lists.map(list=>list.items[payload.url]).find(Boolean) ||
          library.profile().history[payload.url] || catalog.shelfRows().find(row=>row.id===ref.id)?.items.find(row=>row.url===payload.url)
        return {id:ref.id,issue:error.message,issueCode:error.code,saved}
      }
      throw error
    }
    if (owner!==library.profile()) throw Error('Das Profil hat sich geändert.')
    applyProgress(title.episodes.map(entry=>sync.remoteProgress(entry.id)).filter(Boolean))
    return title
  }
  if (action === 'history') return visibleLibrary().history
  if (action === 'library') return visibleLibrary()
  if (action === 'profile-new' || action === 'profile-select') {
    sourceWindow?.view.destroy()
    await closePlayback()
    setSleep(null)
    const previous=library.profile()
    const snapshot=action==='profile-new'?library.addProfile(String(payload.name).trim()):library.select(payload.id)
    if (previous!==library.profile()) bindDownloads()
    return snapshot
  }
  if (action === 'list-add') return library.addList(String(payload.name).trim())
  if (action === 'list-toggle') {
    const profile=library.profile()
    const list = profile.lists.find(entry => entry.id === payload.list)
    const saved=profile.lists.map(entry=>entry.items[payload.url]).find(Boolean)
    const title = saved || await getTitle(payload.url)
    if (profile!==library.profile()) throw Error('Das Profil hat sich geändert.')
    if (!list || !title) throw Error('Die Liste oder der Titel fehlt.')
    return library.toggle(list,title)
  }
  if (action === 'list-check') return library.snapshot()
  if (action === 'news-seen') return library.viewed(payload.url)
  if (action === 'hide') {
    const item = library.profile().history[payload.url]
    if (item) { item.hidden = true; library.save() }
    return library.snapshot()
  }
  if (action === 'play') {
    await checkpoint()
    return startPlayer(payload)
  }
  if (action === 'mark') {
    const title = await getTitle(payload.url)
    const episode = title?.episodes.find(entry => entry.season === payload.season && entry.episode === payload.episode)
    if (episode) {
      const p = library.profile()
      const old = p.history[title.url]?.episodes[episode.season + ':' + episode.episode]
      const finished = payload.finished ?? true
      recordProgress(p,title,episode,{time:finished ? old?.time ?? 0 : 0,duration:old?.duration ?? 0,finished},{force:true})
    }
    return
  }
  if (action === 'video') return videoCommand(payload.action,payload.value)
  if (action === 'bounds') return fullscreen.bounds(payload)
  if (action === 'fullscreen') return fullscreen.toggle()
  if (action === 'close') return closePlayback()
  throw Error('Unbekannte Aktion.')
})

function createWindow() {
  const chrome = process.platform === 'darwin' ? {titleBarStyle:'hiddenInset'} : {autoHideMenuBar:true}
  win = new BrowserWindow({ width:1320, height:860, minWidth:740, minHeight:540, ...chrome,
    backgroundColor:'#090b11', icon:path.join(__dirname,'art','mark.png'),
    webPreferences:{ ...webOptions, preload:path.join(__dirname,'preload.cjs') } })
  win.webContents.setWindowOpenHandler(() => ({ action:'deny' }))
  win.webContents.on('will-navigate', event => event.preventDefault())
  fullscreen = createFullscreen(win)
  win.webContents.on('before-input-event', (event,input) => {
    if (input.type === 'keyDown' && input.key === 'Escape' && fullscreen.escape()) event.preventDefault()
  })
  let closing = false
  win.on('close', event => {
    if (closing || quitting) return
    event.preventDefault()
    closing = true
    void closePlayback().finally(() => {
      if (!win.isDestroyed()) win.close()
    })
  })
  const options = firstWindow && process.platform === 'darwin' ? {query:{intro:'1'}} : {}
  firstWindow = false
  win.loadFile(path.join(__dirname,'index.html'), options).catch(console.error)
}
app.on('second-instance', () => { if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus() } })
app.whenReady().then(() => {
  folder = app.getPath('userData')
  fs.mkdirSync(folder,{recursive:true})
  networkSettings = openNetworkSettings(folder, app)
  const playerSession = session.fromPartition('kino-public-player')
  playerSession.setPermissionRequestHandler((_contents,_permission,finish)=>finish(false))
  playerSession.webRequest.onErrorOccurred({urls:['https://*/*']},details=>{
    const info=playback
    // Preview and buffering failures cannot restart an already loaded stream.
    if (!info || info.failed || info.resumed || info.startedWithSecureDns || info.requestID!==playbackRequest) return
    if (details.resourceType!=='media' || (details.webContentsId ?? details.webContents?.id)!==info.contents.id ||
        details.url!==info.mediaURL || !isDnsError(details.error)) return
    info.startupDnsError=true
  })
  library = deviceLibrary = openLibrary(folder)
  media = deviceMedia = openMedia(folder)
  catalog = deviceCatalog = openDesktopCatalog(folder,deviceLibrary)
  bindDownloads(folder)
  audio = deviceLibrary.audio()
  let config
  try { config=JSON.parse(fs.readFileSync(path.join(__dirname,'supabase.json'),'utf8')) } catch {}
  sync = createAccountSync({folder,safeStorage,openExternal:url=>shell.openExternal(url),bind:bindAccount,apply:applyProgress,
    applyCatalogs:items=>{if(catalog.apply(items)) notify({type:'library'})},
    applyMedia:items=>{if(media!==deviceMedia && media.apply(items)) notify({type:'library'})},notify,config})
  updater = createUpdater({app,notify})
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    { role:'appMenu' }, { role:'editMenu' }, { role:'viewMenu', submenu:[{ role:'togglefullscreen' }] }, { role:'windowMenu' },
  ]))
  createWindow()
  updater.start()
  void sync.start()
  app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow() })
})
let quitting = false
app.on('before-quit', event => {
  if (quitting || !sync) return
  tv.close()
  saveAudio()
  quitting=true
  event.preventDefault()
  void Promise.all([closePlayback(),Promise.race([downloads?.close(),delay(1500)])])
    .then(()=>Promise.race([sync.stop(),delay(1250)])).finally(()=>app.quit())
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
