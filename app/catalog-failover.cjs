const {decodeTitle, episodeID, https} = require('./catalog-format.cjs')
const {disagree,uncertain}=require('./discovery.cjs')

const yearSuffix = /\s*(?:\(((?:18|19|20)\d{2})\)|\[((?:18|19|20)\d{2})\]|\s[-–—]\s*((?:18|19|20)\d{2}))\s*$/u
const normalize = text => text.normalize('NFKC').toLocaleLowerCase('de')
  .replace(/[^\p{L}\p{N}]+/gu,' ').trim()
const imdbID = value => typeof value==='string' && /^tt\d{7,12}$/.test(value) ? value : null
const unavailable = () => Object.assign(new Error('Kein eingerichteter Katalog liefert diesen Titel mit einer passenden Wiedergabequelle.'),{code:'unavailable'})

function identity(row) {
  if (typeof row?.title!=='string' || !row.title.trim() || row.title.length>180) return null
  const suffix=row.title.match(yearSuffix)
  let query=row.title.replace(yearSuffix,'').trim()
  // Some listings append a bare release year. Keep numbers that are part of a title, such as “Blade Runner 2049”.
  const bareYear=query.match(/\s+((?:18|19|20)\d{2})$/u)
  if (!suffix && bareYear && Number(bareYear[1])===Number(row.year)) query=query.slice(0,bareYear.index).trim()
  const name=normalize(query)
  if (!name) return null
  const year=Number(row.year) || Number(suffix?.slice(1).find(Boolean))
  return {name,query,year:Number.isInteger(year) && year>=1888 && year<=2099 ? year : null,
    imdb:imdbID(row.imdb),isSeries:row.isSeries}
}

function sameTitle(wanted,actual) {
  if (!actual || typeof wanted.isSeries!=='boolean' || actual.isSeries!==wanted.isSeries) return false
  if (wanted.year && actual.year && wanted.year!==actual.year) return false
  if (wanted.imdb && actual.imdb) return wanted.imdb===actual.imdb
  if (wanted.name!==actual.name) return false
  return wanted.year || wanted.imdb ? Boolean(wanted.year && wanted.year===actual.year) : true
}

function originalMetadata(url,rows) {
  let best
  for (const row of rows) {
    const info=identity(row)
    if (!info || row.url!==url || typeof info.isSeries!=='boolean') continue
    if (!best) { best=row; continue }
    const current=identity(best)
    if (current.name!==info.name || current.isSeries!==info.isSeries ||
        (current.year && info.year && current.year!==info.year) ||
        (current.imdb && info.imdb && current.imdb!==info.imdb)) continue
    best={...best,year:current.year || info.year,imdb:current.imdb || info.imdb}
  }
  return best
}

function coordinates(row) {
  return Number.isInteger(row?.season) && row.season>=1 && row.season<=999 &&
    Number.isInteger(row?.episode) && row.episode>=1 && row.episode<=9999
}

function usableSources(sources) {
  if (!Array.isArray(sources)) return []
  return sources.flatMap(source=>{
    if (!Array.isArray(source?.variants)) return []
    const variants=source.variants.filter(variant=>{
      try { return Boolean(https(variant?.url)) } catch { return false }
    })
    return variants.length ? [{...source,variants}] : []
  })
}

function openCatalogFailover(catalog, knownTitle=()=>null) {
  const remembered = new Map()
  const active = source => catalog.list().some(item=>item.id===source.id && item.origin===source.origin)

  function remember(url,source,row) {
    if (row?.url!==url || !identity(row) || row.identityConflict) return
    remembered.delete(url)
    if (remembered.size>=200) remembered.delete(remembered.keys().next().value)
    remembered.set(url,{origin:source.origin,row:{url,title:row.title,year:row.year,imdb:row.imdb,isSeries:row.isSeries}})
  }

  async function candidate(source,wanted) {
    const {items}=await catalog.searchResults(normalize(wanted.query),source.id)
    const urls=new Set()
    for (const row of items) {
      const item=identity(row)
      if (decodeTitle(row?.url)?.id!==source.id || !item) continue
      // Sitemap labels can have a trailing year but no separate year field. Only the detail page can confirm the match.
      const listingName=item.name.replace(/\s+(?:18|19|20)\d{2}$/u,'')
      if (item.name!==wanted.name && listingName!==wanted.name && !(wanted.imdb && item.imdb===wanted.imdb)) continue
      urls.add(row.url)
    }
    // Resolve homonyms from the actual title pages. Large ambiguous result sets cannot be safely selected.
    if (!urls.size || urls.size>8) return null
    const matches=[]
    let unresolved=false
    for (const url of urls) {
      if (!active(source)) return null
      try {
        const title=await catalog.detail(url)
        if (title?.url===url && !title.identityConflict && sameTitle(wanted,identity(title))) matches.push(title)
      } catch { unresolved=true }
    }
    if (matches.length!==1) return null
    if (unresolved && !(wanted.imdb && imdbID(matches[0].imdb)===wanted.imdb)) return null
    return matches[0]
  }

  function originalTitle(source,title,original) {
    return {...title,url:original.url,title:original.title,playbackProvider:source.name,playbackCatalogId:source.id,
      episodes:title.episodes.filter(coordinates).map(({season,episode})=>({id:episodeID(original.url,season,episode),season,episode}))}
  }

  async function resolve(url,hint,requested,excluded) {
    const providers=catalog.list()
    const first=providers.find(source=>source.id===decodeTitle(url)?.id)
    if (!first) throw Object.assign(new Error('Füge den Katalog auf diesem Gerät hinzu.'),{code:'unavailable'})
    const coordinateHint=requested || (hint?.url===url && coordinates(hint) ? hint : null)
    const matchesEpisode=episode=>episode?.season===coordinateHint?.season && episode?.episode===coordinateHint?.episode
    const hasEpisode=title=>Array.isArray(title?.episodes) && (coordinateHint ?
      title.episodes.filter(matchesEpisode).length===1 : title.episodes.some(coordinates))
    let metadata, failure=unavailable()
    const matchesHint=title=>hint?.url!==url || !disagree(hint,title)

    if (!excluded.has(first.id)) {
      try {
        if (requested) {
          const result=await catalog.playback(url,requested.season,requested.episode)
          if (result?.title?.url===url && identity(result.title)) metadata=result.title
          const sources=usableSources(result?.episode?.sources)
          if (metadata!==result?.title || !sources.length || !matchesEpisode(result.episode)) throw unavailable()
          if (!active(first)) throw unavailable()
          if(!matchesHint(result.title)) return {...result,title:uncertain(result.title)}
          remember(url,first,result.title)
          return {...result,episode:{...result.episode,sources}}
        }
        const title=await catalog.detail(url)
        if (title?.url===url && identity(title)) metadata=title
        if (metadata!==title || !hasEpisode(title)) throw unavailable()
        if (!active(first)) throw unavailable()
        if(!matchesHint(title)) return uncertain(title)
        remember(url,first,title)
        return title
      } catch (error) { failure=error }
    }

    const previous=remembered.get(url)
    const originals=[metadata,previous?.origin===first.origin && previous.row,knownTitle(url),hint]
      .filter(row=>row && row.url===url)
    if(originals.some((row,i)=>row.identityConflict || originals.slice(i+1).some(other=>disagree(row,other)))) throw failure
    metadata=originalMetadata(url,originals)
    const wanted=identity(metadata)
    if (!wanted || typeof wanted.isSeries!=='boolean' || !active(first)) throw failure
    const seen=new Set(providers.filter(row=>row.id===first.id || excluded.has(row.id)).map(row=>row.origin))
    let triedOther=false
    for (const source of providers) {
      if (seen.has(source.origin) || !active(source)) continue
      seen.add(source.origin)
      triedOther=true
      try {
        const title=await candidate(source,wanted)
        if (!hasEpisode(title) || !active(source) || !active(first)) continue
        if (!requested) {
          remember(url,first,metadata)
          return originalTitle(source,title,metadata)
        }
        const result=await catalog.playback(title.url,requested.season,requested.episode)
        const sources=usableSources(result?.episode?.sources)
        if (result?.title?.url!==title.url || result.title.identityConflict || !sameTitle(wanted,identity(result.title)) ||
            !matchesEpisode(result.episode) || !sources.length || !active(source) || !active(first)) continue
        remember(url,first,metadata)
        return {title:originalTitle(source,title,metadata),episode:{...result.episode,
          id:episodeID(url,requested.season,requested.episode),sources}}
      } catch { /* An unavailable secondary catalog must not hide the original error. */ }
    }
    if (triedOther) {
      const target=coordinateHint && wanted.isSeries ? `Staffel ${coordinateHint.season}, Folge ${coordinateHint.episode}` : 'diesen Titel'
      throw Object.assign(new Error(`${failure.message} In den weiteren Katalogen wurde keine passende Alternative für ${target} gefunden.`,{cause:failure}),
        {code:failure.code || 'unavailable'})
    }
    throw failure
  }

  return {
    detail:(url,hint)=>resolve(url,hint,null,new Set()),
    async playback(url,season,episode,hint,{excludeCatalogIds=new Set()}={}) {
      if (!coordinates({season,episode})) throw Error('Die Staffel oder Folge ist ungültig.')
      return resolve(url,hint,{season,episode},new Set(excludeCatalogIds))
    },
  }
}

module.exports={openCatalogFailover}
