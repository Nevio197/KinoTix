const fs=require('node:fs')
const path=require('node:path')
const {randomUUID}=require('node:crypto')
const {isDeepStrictEqual}=require('node:util')
const core=require('./kino-core.js')
const {ids,sha,discovery}=require('./discovery.cjs')
const {track,normalizedLanguage}=require('./playback-plan.cjs')
const read=file=>{try {return JSON.parse(fs.readFileSync(file,'utf8'))} catch{return {}}}
const write=(file,data)=>{
  fs.writeFileSync(file+'.tmp',JSON.stringify(data),{mode:0o600})
  fs.renameSync(file+'.tmp',file)
}
// Other clients validate each complete event. A long genre must never make
// the corresponding viewing interval disappear on another device.
const genresOf=genres=>Array.isArray(genres)?genres.filter(g=>typeof g==='string')
  .map(g=>g.trim()).filter(g=>/^[\p{L}0-9 &+–-]{1,32}$/u.test(g)).slice(0,6):[]
const eventKey=id=>String(id).toLowerCase()
const localKey=item=>'local:'+sha(String(item.title).normalize('NFC')+'|'+core.yearOf(item))
const coordinates=e=>e && Number.isInteger(e.season) && Number.isInteger(e.episode)
function createFeatures({folder,library,cloud,notify=()=>{},now=Date.now}) {
  const profile=library.profile()
  const dir=path.join(folder,'KinoTix',sha(profile.id))
  fs.mkdirSync(dir,{recursive:true,mode:0o700})
  const file=path.join(dir,'settings.json'),journal=path.join(dir,'watch.ndjson')
  const saved=read(file)
  const events=new Map()
  const ack=new Set()
  let disposed=false,running=null,queued=null,retry,segment
  let persisted=fs.existsSync(path.join(folder,'bibliothek.json'))
  function ensureProfile() {
    // The first guest or account profile is allocated lazily by openLibrary.
    // A settings-only sync or first source observation must survive restart.
    if(!persisted) {library.save();persisted=true}
  }
  try {
    for (const line of fs.readFileSync(journal,'utf8').split('\n')) {
      if (!line) continue
      try {
        const row=JSON.parse(line)
        if(row.ack) for(const id of row.ack) ack.add(eventKey(id))
        else if(row.id && coordinates(row)) events.set(eventKey(row.id),row)
      } catch { /* A truncated last entry must not discard prior playback. */ }
    }
  } catch {}
  const append=lines=>{
    ensureProfile()
    if(lines.length) fs.appendFileSync(journal,'\n'+lines.map(x=>JSON.stringify(x)).join('\n'),{mode:0o600})
  }
  const save=()=>{ensureProfile();write(file,saved)}
  const active=()=>!disposed && profile===library.profile()
  const summary=()=>({home:core.home(saved.home),stats:saved.stats!==false,previews:saved.previews!==false,
    room:saved.room || null,linked:Boolean(cloud()),trip:saved.trip || null,localTrip:saved.localTrip,
    collected:events.size,lastSync:saved.lastSync || null})
  function remember(room) {
    if (!active() || room===saved.room) return
    saved.room=room
    save()
  }
  function schedule(ms=1200) {
    clearTimeout(retry)
    if (!active() || !cloud()) return
    retry=setTimeout(()=>{void sync().catch(()=>{})},ms)
    retry.unref?.()
  }
  async function exchange() {
    const service=cloud()
    if (!service || !active()) return
    const stats=saved.stats!==false
    const pending=stats ? [...events.values()].filter(e=>!ack.has(eventKey(e.id)) &&
        /^(tt\d{7,12}|n[0-9a-f]{64})$/.test(e.media)).slice(0,100)
      .map(e=>({...e,genres:genresOf(e.genres)})) : []
    const p={op:'sync',stats,since:saved.cursor || 0}
    if (saved.home?.updated) p.home=saved.home
    if (saved.trip?.updated) p.trip=saved.trip
    if(pending.length) p.events=pending
    const result=await service.experience('profile',p)
    if(!active() || service!==cloud() || stats!==(saved.stats!==false)) return
    if (!result?.ok) throw Error('Die Profileinstellungen konnten nicht abgeglichen werden.')
    const got=stats?result.events.filter(x=>x?.id && !events.has(eventKey(x.id))):[]
    const done=[...new Set([...pending,...got].map(e=>eventKey(e.id)))]
    if (done.length) append([...got,{ack:done}])
    for(const item of got) events.set(eventKey(item.id),item)
    for(const id of done) ack.add(id)
    if(stats) saved.cursor=result.cursor
    let updated=false
    // On a timestamp tie the server retains the first accepted write.
    if(result.home?.updated>=(saved.home?.updated||0) && !isDeepStrictEqual(saved.home,result.home)) {
      saved.home=core.home(result.home);updated=true
    }
    if(result.trip?.updated>=(saved.trip?.updated||0) && !isDeepStrictEqual(saved.trip,result.trip)) {
      saved.trip=result.trip;updated=true
    }
    saved.lastSync=now()
    save()
    if (updated) notify({type:'preferences',value:summary()})
    if(result.more || pending.length===100) schedule(30)
    return result
  }
  function sync() {
    clearTimeout(retry)
    // A new caller may have saved a trip while the previous payload was on
    // the wire. Share one subsequent request, never acknowledge the old one.
    if(running) {
      queued ||= running.catch(()=>{}).then(()=>{queued=null;return sync()})
      return queued
    }
    running=exchange().catch(err=>{schedule(30000);throw err}).finally(()=>{running=null})
    return running
  }
  function finish() {
    const piece=segment
    segment=undefined
    if(!piece || piece.time<1 || !active() || saved.stats===false) return
    const item=discovery.enrich(piece.info.title)
    const ref=ids(item,piece.info.episode)
    const event={id:randomUUID(),start:Math.round(piece.start),seconds:Math.min(300,Math.round(piece.time*1000)/1000),
      media:ref.id || localKey(item),season:ref.season,episode:ref.episode,genres:genresOf(item.genres)}
    append([event])
    events.set(event.id,event)
    schedule()
  }
  function sample(info,value,ms=now()) {
    if(!active() || saved.stats===false || info.profile!==profile || !info.resumed) return
    if(!value || value.paused || value.error || value.seeking || value.readyState<2 || value.ended || !Number.isFinite(value.time)) {
      finish()
      return
    }
    if(segment && segment.info!==info) finish()
    if(segment) {
      const wall=(ms-segment.ms)/1000,delta=value.time-segment.position
      const rate=Math.max(.5,Math.min(2,value.rate||1))
      // Seek, pause, buffering and suspension break a continuous observation.
      if (wall<=0 || wall>2.6 || delta<=0 || Math.abs(delta-wall*rate)>Math.max(.14,wall*.28)) {
        finish()
      } else {
        segment.ms=ms
        segment.time+=Math.min(wall,delta/rate)
        segment.position=value.time
        if(segment.time>=60) finish()
      }
    }
    if(!segment) segment={ms,start:ms,position:value.time,time:0,info}
  }
  function preferences(change) {
    if(!active()) throw Error('Profil gewechselt.')
    if(change.home) saved.home={...core.home(change.home),updated:Math.max(now(),(saved.home?.updated||0)+1)}
    if(typeof change.stats==='boolean') {
      if (!change.stats) segment=undefined
      saved.stats=change.stats
    }
    if(typeof change.previews==='boolean') saved.previews=change.previews
    save()
    schedule()
    return summary()
  }
  function saveTrip(local,transfer) {
    if (!active()) throw Error('Profil gewechselt.')
    saved.localTrip=local
    if(transfer) saved.trip={...transfer,updated:Math.max(now(),(saved.trip?.updated||0)+1)}
    save()
    if(transfer) schedule()
    return transfer ? saved.trip : undefined
  }
  function wrapped(year) {
    const entries=[...events.values()]
    const observed=new Set([new Date(now()).getFullYear()])
    for (const entry of entries) {
      observed.add(new Date(entry.start).getFullYear())
      observed.add(new Date(entry.start+entry.seconds*1000-1).getFullYear())
    }
    const years=[...observed].filter(Number.isInteger).sort((a,b)=>b-a)
    const selected=years.includes(year)?year:years[0]
    return {...core.wrapped(entries,selected),year:selected,years,enabled:saved.stats!==false}
  }
  const scores=saved.scores ||= {}
  function sourceKey(info,index,quality) {
    const row=info.episode.sources[index],ref=ids(info.title,info.episode)
    // An opaque local key separates sources and cuts without storing a URL, hostname or token.
    const variant=row.variants[quality]
    const {language,edition}=track(info.title,row,variant)
    let hostname=''
    try {hostname=new URL(variant.url).hostname} catch{}
    return sha([ref.id || localKey(info.title),ref.season,ref.episode,info.title.playbackCatalogId || '',row.name,index,hostname,language,edition].join('|'))
  }
  function selection(title,episode,language,fixedQuality) {
    const info={title,episode}
    const expected=core.norm(title.edition)
    const preferred=normalizedLanguage(language || title.language)
    const rows=[]
    for(const [source,row] of episode.sources.entries()) {
      for(const [quality,variant] of row.variants.entries()) {
        if(Number.isInteger(fixedQuality) && fixedQuality!==quality) continue
        const effective=track(title,row,variant),explicit=track({},row,variant)
        if(expected && effective.edition!==expected) continue
        const languageRank=!preferred?0:explicit.language===preferred?3:
          effective.language===preferred?2:!effective.language?1:0
        rows.push({source,quality,...effective,languageRank,confirmedCut:Number(!!explicit.edition)})
      }
    }
    if(!rows.length) throw Error('Für diese Schnittfassung und Qualität ist keine passende Quelle verfügbar.')
    // A reliable source can only outrank another one on the same cut and
    // language. Prefer explicit track metadata to title defaults and guesses.
    rows.sort((a,b)=>b.languageRank-a.languageRank || (expected?b.confirmedCut-a.confirmedCut:0))
    const first=rows[0]
    const candidates=new Map()
    // Keep the first eligible quality for each source. Historical errors
    // choose between sources, never between compatible resolutions.
    for (const row of rows) {
      if(candidates.has(row.source) || row.edition!==first.edition || row.language!==first.language ||
         row.languageRank!==first.languageRank || row.confirmedCut!==first.confirmedCut) continue
      const variant=episode.sources[row.source].variants[row.quality]
      const stats=scores[sourceKey(info,row.source,row.quality)]
      const score=core.sourceScore({...stats,height:variant.height||0},now())+(stats?0:.35)
      candidates.set(row.source,{...row,score,stats})
    }
    const options=[...candidates.values()].sort((a,b)=>b.score-a.score || a.source-b.source)
    // At most once every eight measured starts of this episode, try a new
    // source or one we last heard from over four weeks ago. Never probe
    // private hosts in the background just to estimate the chance of success.
    const count=options.reduce((n,r)=>n+(r.stats?.attempts||0),0)
    const retry=count>0 && count%8===0 && options.find(r=>!r.stats || now()-r.stats.updated>28*86400000)
    const {source,quality}=retry || options[0]
    return {source,quality}
  }
  const ranked=(title,episode,language,quality)=>selection(title,episode,language,quality).source
  function recordSource(info,type,value=0) {
    if(!active() || info.title.offline || info.mediaURL.startsWith('file:'))return
    const key=sourceKey(info,info.selection.source,info.selection.quality)
    const row=scores[key] ||= {updated:now()}
    const decay=Math.pow(.5,Math.max(0,now()-row.updated)/(14*86400000))
    for (const f of ['success','failures','wait','stalls']) row[f]=(row[f]||0)*decay
    row.updated=now()
    if(type==='start' || type==='failure' && !info.resumed) row.attempts=(row.attempts||0)+1
    if(type==='start')row.startMs=row.startMs?Math.round(row.startMs*.6+value*.4):Math.round(value)
    if(type==='failure')row.failures++
    if(type==='success'){row.success++;row.failures*=.8;row.stalls*=.75;row.wait*=.75}
    if(type==='stall'){row.stalls++;row.wait+=Math.min(60,value)}
    row.height=info.episode.sources[info.selection.source].variants[info.selection.quality].height
    const keys=Object.keys(scores)
    if(keys.length>800) delete scores[keys.sort((a,b)=>scores[a].updated-scores[b].updated)[0]]
    save()
  }
  return {summary,preferences,remember,sample,finish,sync,schedule,wrapped,saveTrip,selection,ranked,recordSource,
    stop(){finish();disposed=true;clearTimeout(retry)}}
}
module.exports={createFeatures}
