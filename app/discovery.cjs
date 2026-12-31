const {createHash}=require('node:crypto')
const files=require('node:fs/promises')
const core=require('./kino-core.js')
const data=require('./film-data.json')
let model
try { model=require('./film-model.json') } catch { /* Text search stays available. */ }
const discovery=core.create(data,model)
const sha=text=>createHash('sha256').update(text).digest('hex')
const verified=id=>/^tt\d{7,12}$/.test(id)
// A catalog path is a location, not a film ID. Resolve each side separately
// before spreading metadata, including a known title/year without an IMDb ID.
function disagree(left,right) {
  if (!left || !right) return false
  if (left.identityConflict || right.identityConflict) return true
  const a=discovery.enrich(left),b=discovery.enrich(right)
  if (a.identityConflict || b.identityConflict) return true
  if (verified(a.imdb) && verified(b.imdb) && a.imdb!==b.imdb) return true
  const first=core.yearOf(a),second=core.yearOf(b)
  if (first && second && first!==second) return true
  // An exact canonical name can disprove a different ID even without a year.
  return Boolean((verified(a.imdb) && b.title && discovery.enrich({...b,imdb:a.imdb}).identityConflict) ||
    (verified(b.imdb) && a.title && discovery.enrich({...a,imdb:b.imdb}).identityConflict))
}
const uncertain=row=>discovery.enrich({...row,identityConflict:true})
const compact=row=>{
  const {links,sources,episodes,episode,source,trailer,trailers,trailerPage,segments,...rest}=row
  return rest
}
function ids(input,episode={}) {
  const item=discovery.enrich(input)
  if(item.identityConflict) return {id:null,alias:null,season:0,episode:0}
  const year=core.yearOf(item)
  let title=String(item.title || '').trim()
  // Match iPhone normalization. Never hash an empty normalized name, since
  // unrelated titles written in non-Latin scripts would share the same ID.
  if(year) {
    if(title.endsWith('('+year+')') || title.endsWith('['+year+']')) title=title.slice(0,-6)
    else if(title.endsWith(' '+year)) title=title.slice(0,-5)
  }
  const name=core.norm(title)
  const imdb=verified(item.imdb)?item.imdb:null
  const alias=name?'n'+sha(name+'|'+year):imdb
  return {id:imdb || alias,alias,
    season:item.isSeries?episode.season||1:0,episode:item.isSeries?episode.episode||1:0}
}
function matchesMedia(row,ref,episode) {
  if (!ref || !row || Boolean(row.isSeries)!==Boolean(ref.season)) return false
  const actual=ids(row,episode)
  if (episode && (actual.season!==ref.season || actual.episode!==ref.episode)) return false
  if (!actual.id || !ref.id) return false
  if (verified(actual.id) && verified(ref.id)) return actual.id===ref.id
  return actual.id===ref.id || actual.alias===ref.alias || actual.alias===ref.id
}
function createDiscovery({media,catalog,library,getTitle,downloads}) {
  const profile=library.profile()
  const online=()=>catalog.availableRows?.().catch(()=>[]) || []
  function checkProfile() {
    if(profile!==library.profile()) throw Error('Das Profil hat sich geändert. Öffne den Titel erneut.')
  }
  async function rows(full=true) {
    checkProfile()
    const current=media.all()
    const source=full ? await online() : []
    checkProfile()
    const seen=new Map()
    for (const entry of [...current,...source,...catalog.localSearchRows()]) {
      if (!entry?.title || !entry.url || entry.unavailable) continue
      if (entry.url.startsWith('catalog:') && !catalog.has(entry.url)) continue
      const current=seen.get(entry.url)
      const row=compact(entry)
      // An online index can be sparser than a watched or saved title.
      // Only carry over metadata when the known identities do not disagree.
      if(current) {
        if(disagree(current,row)) {
          seen.set(entry.url,uncertain(current))
          continue
        }
        if(core.norm(core.titleOf(row))!==core.norm(core.titleOf(current))) continue
        for(const key of ['year','imdb','genres','runtime','language','edition','poster','description'])
          if(!current[key] && row[key]) current[key]=row[key]
      }
      seen.set(entry.url,discovery.enrich(current || row))
    }
    return [...seen.values()]
  }
  const hints=async row=>{
    checkProfile()
    const record=await getTitle(row.url,row)
    checkProfile()
    if(disagree(row,record)) return uncertain(record)
    return discovery.enrich({...row,...record})
  }
  async function related(row) {
    const all=(await rows()).filter(item=>!item.identityConflict)
    const film=discovery.enrich(row)
    const series=data.filter(f=>film.collection && f.collection===film.collection)
    // An index slug alone cannot establish a collection. Fetch the catalog
    // detail of an exact candidate and require its ID or title and release year.
    const possible=new Set(series.flatMap(f=>[f.title,...f.names]).map(core.norm))
    const pending=all.filter(r=>!r.isSeries && !r.imdb && !r.year &&
      possible.has(core.norm(r.title.replace(/\s+(?:19|20)\d\d$/,'')))).slice(0,12)
    await Promise.all([1,2,3].map(async()=>{
      while (pending.length) {
        const item=pending.shift()
        try { Object.assign(item,compact(await hints(item))) } catch { item.unavailable=true }
      }
    }))
    checkProfile()
    // Prefer a complete catalog entry over an index alias for the same part.
    // Retain the playable URL and watch progress of the selected entry.
    const weight=row=>Number(!!profile.history[row.url])*4+Number(!!row.poster)+
      Number(series.some(part=>part.imdb===row.imdb && core.norm(part.title)===core.norm(core.titleOf(row))))*2
    const grouped=all.filter(r=>film.collection && r.collection===film.collection)
    grouped.sort((a,b)=>weight(b)-weight(a))
    return discovery.related(film,[...grouped,...all].filter(item=>!item.identityConflict))
  }
  async function select(mediaRef,preferred,load=rows,detail=hints) {
    checkProfile()
    const seen=new Set()
    async function resolve(candidate) {
      if(!candidate?.url || candidate.unavailable || seen.has(candidate.url)) return
      seen.add(candidate.url)
      try {
        const title=await detail(candidate)
        checkProfile()
        if (!matchesMedia(title,mediaRef)) return
        const episode=title.episodes?.find(e=>e.season===(mediaRef.season||1) && e.episode===(mediaRef.episode||1))
        if (episode) return {title,episode}
      } catch {
        checkProfile()
        const ep={season:mediaRef.season||1,episode:mediaRef.episode||1}
        const offline=downloads?.playback({...ep,url:candidate.url})
        if (offline && !disagree(candidate,offline.title) && matchesMedia({...candidate,...offline.title},mediaRef,ep)) {
          return {title:{...candidate,...offline.title,offline:true},episode:offline.episode}
        }
      }
    }
    if(preferred) {
      const selected=await resolve(preferred)
      if(selected) return selected
    }
    // A cached title can point to a removed source, or lack the requested
    // episode. Only stop after checking the other matching local/online rows.
    for (const full of [false,true]) {
      const list=await load(full)
      checkProfile()
      const candidates=list.filter(row=>!row.unavailable && matchesMedia(row,mediaRef))
      const distinct=new Set(candidates.map(x=>x.imdb).filter(verified))
      if(!verified(mediaRef.id) && distinct.size>1) return null
      candidates.sort((a,b)=>Number(b.imdb===mediaRef.id)-Number(a.imdb===mediaRef.id))
      if(full) {
        const known=data.find(x=>x.imdb===mediaRef.id)
        if(known) {
          const names=new Set([known.title,...known.names].map(core.norm))
          candidates.push(...list.filter(x=>!x.imdb && !x.isSeries && names.has(core.norm(core.titleOf(x)))).slice(0,5))
        }
      }
      for (const candidate of candidates) {
        const match=await resolve(candidate)
        if(match) return match
      }
    }
    return null
  }
  function tripSelector(refs) {
    // Keep a snapshot for this single import. A season of 100 episodes should
    // not re-read and hash a large catalog, or re-open its detail, 100 times.
    const wanted=new Set(refs.flatMap(ref=>[ref.id,ref.alias]))
    const names=new Set(data.filter(item=>wanted.has(item.imdb))
      .flatMap(item=>[item.title,...item.names]).map(core.norm))
    const snapshots=new Map(),details=new Map()
    const load=full=>{
      if(!snapshots.has(full)) snapshots.set(full,rows(full).then(list=>list.filter(row=>{
        const ref=ids(row)
        return wanted.has(ref.id) || wanted.has(ref.alias) || names.has(core.norm(core.titleOf(row)))
      })))
      return snapshots.get(full)
    }
    const detail=row=>{
      if(!details.has(row.url)) details.set(row.url,hints(row))
      return details.get(row.url)
    }
    return ref=>select(ref,undefined,load,detail)
  }
  async function candidates() {
    const set=new Map()
    const wanted=new Set(profile.lists.flatMap(list=>Object.keys(list.items)))
    const all=(await rows()).filter(x=>!x.identityConflict && !x.isSeries && !x.unavailable && (verified(x.imdb) || core.norm(x.title)))
    const knownAliases=new Set(all.filter(row=>verified(row.imdb)).map(row=>ids(row).alias))
    // The round shares IDs for a bounded selection, never catalog/link data.
    const rank=x=>wanted.has(x.url)?0:x.imdb?1:x.poster?2:3
    all.sort((a,b)=>rank(a)-rank(b) || core.norm(a.title).localeCompare(core.norm(b.title),'de'))
    for (const row of all) {
      const ref=ids(row)
      if (ref.id && (verified(ref.id) || !knownAliases.has(ref.id)) && !set.has(ref.id)) set.set(ref.id,row)
      if (set.size===200) break
    }
    return set
  }
  // A positive vote is explicit. Resolve only that film, including any
  // suitable alternate or saved download. Never start the media or submit
  // the source address as part of the vote.
  async function confirmChoice(id,item) {
    if(!item || id!==ids(item).id || item.isSeries) return null
    const ref={id,alias:id,season:0,episode:0}
    async function check(row) {
      const title=await hints(row)
      if(!matchesMedia(title,ref)) return uncertain(title)
      const candidate=row.url.startsWith('catalog:') ?
        await catalog.playback(row.url,1,1,title):
        {title,episode:media.episode(row.url,1,1)}
      checkProfile()
      if(disagree(title,candidate.title) || !matchesMedia(candidate.title,ref)) return uncertain(title)
      for (const source of candidate.episode?.sources || []) {
        for (const variant of source.variants || []) {
          try {
            const url=new URL(variant.url)
            if(url.protocol==='https:') return title
            if(url.protocol!=='file:') continue
            const file=await files.stat(url)
            if(!file.isFile() || !file.size) continue
            await files.access(url,files.constants.R_OK)
            return title
          } catch { /* A missing drive can leave another valid source. */ }
        }
      }
      throw Error('Keine aktuelle Quelle.')
    }
    return select(ref,item,rows,check)
  }
  async function smartSearch(text) {
    if (!model) throw Error('Das lokale Suchmodell ist nicht verfügbar. Nutze die normale Titelsuche.')
    const all=await rows()
    const intent=core.intent(text)
    const uncheckedAudio=new Set()
    if (intent.lang || intent.excludedLang || intent.min || intent.max) {
      // A language cannot be inferred from a title, trailer or country.
      // Relax filters only for deciding which details to fetch. Even a bare
      // catalog title with no genres, runtime or language can be a candidate.
      const soft=intent.q.replace(/\b(?:auf )?(?:deutsch|deu|ger|german|englisch|eng|english|franzosisch|fra|italienisch|ita|spanisch|spa)\b/g,' ')
        .replace(/\b\d{1,3}(?:[. ]\d)?\s*(?:stunden?|std|h|minuten?|min|m)\b/g,' ')
      // Recheck audio for a bounded set of good candidates even when the
      // listing advertises a language. The detail can explicitly deny it.
      const unknown=all.filter(r=>r.url.startsWith('catalog:') && !r.unavailable && !r.identityConflict &&
        ((intent.lang || intent.excludedLang) ||
          ((intent.min || intent.max) && !(Number(r.runtime)>0))))
      // Cards, old favorites and sitemaps can disagree about spoken tracks.
      // When a track is mandatory, only include catalog hits whose details
      // actually returned before the lookup deadline.
      if(intent.lang || intent.excludedLang) for(const row of unknown) uncheckedAudio.add(row)
      const normalized=core.norm(soft)
      const priority=new Map(discovery.search(soft,unknown).map((result,index)=>[result.item.url,index]))
      for(const row of unknown) {
        const title=core.norm(core.titleOf(row))
        if(title && normalized.includes(title)) priority.set(row.url,-1)
      }
      const shortlist=unknown.sort((a,b)=>(priority.get(a.url)??40)-(priority.get(b.url)??40)).slice(0,12)
      let done=false,timer
      const worker=async()=>{
        while(!done && shortlist.length) {
          const row=shortlist.shift()
          try {
            const detail=compact(await hints(row))
            if(!done) {
              Object.assign(row,detail)
              uncheckedAudio.delete(row)
            }
          } catch { checkProfile() }
        }
      }
      try {
        await Promise.race([Promise.all([worker(),worker(),worker()]),
          new Promise(resolve=>{timer=setTimeout(resolve,4500)})])
      } finally {done=true;clearTimeout(timer)}
      checkProfile()
    }
    return {results:discovery.search(text,all.filter(item=>!item.identityConflict && !uncheckedAudio.has(item))),
      total:all.length,intent,uncheckedAudio:uncheckedAudio.size}
  }
  return {rows,select,tripSelector,candidates,confirmChoice,related,smartSearch,hints}
}
module.exports={createDiscovery,discovery,disagree,uncertain,ids,sha,compact,matchesMedia}
