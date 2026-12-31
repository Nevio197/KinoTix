const { app, BrowserWindow, WebContentsView, ipcMain, session, Menu, net, shell, safeStorage, dialog } = require('electron')
const fs = require('node:fs')
const path = require('node:path')
const { setTimeout: delay } = require('node:timers/promises')
const {createDiscovery,discovery,compact}=require('./discovery.cjs')
const {createFeatures}=require('./profile-features.cjs')
const {desktopRoom,inviteText}=require('./desktop-room.cjs')
const {code:invitationCode}=require('./kino-room.js')
const core=require('./kino-core.js')
const {previews,coverColors}=require('./previews.cjs')
const trailers=previews()
const coverColor=coverColors()
const { openLibrary,sharesHistory } = require('./library.cjs')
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
const {watchLink,sameLength,roomPicture,compatible,remainingOption,isPlaylist,fixedHeight,fitsHeight}=require('./playback-plan.cjs')
const {playbackNetwork}=require('./playback-network.cjs')
const { controller, keyAction } = require('./playback-controls.cjs')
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
let community,features,discover,pendingInvite='',profileInterval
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
function addDirectMedia(payload, recognizedURL,hls=false) {
  if (media===deviceMedia) return deviceMedia.addURL(recognizedURL,{...payload,hls})
  const input=String(payload.url ?? '').trim()
  const source=/^[a-z][a-z0-9+.-]*:\/\//i.test(input) ? input : 'https://'+input
  const row=media.makeLink(source,payload)
  saveMediaLinks([row])
  media.setPlaylist(row.id,hls)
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
  features?.finish()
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
    readyState:video.readyState, videoWidth:video.videoWidth, videoHeight:video.videoHeight,
    error:video.error?.code ?? null, rate:video.playbackRate,
    buffer:(()=>{for(let i=0;i<video.buffered.length;i++) if(video.buffered.start(i)<=video.currentTime && video.buffered.end(i)>=video.currentTime) return video.buffered.end(i)-video.currentTime;return 0})(),
    decodedBytes:(video.webkitVideoDecodedByteCount||0)+(video.webkitAudioDecodedByteCount||0),
    audioTrack:(()=>{const tracks=Array.from(video.audioTracks||[]),i=tracks.findIndex(t=>t.enabled)
      return i<0?null:{language:tracks[i].language,label:tracks[i].label,index:i}})(),
    textTrack:(()=>{const tracks=Array.from(video.textTracks||[]),i=tracks.findIndex(t=>t.mode==='showing')
      return i<0?null:{language:tracks[i].language,label:tracks[i].label,index:i}})(),
    adaptiveError:video.dataset.streamError==='true',
    adaptive:video.dataset.adaptive==='true',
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
  if (playback?.request.together && ['toggle','seek','jump','play','pause'].includes(action)) {
    return community.drive(playback,action,value)
  }
  if (['seek','jump'].includes(action)) features?.finish()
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
  if (saved && profile===library.primaryProfile()) {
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
      value.time < 0 || !Number.isFinite(value.time) || !community.canRecord(info,value)) return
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
      {title:catalog.listedTitle(value.catalog),episode:value.catalog} : media.byProgressID(value.id)
    if (!item || (playback?.profile===profile && playback.episode.id===value.id)) continue
    if (library.record(profile,item.title,item.episode,value,
      {remote:value.updatedAt,force:true,keepHidden:true,save:false})) changed=true
  }
  if (changed) { library.save(); notify({type:'library'}) }
}

function bindFeatures(location) {
  trailers.close()
  community?.stop()
  features?.stop()
  const profile=library.profile()
  const cloud=()=>library!==deviceLibrary && library.profile()===profile && profile===library.primaryProfile() && sync?.status().connected && sync
  discover=createDiscovery({media,catalog,library,getTitle,downloads})
  features=createFeatures({folder:location,library,cloud,notify})
  community=desktopRoom({cloud,discover,notify,remember:features.remember,player:()=>playback,control,
    update:values=>fullscreen?.update(values)})
  features.schedule(300)
}
function bindDownloads(location=accountFolder) {
  void downloads?.close()
  if (win && !win.isDestroyed()) win.setProgressBar(-1)
  accountFolder=location
  let progressId
  downloads=require('./downloads.cjs').openDownloads({
    location,library,catalog,media,network:catalogOptions,
    audioLanguage:()=>deviceLibrary.audioLanguage(),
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
    inspect:require('./download-inspect.cjs').inspect,
    playing:id=>playback?.title.offline && (playback.episode.id===id || playback.title.downloadID===id),
  })
  bindFeatures(location)
}

function bindAccount(id) {
  if(library!==deviceLibrary) forgetInvitation()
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
  if (info.request.together) return community.next(info,next)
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
function noteSource(info,kind,value) {
  // A DNS outage or a disconnected local network is not evidence against a source.
  const owner=info.features
  if(!owner || info.mediaURL.startsWith('file:') || info.title.offline) return
  if(kind==='failure' || kind==='stall') {
    if(!net.isOnline()) return
    if(!sync?.status().connected) {
      // For guests, only attribute a decoder error or HTTP response to a server.
      if(info.mediaError!==3 && !info.httpError) return
      owner.recordSource(info,kind,value)
      return
    }
    void sync.experience('network').then(answer=>{
      if (answer?.now && owner===features && net.isOnline()) owner.recordSource(info,kind,value)
    }).catch(()=>{})
    return
  }
  owner.recordSource(info,kind,value)
}
function measureSource(info,v,stalled,now) {
  const started=info.waitStart
  if (stalled && !v.seeking && !v.paused && !v.ended) info.waitStart??=now
  else if (started) {
    if(!v.seeking && now-started>800) noteSource(info,'stall',(now-started)/1000)
    info.waitStart=null
  }
  const elapsed=now-(info.observedAt||now)
  info.observedAt=now
  if (!v.paused && !v.seeking && !stalled && elapsed<1000) info.goodMs=(info.goodMs||0)+elapsed
  if (!info.scored && (info.goodMs>=15000 || v.ended && info.goodMs>1000)) {
    info.scored=true
    noteSource(info,'success')
  }
}
async function switchVariant(info,action,value) {
  if (!info || !Number.isInteger(value) || info.switching) return false
  const {sources}=info.episode
  const previous=sources[info.selection.source]
  const currentVariant=previous.variants[info.selection.quality]
  if(action==='quality' && value===-1) {
    info.request.auto=true
    info.request.adaptiveHeight=-1
    info.network=undefined
    fullscreen.update({automatic:true,notice:'Qualität · Automatisch'})
    return true
  }
  const source=action==='source'?value:info.selection.source
  const next=sources[source]
  if(!next) return false
  const fixed=fixedHeight(info)
  const byHeight=next.variants.findIndex(v=>fixed==null ? v.height===currentVariant.height : fitsHeight(v,fixed))
  const quality=action==='source'?Math.max(0,byHeight):value
  const variant=next.variants[quality]
  if(!variant) return false
  if(action==='source' && info.request.auto===false && byHeight<0) {
    fullscreen.update({notice:'Diese Quelle bietet die gewählte Auflösung nicht an. Wähle zuerst „Automatisch“.'})
    return false
  }
  if(action!=='source' && !compatible(info.title,previous,currentVariant,next,variant)) {
    fullscreen.update({notice:'Die andere Auflösung hat eine abweichende Sprache oder Schnittfassung.'})
    return false
  }
  const automatic=action==='quality'?false:info.request.auto
  const manualSource=action==='source' || info.request.manualSource
  if (!info.failed && info.selection.source===source && info.selection.quality===quality) {
    info.request.auto=automatic
    info.request.manualSource=manualSource
    fullscreen.update({automatic})
    return true
  }
  info.switching=true
  try {
    const current=await checkpoint(info)
    if (playback!==info || info.requestID!==playbackRequest) return false
    const changes={...resumeDetails(info,current),auto:automatic,manualSource,
      adaptiveHeight:action==='quality'?-1:fixed ?? -1,
      attempted:action==='adapt'?info.attempted:new Set(),
      notice:action==='adapt'?'Automatisch · '+variant.height+'p':null}
    if(action==='adapt' && variant.height<currentVariant.height) {
      // If the previous recovery was short-lived, spend more time on the
      // stable level. A required downshift must never be blocked by this.
      const now=Date.now()
      changes.lastDrop=now
      changes.retryHigherAt=now+(now-(info.request.lastDrop || 0)<120000?180000:35000)
    } else if (action!=='adapt') {
      changes.lastDrop=undefined
      changes.retryHigherAt=undefined
    }
    if (action==='source' && community.rejected(info)) {
      changes.expectedDuration=undefined
      changes.position=0
    } else if (!info.failed) changes.restore={selection:info.selection,auto:info.request.auto,manualSource:info.request.manualSource,
      adaptiveHeight:info.request.adaptiveHeight}
    if (info.waitStart && Date.now()-info.waitStart>750) noteSource(info,'stall',(Date.now()-info.waitStart)/1000)
    return mountVariant(info.title,info.episode,info.profile,{source,quality},changes,info.requestID)
  } finally {info.switching=false}
}
function resumeDetails(info,current=info.lastObserved) {
  return {...info.request,position:current?.time ?? info.resumePosition,
    autoplay:current && !info.request.together ? !current.paused : info.request.autoplay,skipped:info.skipped,
    expectedDuration:info.request.expectedDuration || info.duration,adaptiveHeight:fixedHeight(info) ?? -1,
    audioChoice:info.audioChoice || current?.audioTrack,subtitleChoice:info.subtitleChoice || current?.textTrack,
    restore:undefined}
}
function restoreVariant(info) {
  const restore=info.request.restore
  if (!restore || info.attempted.has(info.episode.sources[restore.selection.source].variants[restore.selection.quality].url)) return false
  info.attempted.add(info.mediaURL)
  return mountVariant(info.title,info.episode,info.profile,restore.selection,
    {...info.request,restore:undefined,auto:restore.auto,adaptiveHeight:restore.adaptiveHeight,manualSource:restore.manualSource,attempted:info.attempted,
      notice:'Die Variante passt nicht oder ist nicht verfügbar. Bisherige Fassung wiederhergestellt.'},info.requestID)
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
  if (!info.localIssue) noteSource(info,'failure')
  if (!info.resumed && restoreVariant(info)) return true
  const {sources}=info.episode
  const attempted=info.attempted
  attempted.add(sources[info.selection.source].variants[info.selection.quality].url)
  const selection=remainingOption(info)
  if (selection) {
    const notice=selection.source===info.selection.source?'Andere Qualität wird geladen':
      'Andere Quelle wird geladen · '+sources[selection.source].name
    return mountVariant(info.title,info.episode,info.profile,selection,
      {...resumeDetails(info),attempted,notice},info.requestID)
  }
  clearInterval(timer)
  info.failed=true
  const primary=!info.title.offline && decodeTitle(info.title.url)
  if (primary && !info.request.manualSource) {
    const excluded=new Set(info.excludedCatalogs)
    excluded.add(info.title.playbackCatalogId || primary.id)
    if (catalog.list().some(source=>!excluded.has(source.id))) return recoverCatalog(info,excluded)
  }
  if (info.request.together) void community.act('missing',{key:info.request.together}).catch(()=>{})
  const error=info.noPicture?'Kein Videobild verfügbar. Wähle eine Quelle mit Bild und passender Fassung.':
    'Dieses Video konnte nicht abgespielt werden. Prüfe die Datei oder den Link und öffne es erneut.'
  fullscreen.update({ready:false,notice:null,error})
  return false
}
async function recoverCatalog(info,excluded) {
  fullscreen.update({ready:false,notice:'Weitere Kataloge werden geprüft …'})
  try {
    const {title,episode}=await catalog.playback(info.title.url,info.episode.season,info.episode.episode,
      info.title,{excludeCatalogIds:excluded})
    if (playback!==info || info.requestID!==playbackRequest) return false
    const provider=title.playbackProvider || catalog.list().find(source=>source.id===decodeTitle(title.url)?.id)?.name
    const old=info.episode.sources[info.selection.source],variant=old.variants[info.selection.quality]
    const selection=episode.sources.flatMap((src,source)=>src.variants.map((v,quality)=>({v,source,quality,src})))
      .find(x=>fitsHeight(x.v,fixedHeight(info)) &&
        compatible({}, {...old,edition:old.edition||info.title.edition,language:old.language||info.title.language},variant,
          {...x.src,edition:x.src.edition||title.edition,language:x.src.language||title.language},x.v) && !info.attempted.has(x.v.url))
    if(!selection) {
      const id=title.playbackCatalogId || decodeTitle(title.url)?.id
      if(id && !excluded.has(id)) {
        excluded.add(id)
        if(catalog.list().some(source=>!excluded.has(source.id))) return recoverCatalog(info,excluded)
      }
      throw Error('Weitere Kataloge bieten keine passende Fassung in der gewählten Qualität.')
    }
    return mountVariant(title,episode,info.profile,{source:selection.source,quality:selection.quality},{
      ...resumeDetails(info),excludedCatalogs:excluded,attempted:info.attempted,
      notice:provider ? 'Wiedergabe über '+provider : 'Andere Quelle wird geladen',
    },info.requestID)
  } catch (error) {
    if (playback===info && info.requestID===playbackRequest) {
      if (info.request.together) void community.act('missing',{key:info.request.together}).catch(()=>{})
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
    if(value?.error || value?.adaptiveError) {
      info.mediaError=value.error
      return recoverVariant(info,true)
    }
    const now=Date.now()
    if (!value || !Number.isFinite(value.duration) || value.duration<=0) {
      if (now-(info.stalledAt ??= now)>mediaTimeout) return recoverVariant(info)
      return
    }
    const picture=roomPicture(info,value,now,mediaTimeout)
    if (picture==='missing') {
      info.noPicture=true
      return recoverVariant(info)
    }
    if (picture==='waiting') {
      info.stalledAt??=now
      if (value.readyState>=2 && !value.seeking) info.picturePendingSince??=now
      return
    }
    if(!info.resumed && !sameLength(info.request.expectedDuration,value.duration)) {
      info.localIssue=true
      return recoverVariant(info)
    }
    const stalled=value.seeking || (!info.resumed && value.readyState<2) ||
      (info.request.together && info.waitingAt!=null && value.readyState<3 && !value.ended) ||
      (!value.ended && !value.paused &&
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
      if (resume>0 && !info.resumeRequested && Math.abs(value.time-resume)>.03) {
        info.resumeRequested=true
        if (!await control(frame,'seek',resume) && token===playToken) recoverVariant(info)
        return
      }
      if (token!==playToken) return
      info.resumed = true
      info.request.restore=undefined
      noteSource(info,'start',now-info.mounted)
      info.lastObserved={...value,paused:info.request.autoplay===false}
      fullscreen.update({ready:true})
      if (info.request.together) void community.ready(info)
      else if (info.request.autoplay!==false) void control(frame,'play')
      return
    }
    measureSource(info,value,stalled,now)
    const adaptive=watchLink(info,value,now)
    if (adaptive>=0 && await switchVariant(info,'adapt',adaptive)) return
    if (info.request.together) {
      await community.tick(info,value,now)
      if (token!==playToken || !community.canRecord(info,value)) return
    }
    features.sample(info,value,now)
    const justUndidSkip = Date.now() < (info.skipPausedUntil ?? 0)
    const skip = !info.request.together && !justUndidSkip && !value.paused && !value.seeking && autoSkip(info.markers,info.skipped,value.time,value.duration)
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
      else if (!info.request.together) countdown(info)
    }
  } finally { info.polling = false }
}
async function playbackDetails(details) {
  return decodeTitle(details.url)?await catalog.playback(details.url,details.season,details.episode,details):
    {title:media.detail(details.url),episode:media.episode(details.url,details.season,details.episode)}
}
async function startPlayer(details) {
  const request=++playbackRequest
  const offline=downloads && downloads.playback(details)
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
  community.check(details,title,episode)
  if (!episode?.sources?.length) throw Error('Für diesen Titel ist keine passende Quelle verfügbar.')
  const language=deviceLibrary.audioLanguage()
  const selection = details.source==null && details.quality==null ? features.selection(title,episode,language) :
    {source:details.source ?? features.ranked(title,episode,language,details.quality),quality:details.quality ?? 0}
  details={...details,auto:details.quality==null}
  if (details.together) details={...details,autoplay:false,position:0}
  return mountVariant(title,episode,library.profile(),selection,details,request)
}
function mountVariant(title,episode,profile,selection,details,requestID) {
  const variant = episode?.sources[selection.source]?.variants[selection.quality]
  if (!variant) throw Error('Diese Quelle oder Qualitätsstufe ist nicht verfügbar.')
  community.check(details,title,episode)
  community.preparingSource(details)
  stop(false)
  player = new WebContentsView({webPreferences:{...webOptions,enableBlinkFeatures:'AudioVideoTracks',
    partition:'kino-public-player',preload:path.join(__dirname,'preload.cjs'),
    backgroundThrottling:false}})
  player.setBackgroundColor('#000000')
  const view = player.webContents
  view.setWindowOpenHandler(()=>({action:'deny'}))
  view.on('will-navigate',event=>event.preventDefault())
  const token = playToken = Symbol()
  const local={...episode.segments,...variant.segments}
  const saved=profile.history[title.url]
  const previous=sharesHistory(saved,title)?saved?.episodes[episode.season+':'+episode.episode]:null
  const resumePosition=community.initialPosition(details) ??
    (Number.isFinite(details.position) && details.position>=0?details.position:
    previous && !previous.finished?previous.time:0)
  const info = playback = {mounted:Date.now(),contents:view,audioReady:false,title,episode,profile,selection,
    excludedCatalogs:details.excludedCatalogs instanceof Set ? details.excludedCatalogs : new Set(),
    skipped:details.skipped instanceof Set ? details.skipped : new Set(),request:details,requestID,resumePosition,
    audioChoice:details.audioChoice,subtitleChoice:details.subtitleChoice,features,
    attempted:details.attempted instanceof Set ? details.attempted : new Set(),resumed:false,lastSaved:0,
    mediaURL:variant.url,startedWithSecureDns:networkSettings.state().secureActive,
    stalledAt:Date.now(),markers:readSegments(null,local)}
  info.networkPolicy=playbackNetwork(info,catalog)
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
    ...selection,automatic:details.auto!==false,next:Boolean(nextEpisode(info)),sleep:sleepAtEnd?'episode':sleepMinutes,segments:[],
    notice:details.notice ?? (title.offline ? 'Offline · Auf diesem Gerät' : title.playbackProvider ? 'Wiedergabe über '+title.playbackProvider : null),
    captions:episode.captions?.map(({label,language})=>({label,language})),audioChoice:info.audioChoice,subtitleChoice:info.subtitleChoice,audioLanguage:deviceLibrary.audioLanguage(),
    macOS:process.platform==='darwin'})
  const hls=isPlaylist(variant)
  const address=hls || resumePosition>0 ? JSON.stringify({url:variant.url,hls,height:fixedHeight(info),resumePosition}):variant.url
  void view.loadFile(path.join(__dirname,'media.html'),{hash:encodeURIComponent(address)})
    .catch(()=>{if (token===playToken) recoverVariant(info)})
  timer=setInterval(()=>void poll(info,view,token).catch(()=>{}),details.together ? 150 : 450)
  return true
}

ipcMain.handle('kino', async (event, action, payload = {}) => {
  if (action === 'player-control' && fullscreen?.contains(event.sender)
      && event.senderFrame?.url === event.sender.getURL()) {
    if (payload.action === 'state') return fullscreen.snapshot()
    if (payload.action==='captions') return playback?.episode.captions || []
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
    if (payload.action==='subtitle-track') {
      const row=payload.value
      if(!playback || !row || !Number.isInteger(row.index) || row.index< -1 || row.index>255 ||
        typeof row.language!=='string' || typeof row.label!=='string') return false
      playback.subtitleChoice={index:row.index,label:row.label.slice(0,100),language:row.language.slice(0,40)}
      fullscreen.update({subtitleChoice:playback.subtitleChoice})
      return true
    }
    if (payload.action==='adaptive-choice') {
      if(!playback || !Number.isInteger(payload.value) || payload.value< -1 || payload.value>8640) return false
      playback.request.adaptiveHeight=payload.value
      playback.request.auto=payload.value===-1
      fullscreen.update({automatic:playback.request.auto})
      return true
    }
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
  if (action==='preview-open') {
    const item=decodeTitle(payload.item?.url)?catalog.listedTitle(payload.item):payload.item
    return playback?null:trailers.open(item,payload.token)
  }
  if (action==='preview-read') return trailers.range(payload)
  if (action==='preview-stop') return trailers.close(payload.token)
  if (action==='experience-colors') return coverColor(event.sender)
  if (typeof action==='string' && action.startsWith('travel-')) return downloads.travel(action,payload,{features,discover})
  if (action==='experience') return features.summary()
  if (action==='experience-save') return features.preferences(payload)
  if (action==='experience-sync') { await features.sync(); return features.summary() }
  if (action==='experience-wrapped') return features.wrapped(payload.year)
  if (action==='experience-suggestions') return discover.related(payload)
  if (action==='experience-taste') {
    const rows=await discover.rows(false)
    return discovery.taste(visibleLibrary().history.filter(r=>!r.identityConflict),rows.filter(r=>!r.identityConflict))
  }
  if (action==='experience-search') return discover.smartSearch(String(payload.query||'').slice(0,240))
  if (action==='experience-titles') {
    const rows=await discover.rows()
    const q=core.norm(String(payload.query||'').slice(0,120))
    return rows.filter(r=>!r.identityConflict && (!q || core.norm(r.title).includes(q))).slice(0,80).map(compact)
  }
  if (action==='community-open') return community.open(payload)
  if (action==='community-action') {
    const activeRoom=community,session=activeRoom.session()
    if (payload.op==='leave') await checkpoint()
    if(community!==activeRoom || session!==activeRoom.session()) return false
    return activeRoom.act(payload.op,payload)
  }
  if (action==='community-suspend') {
    const activeRoom=community,session=activeRoom.session()
    if(playback?.request.together) await checkpoint()
    if(community===activeRoom && session===activeRoom.session()) activeRoom.suspend()
    return
  }
  if (action==='community-code') {const code=pendingInvite;pendingInvite='';return code}
  if (action==='community-copy') {
    const link=inviteText(community.state()?.code)
    if (link) require('electron').clipboard.writeText(link)
    return !!link
  }
  if (downloads && typeof action==='string' && action.startsWith('download-')) return downloads.handle(action,payload)
  if (action === 'tv-devices') return tv.list()
  if (action === 'tv-play') {
    const profile=library.profile()
    const {title,episode}=await playbackDetails(payload)
    if (profile!==library.profile()) throw Error('Das Profil hat sich geändert.')
    const variant=episode?.sources.find(source=>source.variants.length)?.variants[0]
    if (!variant) throw Error('Für diese Folge ist keine Videoquelle verfügbar.')
    const history=profile.history[title.url]
    const saved=sharesHistory(history,title)?history?.episodes[episode.season+':'+episode.episode]:null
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
  if (action === 'sync-refresh') { await sync.exchange(); await features.sync().catch(()=>{});return sync.status() }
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
    if (result.kind==='video') return rememberMedia(addDirectMedia(payload,result.url,result.hls))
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
  if (action === 'catalog-open-browser') {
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
      item=addDirectMedia(payload,result.url,result.hls)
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
    try {
      const recheck=payload.recheck===true && decodeTitle(payload.url)
      if (recheck) catalog.refreshDetail(payload.url)
      title=await getTitle(payload.url,recheck?{url:payload.url}:payload)
    }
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
    library.newEpisodes(owner,title)
    const movie=discovery.enrich(title)
    const old=owner.history[movie.url]
    if(old && !sharesHistory(old,movie)) movie.separateHistory=true
    return movie
  }
  if (action === 'history') return visibleLibrary().history
  if (action === 'library') return visibleLibrary()
  if (action === 'profile-new' || action === 'profile-select') {
    sourceWindow?.view.destroy()
    await closePlayback()
    setSleep(null)
    const previous=library.profile()
    const snapshot=action==='profile-new'?library.addProfile(String(payload.name).trim()):library.select(payload.id)
    if (previous!==library.profile()) {forgetInvitation();bindDownloads()}
    return snapshot
  }
  if (action === 'list-add') return library.addList(String(payload.name).trim())
  if (action === 'list-toggle') {
    const profile=library.profile()
    const list = profile.lists.find(entry => entry.id === payload.list)
    const saved=list?.items[payload.url]
    if(payload.expected!==undefined && payload.expected!==(saved?.title??null)) throw Error('Die Liste wurde inzwischen geändert. Öffne sie erneut.')
    const title = saved || await getTitle(payload.url,payload)
    if (profile!==library.profile()) throw Error('Das Profil hat sich geändert.')
    if (!list || !title) throw Error('Die Liste oder der Titel fehlt.')
    if(list.items[payload.url]!==saved) throw Error('Die Liste wurde inzwischen geändert. Öffne sie erneut.')
    if(!saved && !sharesHistory(null,title)) throw Error('Prüfe zuerst die widersprüchlichen Filmangaben.')
    return library.toggle(list,title)
  }
  if (action === 'list-check') {
    const owner=library.profile()
    const limit=Date.now()-(payload.auto?6*3600000:0)
    const pending=[...new Map(owner.lists.flatMap(list=>Object.values(list.items))
      .filter(item=>item.isSeries && (item.lastChecked || 0)<limit).map(item=>[item.url,item])).values()]
      .sort((a,b)=>(a.lastChecked||0)-(b.lastChecked||0)).slice(0,payload.auto?8:100)
    await Promise.all([1,2].map(async()=>{
      while(pending.length && library.profile()===owner) {
        const item=pending.shift()
        try {
          const title=await getTitle(item.url,item)
          if (library.profile()===owner) library.newEpisodes(owner,title)
        } catch { /* Keep offline list entries and their known last episode. */ }
      }
    }))
    return library.snapshot()
  }
  if (action === 'news-seen') return library.viewed(payload.url,payload)
  if (action === 'hide') {
    const item = library.profile().history[payload.url]
    if (item) { item.hidden = true; library.save() }
    return library.snapshot()
  }
  if (action === 'play') {
    trailers.close()
    await checkpoint()
    if (!payload.together && community.state()) community.suspend()
    return startPlayer(payload)
  }
  if (action === 'mark') {
    const owner=library.profile()
    const title = await getTitle(payload.url)
    if(owner!==library.profile()) throw Error('Das Profil hat sich geändert.')
    if(!sharesHistory(owner.history[title.url],title)) throw Error('Der Titel passt nicht zum bisherigen Verlauf. Der gespeicherte Stand bleibt erhalten.')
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
  const options = firstWindow ? {query:{intro:'1'}} : {}
  firstWindow = false
  win.loadFile(path.join(__dirname,'index.html'), options).catch(console.error)
}
function forgetInvitation() {
  pendingInvite=''
  notify({type:'clear-invitation'})
}
function handleInvite(arg) {
  if (!/^kinotix:\/\/join\//i.test(arg || '')) return
  const value=invitationCode(arg)
  if (!value) return
  pendingInvite=value
  notify({type:'invitation'})
}
app.on('open-url',(event,value)=>{event.preventDefault();handleInvite(value)})
process.argv.forEach(handleInvite)
app.on('second-instance', (_event,argv) => { argv.forEach(handleInvite); if (win && !win.isDestroyed()) { if (win.isMinimized()) win.restore(); win.focus() } })
app.whenReady().then(() => {
  if (process.platform==='win32' && app.isPackaged && !app.isDefaultProtocolClient('kinotix')) app.setAsDefaultProtocolClient('kinotix')
  folder = app.getPath('userData')
  fs.mkdirSync(folder,{recursive:true})
  networkSettings = openNetworkSettings(folder, app)
  const playerSession = session.fromPartition('kino-public-player')
  playerSession.setPermissionRequestHandler((_contents,_permission,finish)=>finish(false))
  // Enforce catalog host rules on both native byte requests and HLS XHR,
  // including redirects and timeline previews. Never weaken browser CORS.
  playerSession.webRequest.onBeforeRequest({urls:['https://*/*','http://*/*']},(details,done)=>{
    done({cancel:!playback?.networkPolicy?.allowed(details)})
  })
  playerSession.webRequest.onBeforeRedirect({urls:['https://*/*']},details=>{
    playback?.networkPolicy?.redirect(details)
  })
  playerSession.webRequest.onCompleted({urls:['https://*/*']},details=>{
    if(playback && details.statusCode>=400 && details.url===playback.mediaURL &&
        (details.webContentsId ?? details.webContents?.id)===playback.contents.id) playback.httpError=details.statusCode
  })
  playerSession.webRequest.onErrorOccurred({urls:['https://*/*']},details=>{
    const info=playback
    // Preview and buffering failures cannot restart an already loaded stream.
    if (info && details.url===info.mediaURL && (isDnsError(details.error) || /INTERNET_DISCONNECTED|NETWORK_CHANGED/.test(details.error))) info.localIssue=true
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
  profileInterval=setInterval(()=>features.schedule(0),60000)
  profileInterval.unref?.()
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
  clearInterval(profileInterval)
  features?.finish()
  void Promise.all([closePlayback(),Promise.race([downloads?.close(),delay(1500)])])
    .then(()=>{community?.stop();features?.stop();return Promise.race([sync.stop(),delay(1250)])}).finally(()=>app.quit())
})
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit() })
