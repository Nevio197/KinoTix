const fs = require('node:fs')
const {createHash} = require('node:crypto')
const {pipeline} = require('node:stream/promises')
const {https, decodeTitle} = require('./catalog-format.cjs')
const {request} = require('./source-check.cjs')
const {approvedHandoff} = require('./playback-network.cjs')
const {eligibleTracks,track,normalizedLanguage} = require('./playback-plan.cjs')
const {trackData} = require('./film-fields.cjs')
const {disagree} = require('./discovery.cjs')

const reserve = 512 * 1024 * 1024
const extensions = new Map([
  ['video/mp4','mp4'], ['video/x-m4v','m4v'], ['video/quicktime','mov'],
  ['video/webm','webm'], ['video/ogg','ogv'], ['application/ogg','ogv'],
])
const number = value => Number.isSafeInteger(Number(value)) && Number(value)>0 ? Number(value) : 0
class DownloadError extends Error {}
const addressInText=/(?:\/\/|(?:https?|file|ftp|data|blob):|\bwww\.)/i
const unavailableTrack=()=>new DownloadError('Die gewählte Sprache oder Schnittfassung ist nicht mehr verfügbar. Bitte prüfe die Auswahl erneut.')
// Remember only the effective labels. The source object, signed address and
// playback links must never be copied into a job or sent to the renderer.
function labels(title,source,variant) {
  const declared={...trackData(source),...trackData(variant)}
  const fields={...trackData(title),...declared}
  if(Object.values(fields).some(value=>addressInText.test(value))) return null
  return {...fields,explicitLanguage:!!declared.language,explicitEdition:!!declared.edition}
}
const cut=row=>track({}, {},row).edition || row.edition || ''
function sameTrack(previous,current) {
  if (!current) return false
  const a=track({}, {},previous),b=track({}, {},current)
  return (!previous.explicitLanguage || current.explicitLanguage) &&
    (!previous.explicitEdition || current.explicitEdition) &&
    (a.edition || previous.edition || '')===(b.edition || current.edition || '') &&
    (a.language || previous.language || '')===(b.language || current.language || '')
}
function checkTitle(previous,current) {
  if(previous && (Boolean(previous.isSeries)!==Boolean(current.isSeries) ||
      !previous.identityConflict && disagree(previous,current))) {
    throw new DownloadError('Der Titel hat sich geändert. Bitte prüfe die Auswahl erneut.')
  }
}
function safeMessage(error) {
  if (error instanceof DownloadError) return error.message
  if (error.code==='ENOSPC') return 'Zu wenig Speicherplatz. Gib Speicher frei und versuche es erneut.'
  return 'Der Download wurde unterbrochen. Prüfe deine Verbindung und versuche es erneut.'
}
function fileType(response, url) {
  const type = (response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()
  if (extensions.has(type)) return extensions.get(type)
  if (!type || type==='application/octet-stream') return url.pathname.match(/\.(mp4|m4v|mov|webm|ogv)\/?$/i)?.[1].toLowerCase()
}
function rangeInfo(headers) {
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(headers.get('content-range'))
  if (!match) return null
  const [,start,end,total] = match.map(Number)
  if (start>end || end>=total || !number(total)) return null
  return {start,end,total}
}
function validator(headers) {
  const tag = headers.get('etag')
  if (/^"[^"\r\n]{1,250}"$/.test(tag) && !addressInText.test(tag)) return tag
  const modified = headers.get('last-modified')
  return modified && Number.isFinite(Date.parse(modified)) ? new Date(modified).toUTCString() : ''
}
function available(folder) {
  const stats = fs.statfsSync(folder)
  return stats.bavail * stats.bsize
}
function checkSpace(folder, remaining) {
  if (available(folder)<reserve + remaining) throw new DownloadError('Zu wenig Speicherplatz. KinoTix lässt 512 MiB frei.')
}

// The renderer never supplies a URL, a filesystem path or HTTP headers.
// Follow only hops allowed by the actual playback catalog, including after failover.
function downloadNetwork({catalog, network, folder,media,audioLanguage=()=>''}) {
  function seasonPreference(title) {
    const fields=labels(title)
    if(!fields) throw unavailableTrack()
    return {edition:fields.edition,language:normalizedLanguage(audioLanguage() || fields.language)}
  }
  async function open(candidate, method, headers, signal) {
    const {source,url} = candidate
    if (candidate.direct) {
      // Only a URL selected from the registered title and exact local episode.
      const {url:ref,season,episode}=candidate.direct
      const registered=media?.episode(ref,season,episode)
      if(!registered?.sources.some(s=>s.variants.some(v=>v.url===url))) throw new DownloadError('Der Videolink ist nicht mehr in der Mediathek.')
      const current=media.detail(ref)
      checkTitle(candidate.direct.identity,current)
      if(candidate.track && (current.edition && cut(current)!==cut(candidate.track) ||
          !registered.sources.some(s=>s.variants.some(v=>v.url===url && v.height===candidate.height &&
            sameTrack(candidate.track,labels(current,s,v)))))) throw unavailableTrack()
    } else if (!catalog.records().some(row=>row.source===source)) throw new DownloadError('Der Katalog wurde geändert.')
    // Some video hosts hand the actual bytes to a numbered CDN node. Allow
    // this narrow server-side handoff only, never arbitrary third-party URLs.
    const hosts=[...source.mediaHosts]
    const fetcher = async (address,options)=>{
      const response=await network.fetcher(address,{...options,method,headers,download:true})
      if (response.status===416 && headers.Range && headers['If-Range']) {
        await response.body?.cancel().catch(()=>{})
        return network.fetcher(address,{...options,method,headers:{},download:true})
      }
      const next=response.headers.get('location')
      if (approvedHandoff(address,next,response.status)) hosts.push(https(next).hostname)
      return response
    }
    const result = await network.withDnsFallback(
      ()=>request(https(url),fetcher,signal,network.detectBlock,hosts),
      value=>value.issue?.code)
    if (result.issue) throw new DownloadError(result.issue.message)
    return result
  }

  async function measure(candidate, signal) {
    const timeout = AbortSignal.any([signal, AbortSignal.timeout(6000)])
    for (const method of ['HEAD','GET']) {
      if (timeout.aborted) break
      let response
      try {
        const result = await open(candidate,method,method==='GET'?{Range:'bytes=0-0'}:{},timeout)
        response=result.response
        if (!fileType(response,result.target)) continue
        const bytes=response.status===206 ? rangeInfo(response.headers)?.total : number(response.headers.get('content-length'))
        if (bytes) return bytes
      } catch (error) {
        if (timeout.aborted) break
      } finally { await response?.body?.cancel().catch(()=>{}) }
    }
    return 0
  }

  async function options(item, signal, previous) {
    const {url,season,episode}=item
    const direct=media && /^media:[a-f0-9]{64}$/.test(url) ? {url,season,episode}:null
    const {title,episode:resolved}=direct ? {title:media.detail(url),episode:media.episode(url,season,episode)}:
      await catalog.playback(url,season,episode,item)
    signal.throwIfAborted()
    checkTitle(previous,title)
    if(direct) direct.identity={title:title.title,imdb:title.imdb,year:title.year,
      isSeries:title.isSeries,identityConflict:title.identityConflict}
    const id=!direct && (title.playbackCatalogId || decodeTitle(url).id)
    const source=direct?null:catalog.records().find(row=>row.id===id)?.source
    if (!direct && !source) throw new DownloadError('Dieser Katalog ist nicht verfügbar.')
    // On retry the stored selection takes precedence over today's device
    // preference. Filter before measuring, including the one-byte GET probe.
    const saved=previous?.track,preference=previous?.preference
    const sources=(resolved?.sources || []).map(s=>saved || preference?.edition ?
      {...s,variants:s.variants.filter(v=>{
        const current=labels(title,s,v)
        return saved?sameTrack(saved,current):current && cut(current)===cut(preference)
      })} : s)
    const rows=eligibleTracks(title,{sources},saved?saved.language:preference?.language ?? audioLanguage())
    if (!rows.length) throw unavailableTrack()
    const seen=new Set(), files=[]
    for (const row of rows) {
      const entry=sources[row.source],variant=entry.variants[row.quality]
      if(seen.has(variant.url) || !variant.url.startsWith('https://')) continue
      const address=https(variant.url)
      if (/\.(?:m3u8|mpd)$/i.test(address.pathname) || (source && !source.mediaHosts.includes(address.hostname))) continue
      const track=labels(title,entry,variant)
      if(!track) continue
      seen.add(variant.url)
      const resource=createHash('sha256').update(variant.url).digest('hex')
      files.push({source:source || {mediaHosts:[address.hostname]},direct,url:variant.url,height:variant.height,track,resource})
      if (files.length===12) break
    }
    if (!files.length) throw new DownloadError('Keine herunterladbare Videodatei gefunden.')
    // A small bounded pool keeps a season from opening dozens of connections at once.
    const todo=[...files]
    async function probe() {
      while (todo.length) {
        const file=todo.shift()
        file.bytes=await measure(file,signal)
        signal.throwIfAborted()
      }
    }
    await Promise.all([probe(),probe(),probe()])
    // Rank measured sizes first. If no sizes are known, prefer the lowest
    // advertised resolution. An unlabeled stream is a last resort.
    files.sort((a,b)=>a.bytes && b.bytes ? a.bytes-b.bytes || b.height-a.height :
      b.bytes-a.bytes || (a.height || Infinity)-(b.height || Infinity))
    return {title,files}
  }

  async function transfer(file, job, part, signal, update) {
    const slow = new AbortController()
    const limit=AbortSignal.any([signal,slow.signal])
    const timer=setTimeout(()=>slow.abort(),30000)
    let response
    try {
      const local=fs.lstatSync(part,{throwIfNoEntry:false})
      // Validators are scoped to one resource. Two sources may legitimately
      // return the same ETag for different video bytes.
      let offset=job.validator && job.resource===file.resource && job.height===file.height && job.bytes<job.total &&
        local?.isFile() && local.size===job.bytes && local.nlink===1 ? job.bytes : 0
      let result=await open(file,'GET',offset ? {Range:'bytes='+offset+'-', 'If-Range':job.validator} : {},limit)
      response=result.response
      let partial=rangeInfo(response.headers)
      if (offset && response.status===206 && (partial?.start!==offset || partial.total!==job.total ||
          validator(response.headers)!==job.validator)) {
        await response.body?.cancel()
        result=await open(file,'GET',{},limit)
        response=result.response
        partial=rangeInfo(response.headers)
        offset=0
      }
      if (response.status===200) offset=0
      const length=number(response.headers.get('content-length'))
      const ext=fileType(response,result.target)
      if (!ext || !response.body || ![200,206].includes(response.status) ||
          (response.status===206 && (partial?.start!==offset || partial.end!==partial.total-1 ||
            (length && length!==partial.total-offset)))) {
        throw new DownloadError('Die Quelle liefert keine vollständige Videodatei.')
      }
      const total=response.status===206 ? partial.total : (length || file.bytes)
      if (total && file.bytes && total!==file.bytes) throw new DownloadError('Die Dateigröße hat sich geändert. Bitte versuche es erneut.')
      if (job.tripLimit && total>job.tripLimit) throw new DownloadError('Die Datei überschreitet das Reisebudget. Stelle das Paket erneut zusammen.')
      checkSpace(folder,Math.max(0,total-(local?.isFile() ? local.size : 0)))
      limit.throwIfAborted()
      if (!offset) fs.rmSync(part,{force:true})
      Object.assign(job,{height:file.height,total,bytes:offset,ext,validator:validator(response.headers),
        resource:file.resource,track:file.track})
      update(true)
      let checkedAt=offset, budget=available(folder)-reserve
      const flags=offset ? fs.constants.O_WRONLY | fs.constants.O_APPEND | fs.constants.O_NOFOLLOW : 'wx'
      const write=fs.createWriteStream(part,{flags,mode:0o600})
      await pipeline(response.body,async function* (stream) {
        for await (const chunk of stream) {
          timer.refresh()
          const next=job.bytes+chunk.byteLength
          if(job.tripLimit && next>job.tripLimit) throw new DownloadError('Die Datei ist größer als im Reisepaket vorgesehen.')
          if (total && next>total) throw new DownloadError('Die Datei ist größer als angekündigt.')
          if (next-checkedAt>=8*1024*1024) {
            // This block and buffered writes are not necessarily on disk yet.
            checkedAt=fs.statSync(part,{throwIfNoEntry:false})?.size || 0
            budget=available(folder)-reserve
          }
          if (Math.max(next,total)-checkedAt>budget) throw new DownloadError('Zu wenig Speicherplatz. KinoTix lässt 512 MiB frei.')
          job.bytes=next
          yield chunk
          update(false)
        }
      },write,{signal:limit})
      if (!job.bytes || (total && job.bytes!==total) || fs.statSync(part).size!==job.bytes) {
        throw new DownloadError('Die Datei ist unvollständig. Bitte setze den Download fort.')
      }
      job.total=job.bytes
    } finally {
      clearTimeout(timer)
      await response?.body?.cancel().catch(()=>{})
    }
  }
  return {options,transfer,seasonPreference}
}

module.exports={downloadNetwork,DownloadError,safeMessage,available,reserve}
