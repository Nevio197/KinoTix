const {createHash}=require('node:crypto')
const core=require('./kino-core.js')
const data=require('./film-data.json')
let model
try { model=require('./film-model.json') } catch { /* Text search stays available. */ }
const discovery=core.create(data,model)
const sha=text=>createHash('sha256').update(text).digest('hex')
const verified=id=>/^tt\d{7,12}$/.test(id)
const compact=row=>{
  const {links,sources,episodes,episode,source,trailer,trailers,trailerPage,segments,...rest}=row
  return rest
}
function ids(input,episode={}) {
  const item=discovery.enrich(input)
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
      if (!entry?.title || !entry.url || seen.has(entry.url)) continue
      if (entry.url.startsWith('catalog:') && !catalog.has(entry.url)) continue
      const row=discovery.enrich(compact(entry))
      seen.set(entry.url,row)
    }
    return [...seen.values()]
  }
  const hints=async row=>{
    checkProfile()
    const record=await getTitle(row.url,row)
    checkProfile()
    return discovery.enrich({...row,...record})
  }
  async function related(row) {
    const all=await rows()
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
    return discovery.related(film,all)
  }
  async function select(mediaRef,preferred) {
    const seen=new Set()
    async function resolve(candidate) {
      if(!candidate?.url || candidate.unavailable || seen.has(candidate.url)) return
      seen.add(candidate.url)
      try {
        const title=await hints(candidate)
        if (!matchesMedia(title,mediaRef)) return
        const episode=title.episodes?.find(e=>e.season===(mediaRef.season||1) && e.episode===(mediaRef.episode||1))
        if (episode) return {title,episode}
      } catch {
        checkProfile()
        const ep={season:mediaRef.season||1,episode:mediaRef.episode||1}
        const offline=downloads?.playback({...ep,url:candidate.url})
        if (offline && matchesMedia({...candidate,...offline.title},mediaRef,ep)) {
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
      const list=await rows(full)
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
  async function candidates() {
    const set=new Map()
    const wanted=new Set(profile.lists.flatMap(list=>Object.keys(list.items)))
    const all=(await rows()).filter(x=>!x.isSeries && !x.unavailable && (verified(x.imdb) || core.norm(x.title)))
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
  async function smartSearch(text) {
    if (!model) throw Error('Das lokale Suchmodell ist nicht verfügbar. Nutze die normale Titelsuche.')
    const all=await rows()
    const intent=core.intent(text)
    if (intent.lang || intent.min || intent.max) {
      // A language cannot be inferred from a title, trailer or country.
      // Relax filters only for deciding which details to fetch. Even a bare
      // catalog title with no genres, runtime or language can be a candidate.
      const soft=intent.q.replace(/\b(?:auf )?(?:deutsch|deu|ger|german|englisch|eng|english|franzosisch|fra|italienisch|ita|spanisch|spa)\b/g,' ')
        .replace(/\b\d{1,3}(?:[. ]\d)?\s*(?:stunden?|std|h|minuten?|min|m)\b/g,' ')
      const unknown=all.filter(r=>r.url.startsWith('catalog:') && !r.unavailable &&
        ((intent.lang && !r.language && !r.languages?.length && !r.audioLanguages?.length) ||
          ((intent.min || intent.max) && !(Number(r.runtime)>0))))
      const ranked=discovery.search(soft,unknown).map(result=>result.item.url)
      const shortlist=unknown.sort((a,b)=>{
        const priority=r=>ranked.includes(r.url)?ranked.indexOf(r.url):soft.includes(core.norm(r.title))?40:41
        return priority(a)-priority(b)
      }).slice(0,12)
      let done=false,timer
      const worker=async()=>{
        while(!done && shortlist.length) {
          const row=shortlist.shift()
          try {
            const detail=compact(await hints(row))
            if(!done) Object.assign(row,detail)
          } catch { checkProfile() }
        }
      }
      try {
        await Promise.race([Promise.all([worker(),worker(),worker()]),
          new Promise(resolve=>{timer=setTimeout(resolve,4500)})])
      } finally {done=true;clearTimeout(timer)}
      checkProfile()
    }
    return {results:discovery.search(text,all),total:all.length,intent}
  }
  return {rows,select,candidates,related,smartSearch,hints}
}
module.exports={createDiscovery,discovery,ids,sha,compact,matchesMedia}
