// Shared, side-effect-free algorithms for Electron and Tizen. The caller owns
// network access, profile storage and all playback events.
;(function (root, factory) {
  const api=factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.KinoCore = api
})(globalThis, function () {
  'use strict'
  const clamp = (n,min,max) => Math.max(min,Math.min(max,n))
  const clean = s => String(s || '').toLowerCase().replace(/ß/g,'ss').normalize('NFD').replace(/[\u0300-\u036f]/g,'')
  const words = s => clean(s).replace(/[^a-z0-9]+/g,' ').trim()
  const norm = s => clean(s).replace(/[^a-z0-9]/g,'')
  const imdb = s => /^tt\d{7,12}$/.test(s || '') ? s : ''
  const yearOf = row => {
    const year=Number(row.year) || Number(row.title?.match(/[([](\d{4})[)\]]\s*$/)?.[1])
    return year>=1888 && year<=2100 ? year : 0
  }
  function titleOf(row) {
    const year=yearOf(row)
    const name=String(row.title || '').replace(/\s*[([]\d{4}[)\]]\s*$/,'').trim()
    return year && name.endsWith(' '+year) ? name.slice(0,-5).trim() : name
  }
  async function identity(row,sha256) {
    const name=norm(titleOf(row))
    if (row.identityConflict || !name && !imdb(row.imdb)) throw Error('Keine eindeutige Titelkennung.')
    const alias=name ? 'n'+await sha256(name+'|'+yearOf(row)) : row.imdb
    return {id:imdb(row.imdb) || alias,alias}
  }
  function target(s,serverNow) {
    return Math.max(0,Number(s?.position)||0)+(s?.playing ? Math.max(0,serverNow-s.at)/1000 : 0)
  }
  function correction(s,serverNow,localSeconds) {
    const position=target(s,serverNow)
    const play=Boolean(s?.playing && serverNow>=s.at)
    const drift=position-(Number(localSeconds)||0)
    const seek=Math.abs(drift)>(play ? .8 : .12)
    const rate=play && !seek && Math.abs(drift)>.18 ? 1+clamp(drift*.16,-.05,.05) : 1
    return {position,rate,seek,play,countdown:s?.playing ? Math.max(0,Math.ceil((s.at-serverNow)/1000)) : 0}
  }
  const rows=['continue','new','lists','taste','catalog']
  const allowed=value=>[...new Set((Array.isArray(value)?value:[]).filter(k=>rows.includes(k)))]
  function home(value) {
    return {order:[...new Set([...allowed(value?.order),...rows])],hidden:allowed(value?.hidden),updated:Number(value?.updated)||0}
  }
  // Resolve only levels known to be from the same source and cut. One conservative
  // step up after 35 s, no oscillation during refill or for unknown bandwidth.
  function quality({levels,current,buffer,mbps,stalls=0,stable=0,since=0}) {
    const heights=[...new Set((levels||[]).filter(n=>Number.isFinite(n) && n>0))].sort((a,b)=>a-b)
    const idx=heights.indexOf(current)
    if (idx<0 || heights.length<2 || !Number.isFinite(buffer)) return current
    const cost=h=>h>=2160?20:h>=1440?12:h>=1080?6:h>=720?3:h>=480?1.5:.7
    const measured=Number.isFinite(mbps) && mbps>0
    if (idx && since>=7 && (stalls>=1 || (buffer<4 && measured && mbps<cost(current)*1.1) || (buffer<1.25 && stable<4))) {
      const lower=heights.slice(0,idx)
      return measured ? lower.filter(h=>cost(h)*1.2<=mbps).pop() || heights[0] : lower.pop()
    }
    if (idx<heights.length-1 && buffer>=18 && stable>=35 && since>=35 && !stalls && measured &&
        mbps>=cost(heights[idx+1])*1.6) return heights[idx+1]
    return current
  }
  function sourceScore(s={},now=Date.now()) {
    const decay=Math.pow(.5,Math.max(0,now-(s.updated||now))/(14*86400000))
    const good=Math.max(0,Number(s.success)||0)
    const bad=Math.max(0,Number(s.failures)||0)
    const history=(good-bad*3.5)/(good+bad+2)*5
    const delay=Math.min(5,(Number(s.startMs)||0)/2500)
    const wait=Math.min(6,(Number(s.stalls)||0)*.65+(Number(s.wait)||0)*.16)
    return decay*(history-delay-wait)+Math.min(1.3,(Number(s.height)||0)/1700)
  }

  function parseTrailerPage(page, html) {
    if (!page || !/^https:\/\/www\.videobuster\.de\/trailer\/\d+\/[a-z0-9-]+-trailer$/.test(page.url) ||
        typeof html!=='string' || !/\bTrailer\b/i.test(page.title)) return null
    const meta={}
    for (const m of html.slice(0,200000).matchAll(/<meta\s+property="og:([a-z_:]+)"\s+content="([^"]+)"[^>]*>/ig)) {
      const value=m[2].replace(/&(?:amp|quot|#039|#39);/g,s=>s==='&amp;'?'&':s==='&quot;'?'"':"'")
      if (meta[m[1]] && m[1]!=='image' && meta[m[1]]!==value) return null
      meta[m[1]]=value
    }
    const url=meta['video:secure_url']
    if (meta.title!==page.title || meta.type!=='video' || meta['video:type']!=='video/mp4' ||
        !/^https:\/\/vod-cache-\d+\.cdnflix\.de\/clips\/[A-Za-z0-9_-]+\/public\/[A-Za-z0-9_/-]+\.mp4$/.test(url)) return null
    return {url,language:page.language,source:'VIDEOBUSTER'}
  }

  function trip(rows,{minutes=360,bytes=15000000000,exclude=[]}={}) {
    const skip=new Set(exclude), used=new Set(), blocked=new Set()
    const maxSeconds=Math.max(0,Math.floor(minutes*60)), budget=Math.max(0,Math.floor(bytes))
    const items=[],gaps=[]
    let seconds=0,space=0
    const groups=new Map()
    for (const v of rows || []) {
      if (!v?.key || used.has(v.key) || v.watched || v.unavailable) continue
      used.add(v.key)
      const key=v.seriesId || v.key
      if (!groups.has(key)) groups.set(key,[])
      groups.get(key).push(v)
    }
    const sequence=(a,b)=>a.season-b.season || a.episode-b.episode
    const entries=[...groups.values()].sort((a,b)=>Number(Boolean(b[0].preferred))-Number(Boolean(a[0].preferred)) ||
      Number(Boolean(b[0].seriesId))-Number(Boolean(a[0].seriesId)))
    for (const group of entries) {
      group.sort(sequence)
      let previous
      for (const row of group) {
        const id=row.seriesId
        if (blocked.has(id)) break
        if (skip.has(row.key)) {
          if (id) blocked.add(id)
          continue
        }
        if (previous && id && ((row.season===previous.season && row.episode!==previous.episode+1) ||
          (row.season!==previous.season && (row.season!==previous.season+1 || row.episode!==1)))) {
          gaps.push(row.key)
          break
        }
        const duration=Number(row.seconds)>0 ? Math.ceil(row.seconds) : (id ? 45 : 110)*60
        const estimateMbps=row.quality>=2160?18:row.quality>=1080?5:row.quality>=720?2.6:row.quality>=480?1.4:.85
        const size=Number(row.bytes)>0 ? Math.ceil(row.bytes) : Math.ceil(duration*estimateMbps*125000)
        if (seconds+duration>maxSeconds || space+size>budget || items.length>=100) break
        items.push({...row,seconds:duration,bytes:size,estimated:Boolean(row.estimated || !row.bytes || !row.seconds),
          sizeEstimated:!row.bytes || !!row.sizeEstimated,durationEstimated:!row.seconds || !!row.durationEstimated})
        seconds+=duration
        space+=size
        previous=row
      }
    }
    return {items,seconds,bytes:space,remaining:budget-space,gaps}
  }
  function wrapped(events,year=new Date().getFullYear()) {
    let seconds=0,start=null,marathon=0,until=0,previous=null,run=0
    const ids=new Set(),movies=new Set(),episodes=new Set(),genres=new Map(),days=new Map()
    const add=(table,k,n)=>table.set(k,(table.get(k)||0)+n)
    const yearStart=new Date(year,0,1).getTime(),yearEnd=new Date(year+1,0,1).getTime()
    const sorted=[...(events||[])].sort((a,b)=>a.start-b.start)
    for(const e of sorted) {
      if(!e?.id || ids.has(e.id) || !e.media || !Number.isFinite(e.start) || !(e.seconds>0 && e.seconds<=300)) continue
      ids.add(e.id)
      const begin=Math.max(e.start,until,yearStart)
      const end=Math.min(yearEnd,e.start+e.seconds*1000)
      if (!(end>begin)) continue
      const watched=(end-begin)/1000
      seconds+=watched
      start??=begin
      for(const g of new Set(Array.isArray(e.genres)?e.genres:[])) if(g) add(genres,g,watched)
      let cursor=begin
      while(cursor<end) {
        const d=new Date(cursor),key=[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-')
        const stop=Math.min(end,new Date(d.getFullYear(),d.getMonth(),d.getDate()+1).getTime())
        add(days,key,(stop-cursor)/1000);cursor=stop
      }
      if (e.season && e.episode) {
        episodes.add([e.media,e.season,e.episode].join(':'))
        if(!previous || previous.media!==e.media || begin-until>1800000) run=1
        else if(previous.season!==e.season || previous.episode!==e.episode) {
          const next=e.season===previous.season ? e.episode===previous.episode+1 : e.season===previous.season+1 && e.episode===1
          run=next?run+1:1
        }
        marathon=Math.max(marathon,run)
      } else { movies.add(e.media);run=0 }
      previous=e
      until=end
    }
    const ranked=map=>[...map].sort((a,b)=>b[1]-a[1]).slice(0,3).map(v=>v[0])
    return {seconds:Math.floor(seconds),movies:movies.size,episodes:episodes.size,genres:ranked(genres),days:ranked(days),marathon,start}
  }
  const genresOf=row=>Array.isArray(row.genres) ? row.genres : String(row.genres || '').split(/[,;/|]/).map(s=>s.trim()).filter(Boolean)
  const unique=rows=>{
    const seen=new Set()
    return rows.filter(row=>{
      const key=imdb(row.imdb) || norm(titleOf(row))+'|'+yearOf(row)+'|'+Boolean(row.isSeries)
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
  }
  const languages={de:['de','deu','ger','deutsch','german'],en:['en','eng','englisch','english'],fr:['fr','fra','franzosisch','french'],es:['es','spa','spanisch','spanish'],it:['it','ita','italienisch','italian']}
  const languageCodes=new Map(Object.entries(languages).flatMap(([key,names])=>names.map(name=>[name,key])))
  const languageLabel={de:'Deutsch',en:'Englisch',fr:'Französisch',it:'Italienisch',es:'Spanisch'}
  const adjectives=text=>text.replace(/\b(deutsch|englisch|franzosisch|italienisch|spanisch)(?:e|er|es|en|em|sprachig(?:e|er|es|en|em)?)\b/g,'$1')
  const subtitleWord=word=>/^(?:ut|omu|sub|subs|untertitel\w*|subtitles?|cc)$/.test(word)
  const isSubtitle=(tokens,i)=>subtitleWord(tokens[i+1]) && !languageCodes.has(tokens[i+2]) ||
    tokens[i+1]==='nur' && subtitleWord(tokens[i+2]) && !languageCodes.has(tokens[i+3]) ||
    subtitleWord(tokens[i-1]) || /^(?:auf|in)$/.test(tokens[i-1]) && subtitleWord(tokens[i-2]) && !languageCodes.has(tokens[i-3])
  // Only a declaration at the start of a track proves spoken audio.
  // "English (Deutsch Untertitel)" proves two different things.
  function trackLanguages(fields,subtitles=[]) {
    const audio=new Set(),subs=new Set()
    for (const field of fields) if (typeof field==='string') {
      for (const track of clean(field).split(/[,;/|+&]|\s+(?:und|and)\s+/)) {
        const text=adjectives(words(track.replace(/\b([a-z]{2,3})[-_][a-z]{2}\b/g,'$1')))
          .replace(/^(?:audio|tonspur|sprache|ton|dubbed in|auf) /,'')
        if (!text || /\b(?:kein(?:e|en|er|es)?|ohne|nicht|not|no|fehlt|unbekannt|unknown)\b/.test(text)) continue
        const tokens=text.split(' ')
        for(const [i,word] of tokens.entries()) {
          const code=languageCodes.get(word)
          if (!code) continue
          if(isSubtitle(tokens,i)) subs.add(code)
          else if(i===0) audio.add(code)
        }
      }
    }
    for(const subtitle of [subtitles].flat()) {
      const code=languageCodes.get(words(subtitle).split(' ')[0])
      if(code) subs.add(code)
    }
    return {audio:[...audio],subtitles:[...subs]}
  }
  function requestedTracks(q) {
    const tokens=q.split(' '),audio=[],excluded=[],subtitles=[],excludedSubtitles=[]
    let previous,either=false
    for(const [i,word] of tokens.entries()) {
      const code=word.length>2 && languageCodes.get(word)
      if(!code) continue
      const connector=tokens[i-1]
      const linked=previous?.index===i-2 && /^(?:und|oder|noch)$/.test(connector)
      const sub=isSubtitle(tokens,i) || /^(?:und|oder)$/.test(tokens[i+1]) && subtitleWord(tokens[i+3])
      const before=tokens.slice(Math.max(0,i-4),i).join(' ')
      const negative=/\b(?:kein(?:e|en|er|es)?|ohne|nicht|weder|noch)(?: untertitel\w*)?(?: (?:auf|mit|in))?$/.test(before) ||
        linked && previous.negative && previous.sub===sub
      if(previous && !negative && !previous.negative && previous.sub===sub && /\boder(?: auf)?$/.test(before)) either=true
      const target=sub ? negative?excludedSubtitles:subtitles : negative?excluded:audio
      if (!target.includes(code)) target.push(code)
      previous={index:i,negative,sub}
    }
    return {lang:audio[0],excludedLang:excluded[0],audio,excluded,subtitles,excludedSubtitles,
      either,filterTracks:!!(audio.length || excluded.length || subtitles.length || excludedSubtitles.length)}
  }
  function matchingTracks(row,filter) {
    const tracks=row.trackLanguages || [trackLanguages([row.language,row.languages,row.audioLanguages].flat(),row.subtitleLanguages)]
    const matches=(names,include,exclude)=>!exclude.some(code=>names.includes(code)) &&
      (!exclude.length || names.length>0) && (!include.length || (filter.either ?
        include.some(code=>names.includes(code)) : include.every(code=>names.includes(code))))
    if(!tracks.length || !tracks.every(t=>matches(t.audio,filter.audio,filter.excluded) &&
      matches(t.subtitles,filter.subtitles,filter.excludedSubtitles))) return null
    const labels=(keys,field)=>keys.filter(k=>tracks.some(t=>t[field].includes(k))).map(k=>languageLabel[k])
    const reasons=labels(filter.audio.length?filter.audio:filter.excluded.length?tracks[0].audio:[],'audio')
    if(filter.subtitles.length) reasons.push('Untertitel auf '+labels(filter.subtitles,'subtitles').join(' / '))
    return reasons
  }
  function durationBounds(q) {
    let min=null,max=null,minExclusive=false,maxExclusive=false
    const set=(bound,value,strict)=>{
      if (!Number.isFinite(value) || value<=0) return
      if(bound==='min' && (min==null || value>min || value===min && strict)) {
        min=value
        minExclusive=strict
      }
      if(bound==='max' && (max==null || value<max || value===max && strict)) {
        max=value
        maxExclusive=strict
      }
    }
    // Infer a missing first unit only in an explicit range. If both endpoints
    // include units, the first is a minimum even with mixed hours and minutes.
    q=q.replace(/\b(zwischen \d{1,3}\s*(?:stunden?|std|h)) und (?=\d+\s*(?:minuten?|min|m)\b(?! und \d))/g,'$1 bis ')
    const range=q.match(/\b(?:(?:zwischen|von)\s+)?(\d{1,3}(?:\.\d{1,2})?)\s+(?:und|bis)\s+(\d{1,3}(?:\.\d{1,2})?)\s*(stunden?|std|h|minuten?|min|m)\b/)
    if (range && (range[0].startsWith('zwischen ') || range[0].includes(' bis '))) {
      set('min',Number(range[1])*(/^(st|h)/.test(range[3])?60:1),false)
    }
    const unit=/\b(\d{1,3}(?:\.\d{1,2})?)\s*(?:(?:stunden?|std|h)(?:\s*(?:und\s+)?(\d{1,2})\s*(?:minuten?|min|m)|\s*([0-5]\d)(?!\s*(?:stunden?|std|h)))?|(minuten?|min|m))\b/g
    for (const match of q.matchAll(unit)) {
      const amount=match[4]?Number(match[1]):Number(match[1])*60+Number(match[2]||match[3]||0)
      const before=q.slice(0,match.index).trimEnd()
      const after=q.slice(match.index+match[0].length).trimStart()
      if (/^bis \d/.test(after) || /\bzwischen$/.test(before) && /^und \d/.test(after)) set('min',amount,false)
      else if (/\b(?:nicht mehr als|nicht langer als|maximal|hochstens|bis zu|bis|max)$/.test(before)) set('max',amount,false)
      else if (/\b(?:mindestens|nicht weniger als|nicht kurzer als|ab|min)$/.test(before)) set('min',amount,false)
      else if (/\b(?:langer als|uber|mehr als)$/.test(before)) set('min',amount,true)
      else set('max',amount,/\b(?:unter|kurzer als|weniger als)$/.test(before))
    }
    return {min,max,minExclusive,maxExclusive}
  }
  function intent(text) {
    const q=adjectives(clean(text)).replace(/(\d),(?=\d)/g,'$1.').replace(/(\d)\s*[-–—]\s*(?=\d)/g,'$1 bis ')
      .replace(/\.(?!\d)|[^a-z0-9.]+/g,' ').replace(/\s+/g,' ').trim()
      .replace(/\b(ein|eine|einer|eins|zwei|drei|vier|funf|sechs|neunzig|hundertzwanzig|anderthalb|eineinhalb|zweieinhalb)\b/g,
        w=>({ein:1,eine:1,einer:1,eins:1,zwei:2,drei:3,vier:4,funf:5,sechs:6,neunzig:90,hundertzwanzig:120,anderthalb:1.5,eineinhalb:1.5,zweieinhalb:2.5})[w])
    const since=q.match(/\b(ab|seit|nach)\s+((?:19|20)\d\d)\b/)
    const before=q.match(/\bvor\s+((?:19|20)\d\d)\b/)
    return {q,...requestedTracks(q),...durationBounds(q),
      since:since?Number(since[2])+Number(since[1]==='nach'):null,
      before:before?Number(before[1]):null,
      simple:/weniger (?:kompliziert|komplex|verwirrend)|nicht (?:so )?(?:kompliziert|komplex)|einfacher|unkompliziert|leicht verstandlich/.test(q),
      noHorror:/ohne (?:horror|grusel)|kein(?:en)? horror|nicht gruselig/.test(q),
      series:/\b(?:serie|serien)\b/.test(q),film:/\b(?:film|filme|kinofilm)\b/.test(q)}
  }
  function create(data=[],model={}) {
    const films=Array.isArray(data)?data:[]
    const byId=new Map(films.map(row=>[row.imdb,row])), byYear=new Map(), byName=new Map()
    for (const f of films) for (const n of [f.title,...f.names||[]]) {
      const name=norm(n),k=name+'|'+f.year,old=byYear.get(k)
      byYear.set(k,old===undefined || old?.imdb===f.imdb ? f : null)
      if (!byName.has(name)) byName.set(name,new Set())
      byName.get(name).add(f.imdb)
    }
    const conflict=row=>{
      if(row?.identityConflict) return true
      if(!row || row.isSeries || !imdb(row.imdb)) return false
      const name=norm(titleOf(row)),year=yearOf(row)
      const titled=byYear.get(name+'|'+year), hit=byId.get(row.imdb)
      if (titled && titled.imdb!==row.imdb) return true
      return !!(hit && ((year && year!==hit.year) || (byName.has(name) && !byName.get(name).has(hit.imdb))))
    }
    const get=row=>{
      if (!row || row.isSeries || conflict(row)) return null
      if (imdb(row.imdb)) {
        const hit=byId.get(row.imdb)
        return hit && (!yearOf(row) || yearOf(row)===hit.year) ? hit : null
      }
      return byYear.get(norm(titleOf(row))+'|'+yearOf(row)) || null
    }
    const enrich=row=>{
      if (conflict(row)) {
        const {imdb,collection,part,trailer,trailerPage,trailers,...local}=row
        return {...local,identityConflict:true}
      }
      const meta=get(row)
      if (!meta) return row
      return {...meta,...row,imdb:meta.imdb,year:meta.year,collection:meta.collection,part:meta.part,
        runtime:Number(row.runtime)>0 ? Number(row.runtime) : meta.runtime,
        genres:genresOf(row).length ? genresOf(row) : meta.genres,
        trailer:row.trailer || meta.trailer,trailerPage:meta.trailerPage}
    }
    const trailer=row=>{
      const r=enrich(row)
      if (r.identityConflict || r.isSeries) return null
      const candidates=[...Array.isArray(r.trailers)?r.trailers:[],r.trailer,get(row)?.trailer].filter(Boolean)
      const allowed=candidates.filter(t=>/^https:\/\/[^@\s/?#]+\/[^\s?#]*\.(mp4|webm|m4v|mov)$/i.test(t.url) &&
        t.url!==row.url && (!t.imdb || t.imdb===r.imdb) && (t===get(row)?.trailer || t.type==='Trailer' && t.verified===true))
      return allowed.find(t=>/^de/i.test(t.language)) || allowed[0] || null
    }
    const vecs=model?.vectors || {}
    const dim=model?.dimensions || 64
    function vector(text) {
      const v=new Float64Array(dim)
      let count=0
      for (const w of new Set(words(text).split(' '))) {
        const value=Object.prototype.hasOwnProperty.call(vecs,w) && vecs[w]
        if (!value || value.length!==dim) continue
        for (let i=0;i<dim;i++) v[i]+=value[i]
        count++
      }
      if (!count) return null
      const size=Math.sqrt(v.reduce((n,x)=>n+x*x,0)) || 1
      return v.map(x=>x/size)
    }
    const cosine=(a,b)=>a && b ? a.reduce((sum,x,i)=>sum+x*b[i],0) : 0
    const textOf=r=>[genresOf(r).join(' '),r.themes,r.description,titleOf(r)].filter(Boolean).join(' ')
    const shared=(a,b)=>genresOf(a).filter(g=>genresOf(b).some(w=>norm(w)===norm(g)))
    const same=(a,b)=>!!((a.url && a.url===b.url) || (a.imdb && a.imdb===b.imdb) ||
      ((!a.imdb || !b.imdb) && norm(titleOf(a))===norm(titleOf(b)) && (!yearOf(a)||!yearOf(b)||yearOf(a)===yearOf(b))))
    const score=(a,b,vec)=>shared(a,b).length*.24+cosine(vec,vector(textOf(b)))*.8+
      (yearOf(a)&&yearOf(b) ? .09/(1+Math.abs(yearOf(a)-yearOf(b))*.1) : 0)
    function related(input,items) {
      const a=enrich(input),v=vector(textOf(a))
      const candidates=unique(items.filter(r=>r && !r.isSeries && !r.unavailable).map(enrich).filter(b=>!same(a,b)))
      const isPart=b=>a.collection && b.collection===a.collection && a.imdb && b.imdb && a.imdb!==b.imdb
      const parts=candidates.filter(isPart).sort((x,y)=>((x.part && y.part)?x.part-y.part:0) || yearOf(x)-yearOf(y))
      const suggestions=candidates.filter(b=>!isPart(b)).map(b=>({b,s:score(a,b,v)}))
        .sort((x,y)=>y.s-x.s).slice(0,16).map(x=>x.b)
      return {parts,suggestions}
    }
    function taste(history,items) {
      const recent=(history || []).filter(r=>!r.hidden).slice(0,10).map(enrich)
      const tasteVector=vector(recent.map(textOf).join(' '))
      const ranked=unique((items || []).map(enrich).filter(r=>!r.unavailable && !recent.some(h=>same(h,r))))
        .map((b,i)=>({b,s:(recent.length?cosine(tasteVector,vector(textOf(b)))+
          recent.reduce((n,a,j)=>n+shared(a,b).length/(2+j),0):0)-i*.0001}))
      return ranked.sort((a,b)=>b.s-a.s).slice(0,20).map(r=>r.b)
    }
    function search(query,items) {
      const f=intent(query), q=' '+words(query)+' '
      const available=(items||[]).filter(r=>r?.title && !r.unavailable).map(enrich)
      let ref,matched=''
      const reference=q.match(/(?: wie | ahnlich (?:zu |wie )?| vergleichbar mit | erinnert an | statt )(.{2,})/)?.[1]
      if (reference) {
        for (const r of [...films,...available]) for (const name of [titleOf(r),...(r.names||[])]) {
          const n=words(name)
          if(n.length>matched.length && reference.startsWith(n+' ')) { ref=r;matched=n }
        }
      }
      const desired=vector(q.replace(' '+matched+' ',' ').replace(/weniger (kompliziert|komplex|verwirrend)/g,'einfach')
        .replace(/(ohne|kein|keinen) (horror|grusel)/g,'').replace(/\b(deutsch|englisch|hochstens|stunden|minuten|film|filme|serie|serien)\b/g,' '))
      const refVec=ref && vector(textOf(ref))
      const matches=[]
      for (const r of available) {
        const runtime=Number(r.runtime)
        if (ref && same(ref,r) || (f.series&&!f.film&&!r.isSeries) || (f.film&&!f.series&&r.isSeries) ||
            ((f.min || f.max) && !(runtime>0 && Number.isFinite(runtime))) ||
            (f.min && (runtime<f.min || f.minExclusive && runtime===f.min)) ||
            (f.max && (runtime>f.max || f.maxExclusive && runtime===f.max)) ||
            (f.since && yearOf(r)<f.since) || (f.before && !(yearOf(r)>0 && yearOf(r)<f.before)) ||
            (f.noHorror && genresOf(r).some(g=>/horror|grusel/i.test(g)))) continue
        const confirmed=f.filterTracks ? matchingTracks(r,f) : []
        if(!confirmed) continue
        const text=textOf(r)
        const common=ref?shared(ref,r):[]
        const simple=f.simple ? /einfach|geradlinig|leicht|humorvoll|komodie/.test(words(text)) ? .42 :
          /komplex|kompliziert|verwirrend|verschachtelt/.test(words(text)) ? -.65 : 0 : 0
        const semantic=cosine(desired,vector(text))
        const rank=semantic*(ref?.45:1.15)+(ref?score(ref,r,refVec):0)+simple+(q.includes(' '+words(titleOf(r))+' ')? .3:0)
        const reasons=[]
        if (ref && common.length) reasons.push(common[0]+' wie in „'+titleOf(ref)+'“')
        else if (ref && cosine(refVec,vector(text))>.13) reasons.push('Ähnliche Themen wie „'+titleOf(ref)+'“')
        else if (genresOf(r).length) reasons.push(genresOf(r).slice(0,2).join(' und '))
        if (simple>0) reasons.push('leichter zugänglich')
        reasons.push(...confirmed)
        if (runtime>0) reasons.push(runtime+' Min.')
        if (!reasons.length && semantic>.12) reasons.push('Die Beschreibung passt zu deiner Suche')
        if (reasons.length && (rank>.08 || (!ref && !desired))) matches.push({item:r,reason:reasons.join(' · '),score:rank})
      }
      const seen=new Set()
      return matches.sort((a,b)=>b.score-a.score).filter(({item})=>{
        const k=item.imdb||norm(titleOf(item))+'|'+yearOf(item)
        if(seen.has(k)) return false
        seen.add(k);return true
      }).slice(0,40)
    }
    return {enrich,trailer,related,taste,search,vector,cosine}
  }
  return {identity,home,quality,sourceScore,target,correction,norm,titleOf,yearOf,trip,wrapped,create,parseTrailerPage,intent,trackLanguages}
})
