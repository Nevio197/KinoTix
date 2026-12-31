const fs = require('node:fs')
const path = require('node:path')
const {pathToFileURL} = require('node:url')
const {createHash,randomUUID} = require('node:crypto')
const {reference,episodeID} = require('./catalog-format.cjs')
const {mediaID}=require('./media.cjs')
const {trackData}=require('./film-fields.cjs')
const {downloadNetwork,DownloadError,safeMessage,available,reserve} = require('./download-network.cjs')

const extensions=new Set(['mp4','m4v','mov','webm','ogv'])
const size=file=>{
  const stat=fs.lstatSync(file,{throwIfNoEntry:false})
  return stat?.isFile() ? stat.size : 0
}
const idFor=item=>episodeID(item.url,item.season,item.episode)
function localReference(value) {
  const valid=reference(value)
  if (valid) return valid
  if(!mediaID(value?.url) || typeof value.title!=='string' || !value.title.trim() || value.title.length>180 ||
    !Number.isInteger(value.season) || value.season<1 || value.season>999 ||
    !Number.isInteger(value.episode) || value.episode<1 || value.episode>9999) return null
  return {url:value.url,title:value.title,isSeries:Boolean(value.isSeries),season:value.season,episode:value.episode}
}
const itemFor=(title,episode)=>{
  const item=localReference({...title,season:episode.season,episode:episode.episode})
  if (!item) return null
  if (title.identityConflict) item.identityConflict=true
  else if (/^tt\d{7,12}$/.test(title.imdb)) item.imdb=title.imdb
  if (Number.isInteger(title.year)) item.year=title.year
  if (mediaID(title.url) && mediaID(episode.id)) item.progressID=episode.id
  if (Array.isArray(title.genres)) item.genres=title.genres.filter(g=>typeof g==='string' && /^[\p{L}0-9 &+–-]{1,40}$/u.test(g)).slice(0,6)
  return item
}
const pending=new Set(['queued','resolving','loading','checking'])

// The account folder and the local profile both form part of the namespace.
// Only the canonical catalog identity and playback metadata survive a restart.
function openDownloads({location,library,catalog,media,network,inspect,notify,playing=()=>false,
    audioLanguage=()=>library.audioLanguage?.() || ''}) {
  const profile=library.profile()
  const key=createHash('sha256').update(profile.id).digest('hex')
  const folder=path.join(location,'Downloads',key)
  const {options,transfer,seasonPreference}=downloadNetwork({catalog,network,folder,media,audioLanguage})
  const jobs=new Map(), queue=[]
  let active, plan, preparing, closed=false
  const file=(job,suffix)=>path.join(folder,job.id.slice(6)+'.'+suffix)
  const part=job=>file(job,'part')
  const final=job=>file(job,job.ext)
  function save(job) {
    fs.writeFileSync(file(job,'tmp'),JSON.stringify(job),{mode:0o600})
    fs.renameSync(file(job,'tmp'),file(job,'json'))
  }
  function restore() {
    let names
    try { names=fs.readdirSync(folder) } catch { return }
    for (const name of names) {
      if (!/^[\da-f]{64}\.json$/.test(name)) continue
      try {
        const job=JSON.parse(fs.readFileSync(path.join(folder,name),'utf8'))
        const item=localReference(job)
        if (!item || job.id!==idFor(item) || name!==job.id.slice(6)+'.json' ||
            (job.ext && !extensions.has(job.ext))) continue
        if (job.state==='ready' && job.ext && job.total>0 && size(final(job))===job.total) {
          job.bytes=job.total
        } else {
          if (job.ext && size(final(job))) fs.renameSync(final(job),part(job))
          job.bytes=size(part(job))
          if (job.state==='ready') job.error='Die Datei fehlt oder wurde verändert.'
          job.state=job.error ? 'failed' : 'paused'
        }
        jobs.set(job.id,job)
      } catch { /* An unreadable record must not hide the rest of the library. */ }
    }
  }
  restore()
  function publicJob(job) {
    const {validator,resource,track,preference,...row}=job
    const ready=job.state==='ready'
    const watched=profile.history[job.url]?.episodes?.[job.season+':'+job.episode]
    return {...row,...trackData(track),resumable:Boolean(validator && resource && job.bytes && job.bytes<job.total),
      watched:watched && {time:watched.time,finished:watched.finished},
      preview:ready && size(file(job,'jpg')) ? pathToFileURL(file(job,'jpg')).href : undefined}
  }
  function snapshot() {
    return {jobs:[...jobs.values()].map(publicJob),free:available(location),reserve}
  }
  function emit(job,speed=0) {
    if (!closed) notify({type:'download',job:publicJob(job),speed})
  }
  function changed(job,state) {
    job.state=state
    save(job)
    emit(job)
  }
  function assertCurrent() {
    if (closed || library.profile()!==profile) throw new DownloadError('Das Profil hat sich geändert. Öffne den Titel erneut.')
  }

  async function prepare(payload) {
    assertCurrent()
    const {url,season,episode}=payload
    if (!reference({url,title:'Titel',season,episode})) throw new DownloadError('Wähle einen Film oder eine Folge im Katalog.')
    preparing?.abort()
    const controller=preparing=new AbortController()
    plan=undefined
    const batch=payload.seasonOnly===true
    const result=batch ? {title:await catalog.detail(url,payload)} : await options(payload,controller.signal)
    controller.signal.throwIfAborted()
    assertCurrent()
    const {title,files}=result
    const episodes=title.episodes.filter(ep=>ep.season===season && (batch || ep.episode===episode))
      .map(ep=>itemFor(title,ep)).filter(item=>item && !jobs.has(idFor(item)))
    if (!episodes.length) throw new DownloadError('Bereits unter Downloads vorhanden.')
    if (batch) {
      const preference=seasonPreference(title)
      for (const ep of episodes) ep.preference=preference
    }
    const variants=files?.filter((file,index)=>files.findIndex(v=>v.height===file.height)===index)
    const token=randomUUID()
    plan={token,episodes,variants,until:Date.now()+120000}
    return {token,free:available(location),reserve,
      episodes:episodes.map(ep=>({number:ep.episode,watched:Boolean(profile.history[url]?.episodes?.[season+':'+ep.episode]?.finished)})),
      variants:variants?.map(({height,bytes})=>({height,bytes}))}
  }

  function start({token,quality,episodes,ceiling}) {
    assertCurrent()
    if (!plan || plan.token!==token || plan.until<Date.now()) throw new DownloadError('Die Auswahl ist abgelaufen. Öffne den Download erneut.')
    const selected=plan.variants?.[quality]
    if (plan.variants && (!Number.isInteger(quality) || !selected)) throw new DownloadError('Wähle eine verfügbare Qualität.')
    const items=plan.episodes.filter(ep=>!jobs.has(idFor(ep)) && (selected || (Array.isArray(episodes) && episodes.includes(ep.episode))))
    if (!items.length) throw new DownloadError('Wähle mindestens eine neue Folge.')
    if (available(location)<reserve+(selected?.bytes || 0)) throw new DownloadError('Auf diesem Gerät ist zu wenig Speicher frei.')
    const largest=Math.max(0,...(plan.variants || []).map(v=>v.bytes))
    plan=undefined
    return enqueue(items.map(item=>({item,selected,ceiling,largest,time:Date.now()})))
  }

  function enqueue(tasks) {
    assertCurrent()
    if(!tasks.length) return 0
    // A brand new guest profile may not have a persisted ID yet.
    library.save()
    fs.mkdirSync(folder,{recursive:true,mode:0o700})
    let added=0
    try {
      for (const task of tasks) {
        const {selected,ceiling,largest,limit}=task
        const item=task.item || itemFor(task.title,task.episode)
        if (!item) throw new DownloadError('Der Titel ist nicht mehr verfügbar.')
        if (jobs.has(idFor(item))) continue
        const job={...item,id:idFor(item),state:'queued',created:Date.now(),height:selected?.height ?? null,
          track:selected?.track,resource:selected?.resource,
          ceiling:!selected && [720,1080].includes(ceiling) ? ceiling : undefined,tripLimit:limit,
          bytes:0,total:selected?.bytes || 0,largest}
        save(job)
        jobs.set(job.id,job)
        queue.push({job,selected:Date.now()-task.time<120000?selected:undefined})
        added++
        emit(job)
      }
    } finally { pump() }
    return added
  }

  // Only called when the user confirms a travel plan. A preview must not
  // change any existing jobs. Active streams read this limit before each write.
  function limitExisting(entries) {
    assertCurrent()
    const before=new Map()
    for (const {job,limit} of entries) {
      if (!job || jobs.get(job.id)!==job || !Number.isSafeInteger(limit) || limit<=0 ||
          job.bytes>limit || job.total>limit || before.has(job)) {
        throw new DownloadError('Der Download hat sich geändert. Bitte prüfe das Reisepaket erneut.')
      }
      before.set(job,job.tripLimit)
    }
    try {
      for (const {job,limit} of entries) {
        if (job.state==='ready') continue
        job.tripLimit=limit
        save(job)
      }
    } catch (error) {
      for (const [job,limit] of before) {
        if (job.tripLimit===limit) continue
        job.tripLimit=limit
        try { save(job) } catch { /* Keep the previous in-memory limits even if the disk is full. */ }
      }
      throw error
    }
    for (const [job,limit] of before) if (job.tripLimit!==limit) emit(job)
  }

  async function run({job,selected,controller}) {
    const {signal}=controller
    const complete=job.ext && job.total>0 && job.bytes===job.total && size(part(job))===job.total
    if (!complete) {
      if (!selected || Date.now()-job.created>120000) {
        changed(job,'resolving')
        const {files}=await options(job,signal,job)
        const best=job.ceiling && Math.max(0,...files.filter(f=>f.height<=job.ceiling).map(f=>f.height))
        const requested=job.sourceHeight ?? job.height ?? null
        if (requested!==null) selected=files.find(f=>f.height===requested && f.resource===job.resource) ||
          files.find(f=>f.height===requested)
        else if (job.ceiling) selected=best && files.find(f=>f.height===best)
        else selected=files[0]
        if (!selected) throw new DownloadError('Die gewählte Auflösung ist nicht mehr verfügbar.')
        job.largest=Math.max(...files.map(f=>f.bytes))
        // A season is resolved one episode at a time. Pin its first chosen
        // variant before the GET, even if the request itself gets interrupted.
        if (!job.track) {
          job.track=selected.track
          delete job.preference
          job.height=selected.height
          if (!job.bytes) job.resource=selected.resource
          save(job)
        }
      }
      signal.throwIfAborted()
      if (job.tripLimit && selected.bytes>job.tripLimit) throw new DownloadError('Die Datei überschreitet das Reisebudget. Stelle das Paket erneut zusammen.')
      let lastTime=Date.now(), lastBytes=0, speed=0
      await transfer(selected,job,part(job),signal,initial=>{
        const now=Date.now()
        if (initial) {
          lastTime=now
          lastBytes=job.bytes
          changed(job,'loading')
        } else if (now-lastTime>=500) {
          const rate=(job.bytes-lastBytes)*1000/(now-lastTime)
          speed=speed ? .7*speed+.3*rate : rate
          lastTime=now
          lastBytes=job.bytes
          emit(job,speed)
        }
      })
    }
    signal.throwIfAborted()
    changed(job,'checking')
    let info
    try { info=await inspect(pathToFileURL(part(job)).href,signal) }
    catch {
      signal.throwIfAborted()
      fs.rmSync(part(job),{force:true})
      throw new DownloadError('Der Player kann diese Datei nicht lesen. Versuche eine andere Qualität.')
    }
    signal.throwIfAborted()
    job.duration=info.duration
    // Keep the advertised height only for locating the same URL on retry.
    // A verified local file can differ from a provider's quality label.
    if (Number.isInteger(info.height) && info.height>0 && job.height!==info.height) {
      job.sourceHeight ??= job.height
      job.height=info.height
    }
    if (info.still?.startsWith('data:image/jpeg;base64,') && info.still.length<100000) {
      fs.writeFileSync(file(job,'jpg'),Buffer.from(info.still.split(',')[1],'base64'),{mode:0o600})
    }
    fs.renameSync(part(job),final(job))
    delete job.validator
    delete job.resource
    job.completed=Date.now()
    changed(job,'ready')
  }

  function pump() {
    if (closed || active || !queue.length) return
    const entry=active=queue.shift()
    const {job}=entry
    entry.controller=new AbortController()
    entry.done=run(entry).catch(error=>{
      if (entry.remove || closed) return
      job.bytes=size(part(job))
      const paused=entry.controller.signal.aborted
      job.error=paused ? undefined : safeMessage(error)
      job.state=paused?'paused':'failed'
      try { save(job) } catch { /* The previous checkpoint is recoverable on restart. */ }
      emit(job)
    }).finally(()=>{active=undefined; pump()})
  }

  async function control({id,command}) {
    assertCurrent()
    const job=jobs.get(id)
    if (!job) throw new DownloadError('Dieser Download ist nicht mehr vorhanden.')
    if (command==='resume' && ['failed','paused'].includes(job.state)) {
      job.error=undefined
      changed(job,'queued')
      queue.push({job})
      pump()
      return
    }
    if (command!=='remove' && command!=='pause') throw new DownloadError('Diese Aktion ist gerade nicht möglich.')
    if (command==='remove' && playing(id)) throw new DownloadError('Beende zuerst die Wiedergabe.')
    if (command==='pause' && !pending.has(job.state)) return
    const index=queue.findIndex(entry=>entry.job===job)
    if (index!==-1) queue.splice(index,1)
    if (active?.job===job) {
      active.remove=command==='remove'
      active.controller.abort()
      await active.done
    } else if (command==='pause') changed(job,'paused')
    if (command==='remove') {
      for (const ext of ['part','jpg',job.ext,'tmp','json'].filter(Boolean)) fs.rmSync(file(job,ext),{force:true})
      jobs.delete(id)
      if (!closed) notify({type:'download',removed:id})
    }
  }

  function playback({url,season,episode}) {
    const job=jobs.get(episodeID(url,season,episode))
    if (job?.state!=='ready') return null
    if (size(final(job))!==job.total) {
      job.error='Die Datei fehlt oder wurde verändert.'
      job.bytes=size(final(job))
      changed(job,'failed')
      return null
    }
    const current={id:job.progressID || job.id,season,episode}
    // Never auto-skip a missing episode, or silently start streaming when offline.
    const next=jobs.get(episodeID(url,season,episode+1))
    const episodes=[current]
    if (job.isSeries && next?.state==='ready') episodes.push({id:next.progressID || next.id,season,episode:episode+1})
    // Unknown labels on older files must stay unknown even when a caller
    // merges this result over today's, possibly different, catalog entry.
    const {language,edition}=trackData(job.track)
    return {title:{url,title:job.title,isSeries:job.isSeries,episodes,offline:true,downloadID:job.id,
        imdb:job.imdb,year:job.year,genres:job.genres,language,edition,...(job.identityConflict && {identityConflict:true})},
      episode:{...current,sources:[{name:'Auf diesem Gerät',language,edition,
        variants:[{height:job.height,url:pathToFileURL(final(job)).href,language,edition}]}]}}
  }
  const travel=require('./travel.cjs').openTravel({location,profile,media,jobs,options,inspect,playback,
    assertCurrent,enqueue,audioLanguage,limitExisting})
  async function close() {
    travel.stop()
    closed=true
    preparing?.abort()
    queue.length=0
    active?.controller.abort()
    await active?.done
  }
  async function handle(action,payload) {
    try {
      if (action==='download-list') return snapshot()
      if (action==='download-prepare') return await prepare(payload)
      if (action==='download-start') return start(payload)
      if (action==='download-control') return await control(payload)
      if (action==='download-queue') {
        const {command}=payload
        if (!['pause','resume'].includes(command)) throw new DownloadError('Ungültige Aktion.')
        const targets=[...jobs.values()].filter(job=>command==='pause' ? pending.has(job.state) : job.state==='paused')
        // Remove queued entries before aborting the current transfer.
        if (command==='pause') targets.sort((a,b)=>Number(a===active?.job)-Number(b===active?.job))
        else targets.sort((a,b)=>a.created-b.created || a.episode-b.episode)
        for (const job of targets) await control({id:job.id,command})
        return
      }
      if (action==='download-dismiss') { preparing?.abort(); plan=undefined; return }
      throw new DownloadError('Unbekannte Aktion.')
    } catch (error) {
      if (action==='download-prepare' && !(error instanceof DownloadError)) throw Error('Die Quelle ist gerade nicht verfügbar. Versuche es erneut.')
      throw Error(safeMessage(error))
    }
  }
  return {handle,playback,close,async travel(action,payload,env) {
    try {return await travel.handle(action,payload,env)}
    catch(e) {throw Error(e instanceof DownloadError?e.message:e.name==='AbortError'?'Planung beendet.':'Der Reiseplan konnte nicht geprüft werden. Versuche es erneut.')}
  }}
}
module.exports={openDownloads}
