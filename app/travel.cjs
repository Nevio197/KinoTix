const fs=require('node:fs')
const {fileURLToPath}=require('node:url')
const {randomUUID}=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const {trip}=require('./kino-core.js')
const {ids,matchesMedia}=require('./discovery.cjs')
const {mediaID}=require('./media.cjs')
const {eligibleTracks}=require('./playback-plan.cjs')
const {episodeID}=require('./catalog-format.cjs')
const {reserve,available,DownloadError}=require('./download-network.cjs')
const keyOf=row=>episodeID(row.url,row.season,row.episode)
const label=row=>row.title+(row.isSeries?' · S'+row.season+' F'+row.episode:'')
const sum=(rows,fn)=>rows.reduce((s,r)=>s+fn(r),0)
const fail=text=>{throw new DownloadError(text)}
function validBudget({minutes,bytes}) {
  if(!(Number.isSafeInteger(minutes)&&minutes>=1&&minutes<=14400&&
      Number.isSafeInteger(bytes)&&bytes>=1&&bytes<=10000000000000))
    fail('Bitte prüfe Reisedauer und Speicherrahmen.')
}
function choose(files,height) {
  if(!height) return files[0]
  return files.find(v=>v.height===height) ||
    files.filter(v=>v.height && v.height<height).sort((a,b)=>b.height-a.height)[0]
}
function transfer(plan) {
  if(plan.items.some(row=>!row.ref?.id || !row.ref.alias)) {
    fail('Ein Titel hat keine eindeutige Kennung. Ergänze die IMDb-ID, bevor du den Plan übergibst.')
  }
  return {minutes:plan.minutes,bytes:plan.budget,items:plan.items.map(row=>{
    const {id,alias,season,episode}=row.ref
    const quality=Number.isInteger(row.quality) && row.quality>=144 && row.quality<=4320 ? row.quality : 0
    return {id,alias,season,episode,quality}
  })}
}
function openTravel({location,profile,media,jobs,options,inspect,playback,assertCurrent,enqueue,
    audioLanguage=()=>'',limitExisting}) {
  let draft,checking
  function stop() {
    checking?.abort()
    checking=null
    draft=undefined
  }
  function localSource(row,height=row.quality,title=row) {
    if(!mediaID(row.url)) return
    const ep=media.episode(row.url,row.season,row.episode)
    // Keep indices relative to the original flattened list. A changed
    // playlist or preferred language cannot silently replace a planned cut.
    const tracks=eligibleTracks(media.detail?.(row.url) || title,ep,audioLanguage())
    const byVariant=new Map(tracks.map(v=>[ep.sources[v.source].variants[v.quality],v]))
    const files=[]
    for(const [index,file] of (ep?.sources.flatMap(s=>s.variants) || []).entries()) {
      if(row.localIndex!=null && row.localIndex!==index) continue
      if(!file.url.startsWith('file:')) continue
      const verified=byVariant.get(file)
      if(!verified) continue
      const {language,edition}=verified
      if(row.localTrack && (row.localTrack.language!==language || row.localTrack.edition!==edition)) continue
      const stat=fs.lstatSync(fileURLToPath(file.url),{throwIfNoEntry:false})
      if(stat?.isFile() && stat.size>0) files.push({url:file.url,height:file.height,bytes:stat.size,index,
        track:{language,edition}})
    }
    files.sort((a,b)=>a.bytes-b.bytes)
    return choose(files,height) || files[0]
  }
  async function candidates(payload,discover,signal,notes) {
    const found=[]
    if(payload.remote) {
      const blocked=new Set()
      const refs=payload.remote.items.slice(0,100)
      const select=discover.tripSelector?.(refs) || (ref=>discover.select(ref))
      for(const ref of refs) {
        signal.throwIfAborted()
        assertCurrent()
        if(blocked.has(ref.id)) continue
        const match=await select(ref).catch(()=>null)
        signal.throwIfAborted()
        assertCurrent()
        if(match && matchesMedia(match.title,ref,match.episode)) found.push({...match,quality:ref.quality})
        else if(ref.season) {
          blocked.add(ref.id)
          notes.push('Folgenlücke im Kontoplan vor S'+ref.season+' F'+ref.episode+'. Diese und spätere Folgen fehlen im Paket.')
        } else notes.push('Ein Film aus dem Konto ist auf diesem Gerät nicht verfügbar.')
      }
      return found
    }
    const explicit=new Set(Array.isArray(payload.chosen)?payload.chosen.slice(0,24):[])
    const wanted=new Set(profile.lists.flatMap(list=>Object.keys(list.items)))
    const all=await discover.rows(!explicit.size || [...explicit].some(k=>!mediaID(k)))
    const byId=new Map(all.map(r=>[r.url,r]))
    const score=r=>wanted.has(r.url)?0:profile.history[r.url]?1:r.imdb?2:r.poster?3:4
    const first=[...explicit].map(url=>byId.get(url)).filter(Boolean)
    const pool=explicit.size?first:all.sort((a,b)=>score(a)-score(b)).slice(0,10)
    if(explicit.size>first.length) notes.push('Mindestens ein gewählter Titel ist nicht mehr verfügbar.')
    const queue=[...pool],blocks=new Map()
    async function read() {
      while(queue.length) {
        signal.throwIfAborted()
        const row=queue.shift()
        try {
          const title=await discover.hints(row)
          if(title.identityConflict) {
            notes.push(row.title+' · Widersprüchliche Filmangaben. Bitte im Katalog prüfen.')
            continue
          }
          if(!title.episodes?.length) throw Error()
          const selected=[]
          let last
          const history=profile.history[row.url]?.episodes
          const episodes=[...title.episodes].sort((a,b)=>a.season-b.season || a.episode-b.episode)
          for (const ep of episodes) {
            if(title.isSeries && ((!last && ep.episode>1) ||
              (last && last.season===ep.season && ep.episode>last.episode+1) ||
              (last && last.season!==ep.season && (ep.episode!==1 || ep.season!==last.season+1)))) {
              notes.push(title.title+' · Folgenlücke vor S'+ep.season+' F'+ep.episode+'.')
              break
            }
            last=ep
            const watched=history?.[ep.season+':'+ep.episode]?.finished
            if (watched && !payload.includeWatched) continue
            selected.push({title,episode:ep,preferred:explicit.has(row.url)})
            if(selected.length>=100) break
          }
          if(!selected.length && explicit.size) notes.push(title.title+' · Keine ungesehene Auswahl verfügbar.')
          blocks.set(row.url,selected)
        } catch { if(explicit.size) notes.push(row.title+' · Keine Quelle verfügbar.') }
      }
    }
    await Promise.all([read(),read()])
    // Preserve the user's selection order even if one catalog replies faster.
    for(const entry of pool) found.push(...(blocks.get(entry.url)||[]))
    return found
  }
  async function prepare(payload,{features,discover}) {
    stop()
    assertCurrent()
    const signal=(checking=new AbortController()).signal
    const remote=payload.fromAccount && features.summary().trip
    const {minutes,bytes}=remote || payload
    validBudget({minutes,bytes})
    const notes=[],pool=[],choices=new Map(),priorJobs=new Map(),skip=new Set(payload.exclude||[])
    const candidatesList=await candidates({...payload,remote},discover,signal,notes)
    const seen=new Set(),blocked=new Set()
    let seconds=0,count=0
    for(const {title,episode,quality,preferred} of candidatesList) {
      signal.throwIfAborted()
      assertCurrent()
      if (count>=100) break
      const ref=ids(title,episode)
      const identity=ref.id || title.url
      const unique=[identity,ref.season,ref.episode].join(':')
      if (seen.has(unique) || blocked.has(identity)) continue
      const row={url:title.url,title:title.title,isSeries:!!title.isSeries,season:episode.season,episode:episode.episode,
        ref,seriesId:title.isSeries?identity:null,preferred:!!preferred}
      row.key=keyOf(row)
      if(skip.has(row.key)) {if(row.isSeries) blocked.add(identity);continue}
      const existing=jobs.get(row.key)
      const watched=profile.history[row.url]?.episodes?.[row.season+':'+row.episode]
      const minutesKnown=episode.runtime || title.runtime
      row.seconds=watched?.duration || (minutesKnown?minutesKnown*60:0)
      if(!remote && !mediaID(row.url) && !existing && row.seconds>minutes*60) {
        if(row.isSeries) blocked.add(identity)
        continue
      }
      if(!remote && seconds>=minutes*60*1.65 && pool.length>=3 && !preferred) break
      count++
      try {
        const requested=quality ?? payload.height
        const local=localSource(row,requested,title)
        if(existing || local) {
          row.local=!!local
          if(local) {
            row.localIndex=local.index
            row.localTrack=local.track
          } else priorJobs.set(row.key,existing)
          row.state=local?'local':existing.state
          row.bytes=local?.bytes || existing.total || 0
          row.quality=local?.height ?? existing?.height ?? 0
          if(!local) row.seconds=existing.duration || row.seconds
          if(!local && ['paused','failed'].includes(existing.state))
            notes.push(label(row)+' · Bitte in den Downloads fortsetzen oder erneut starten.')
          if(local || existing.state==='ready') {
            const url=local?.url || playback(row)?.episode.sources[0].variants[0].url
            if(!url?.startsWith('file:')) throw Error()
            const info=await inspect(url,signal)
            if(!Number.isFinite(info.duration) || info.duration<=0 || !info.height) throw Error()
            row.seconds=info.duration
            row.quality=info.height
            if (row.seconds>minutes*60 || row.bytes>bytes) {
              notes.push(label(row)+' · Die geprüfte Datei überschreitet die Reisedauer oder das Speicherbudget.')
              if(row.isSeries) blocked.add(identity)
              continue
            }
          }
        } else {
          const {files,title:resolved}=await options(row,signal)
          const selected=choose(files,requested)
          if(!selected) {
            if(row.isSeries) blocked.add(identity)
            notes.push(label(row)+(requested?' · Keine geprüfte Qualität bis '+requested+'p verfügbar.':' · Keine Datei verfügbar.'))
            continue
          }
          row.state='new'
          row.bytes=selected.bytes
          row.quality=selected.height
          choices.set(row.key,{selected,title:resolved,episode,largest:Math.max(...files.map(x=>x.bytes)),time:Date.now()})
        }
        if(requested && requested!==row.quality) notes.push(label(row)+' · Die gewünschte Auflösung ist nicht verfügbar. Prüfe die alternative Qualität.')
        seen.add(unique)
        pool.push(row)
        seconds+=row.seconds || (row.isSeries?2700:6600)
        if (!remote && row.isSeries && seconds>=minutes*60*1.25) blocked.add(identity)
      } catch {
        if(row.isSeries) blocked.add(identity)
        notes.push(label(row)+' · Keine prüfbare Datei verfügbar.')
      }
    }
    signal.throwIfAborted()
    assertCurrent()
    const result=trip(pool,{minutes,bytes})
    if(result.gaps.length) notes.push('Eine Serie wurde vor einer Folgenlücke gekürzt.')
    if(remote && result.items.length<remote.items.length) notes.push('Der übergebene Plan ist auf diesem Gerät nicht vollständig verfügbar oder passt nicht ins Budget.')
    const pending=result.items.filter(r=>r.state==='new')
    const needed=sum(pending,r=>r.bytes)
    const reserved=sum([...jobs.values()].filter(j=>j.state!=='ready'),j=>Math.max(0,j.total-j.bytes))
    const free=Math.max(0,available(location)-reserve-reserved)
    const plan={items:result.items,seconds:result.seconds,bytes:result.bytes,remaining:result.remaining,
      budget:bytes,minutes,notes:[...new Set(notes)].slice(0,18),needed,free,reserve}
    draft={token:randomUUID(),until:Date.now()+10*60000,plan,choices,priorJobs}
    return {...plan,token:draft.token,linked:features.summary().linked}
  }
  async function check(plan,signal) {
    if(!plan?.items?.length) fail('Stelle zuerst ein Paket zusammen.')
    const list=[],warnings=[]
    const previous=new Map(),missing=new Set()
    for(const row of plan.items) {
      signal.throwIfAborted()
      assertCurrent()
      const current={key:row.key,label:label(row),ready:false,issue:'Datei fehlt'}
      list.push(current)
      try {
        const job=jobs.get(row.key)
        const local=row.local && localSource(row)
        const url=local?.url || (!row.local && playback(row)?.episode.sources[0].variants[0].url)
        if(!url) {
          current.issue=job?.state==='failed'?'Download fehlgeschlagen':job?'Download nicht abgeschlossen':'Datei fehlt'
        } else {
          const data=await inspect(url,signal)
          if (!Number.isFinite(data.duration) || data.duration<=0 || !data.height) throw Error()
          current.ready=true
          current.duration=data.duration
          current.bytes=local?.bytes || job?.total || row.bytes
          current.quality=data.height
          if(row.quality && data.height!==row.quality) warnings.push(current.label+' · Geprüfte Auflösung '+data.height+'p statt '+row.quality+'p.')
          current.issue=''
        }
      } catch { current.issue='Datei nicht abspielbar' }
      if(row.seriesId) {
        const last=previous.get(row.seriesId)
        const gap=last && (last.season===row.season ? row.episode!==last.episode+1 :
          row.season!==last.season+1 || row.episode!==1)
        if(current.ready && (gap || missing.has(row.seriesId))) {
          current.ready=false
          current.issue='Eine vorherige Folge fehlt'
        }
        if(!current.ready) missing.add(row.seriesId)
        previous.set(row.seriesId,row)
      }
    }
    assertCurrent()
    signal.throwIfAborted()
    const seconds=sum(list,row=>row.duration || 0),bytes=sum(list,row=>row.bytes || 0)
    if (seconds>plan.minutes*60) warnings.push('Die geprüfte Laufzeit überschreitet die Reisedauer. Passe das Paket an.')
    if (bytes>plan.budget) warnings.push('Die geprüften Dateien überschreiten das Speicherbudget. Passe das Paket an.')
    return {list,ready:list.every(item=>item.ready) && seconds<=plan.minutes*60 && bytes<=plan.budget,seconds,bytes,warnings}
  }
  async function handle(action,payload,env) {
    const {features}=env
    assertCurrent()
    if(action==='travel-prepare') return prepare(payload,env)
    if(action==='travel-stop') {stop();return}
    if(action==='travel-check') {
      if(payload.token && draft?.token!==payload.token) fail('Die Auswahl hat sich geändert. Prüfe das aktuelle Paket.')
      checking?.abort()
      const signal=(checking=new AbortController()).signal
      const plan=payload.token && draft?.token===payload.token?draft.plan:features.summary().localTrip
      return check(plan,signal)
    }
    if(!draft || draft.token!==payload.token || Date.now()>draft.until) fail('Die Auswahl ist abgelaufen. Bitte stelle das Paket erneut zusammen.')
    const {plan,choices,priorJobs}=draft
    if(!plan.items.length) fail('Das Paket ist leer.')
    if(action==='travel-share') {
      if(!features.summary().linked) fail('Bitte melde dich mit deinem Hauptprofil an.')
      const proposed=features.saveTrip(plan,transfer(plan))
      let result
      try { result=await features.sync() } catch { assertCurrent();fail('Lokal gespeichert. Die Übergabe wird bei Verbindung erneut versucht.') }
      assertCurrent()
      if(!result?.ok || !proposed || !isDeepStrictEqual(proposed,result.trip)) {
        fail('Lokal gespeichert. Die Übergabe wurde nicht bestätigt. Prüfe den aktuellen Plan im Konto.')
      }
      return true
    }
    if(action==='travel-start') {
      const tasks=[]
      const reserved=sum([...jobs.values()].filter(j=>j.state!=='ready'),j=>Math.max(0,j.total-j.bytes))
      const free=Math.max(0,available(location)-reserve-reserved)
      const existing=[]
      for(const row of plan.items) {
        if(row.local) continue
        const job=jobs.get(row.key)
        if(job!==priorJobs.get(row.key)) fail('Die Warteschlange hat sich geändert. Stelle das Reisepaket erneut zusammen.')
        if(job && job.state!=='ready') existing.push({job,row})
        if(job?.state==='ready' && job.total>row.bytes)
          fail('Die Datei ist größer als im Reisepaket vorgesehen. Stelle das Paket erneut zusammen.')
      }
      const pending=plan.items.filter(r=>r.state==='new')
      if(sum(pending,r=>r.bytes)>free) fail('Zu wenig freier Speicher nach Abzug der laufenden Downloads und der Reserve.')
      const unknown=[...pending,...existing.map(({row})=>row)].filter(r=>r.sizeEstimated)
      const extra=Math.floor(Math.min(plan.remaining,Math.max(0,free-plan.needed))/Math.max(1,unknown.length))
      for(const row of pending) {
        const choice=choices.get(row.key)
        if(!choice) fail('Bitte überprüfe deine Auswahl erneut.')
        tasks.push({...choice,limit:row.bytes+(row.sizeEstimated?extra:0)})
      }
      // Only a confirmed package can constrain jobs the user already had.
      // A paused or retrying transfer must keep that ceiling after restart.
      if(existing.length) limitExisting(existing.map(({job,row})=>({
        job,limit:row.bytes+(row.sizeEstimated?extra:0)
      })))
      const result=enqueue(tasks)
      features.saveTrip(plan)
      return result
    }
    fail('Unbekannte Reiseaktion.')
  }
  return {handle,stop}
}
module.exports={openTravel,choose,validBudget,transfer}
