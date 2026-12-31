const {quality,norm}=require('./kino-core.js')
const {fallbackVariant}=require('./playback-controls.cjs')
const normalizedLanguage=value=>{
  const code=norm(String(value||'').split(/[-_,/ ]/)[0])
  if(['german','ger','deu','deutsch','de'].includes(code))return 'de'
  if(['english','englisch','eng','en'].includes(code))return 'en'
  if(['french','franzosisch','francais','fra','fre','fr'].includes(code))return 'fr'
  if(['spanish','spanisch','espanol','spa','es'].includes(code))return 'es'
  if(['italian','italienisch','italiano','ita','it'].includes(code))return 'it'
  return code
}
function audioLanguages(value) {
  const fields=(Array.isArray(value)?value:[value]).flatMap(v=>String(v||'').split(/[,;/+|&]+|\s+(?:und|and)\s+/i))
  return [...new Set(fields.map(v=>normalizedLanguage(v.trim())).filter(Boolean))].sort()
}
function track(title,source,variant) {
  return {
    edition:norm(variant?.edition || source.edition || title.edition),
    language:audioLanguages(variant?.language || source.language || title.language).join(','),
  }
}
// Select the cut and language before comparing transfer size, reliability
// or resolution. A smaller file in another cut is not an alternative.
function eligibleTracks(title,episode,language,fixedQuality) {
  const expected=norm(title.edition)
  const preferred=normalizedLanguage(language || title.language)
  const rows=[]
  for(const [source,row] of (episode?.sources || []).entries()) {
    for(const [quality,variant] of (row.variants || []).entries()) {
      if(Number.isInteger(fixedQuality) && fixedQuality!==quality) continue
      const effective=track(title,row,variant),explicit=track({},row,variant)
      if(expected && effective.edition!==expected) continue
      const languageRank=!preferred?0:explicit.language.split(',').includes(preferred)?3:
        effective.language.split(',').includes(preferred)?2:!effective.language?1:0
      rows.push({source,quality,...effective,languageRank,confirmedCut:Number(!!explicit.edition)})
    }
  }
  rows.sort((a,b)=>b.languageRank-a.languageRank || (expected?b.confirmedCut-a.confirmedCut:0))
  const first=rows[0]
  return rows.filter(r=>r.edition===first.edition && r.language===first.language &&
    r.languageRank===first.languageRank && r.confirmedCut===first.confirmedCut)
}
function compatible(title,a,av,b,bv) {
  if(!a || !b || !av || !bv)return false
  const x=track(title,a,av),y=track(title,b,bv)
  return x.edition===y.edition && x.language===y.language
}
function sameLength(previous,current) {
  if (!Number.isFinite(previous) || previous<=0) return true
  return Number.isFinite(current) && Math.abs(current-previous)<=Math.max(.75,Math.min(3,previous*.002))
}
// An audio-only MP4 can report HAVE_ENOUGH_DATA and the exact film duration.
// In a room wait for evidence of an actual picture. HLS may expose its audio
// before the first video segment. Keep the existing load timeout for that case.
function roomPicture(info,value,now,timeout) {
  if (!info.request.together || info.resumed) return 'unchecked'
  if (value.videoWidth>0 && value.videoHeight>0) return 'picture'
  if (now-info.stalledAt>timeout) return 'missing'
  // Only a local file with a complete track table gets a short grace period.
  // Never apply the local deadline while data is missing or during a seek.
  if (info.mediaURL.startsWith('file:') && value.readyState>=2 && !value.seeking &&
      now-info.picturePendingSince>=1000) return 'missing'
  return 'waiting'
}
function isPlaylist(variant) {
  if(variant?.hls===true) return true
  try {return /\.m3u8$/i.test(new URL(variant.url).pathname)} catch {return false}
}
function fixedHeight(info) {
  if (info.request.auto!==false) return null
  return info.request.adaptiveHeight>0 ? info.request.adaptiveHeight :
    info.episode.sources[info.selection.source].variants[info.selection.quality].height
}
function fitsHeight(variant,height) {
  // For a master playlist the available levels are checked against the manifest
  // in hls-player before starting playback. A missing level rolls the change back.
  return height==null || variant.height===height || height>0 && isPlaylist(variant)
}
function remainingOption(info) {
  const {sources}=info.episode
  const source=sources[info.selection.source],original=source.variants[info.selection.quality]
  const fixed=fixedHeight(info)
  const blocked=new Set(info.attempted)
  for(const row of sources) for(const variant of row.variants) {
    if(info.request.manualSource && row!==source || !fitsHeight(variant,fixed) ||
       !compatible(info.title,source,original,row,variant)) blocked.add(variant.url)
  }
  return fallbackVariant(sources,info.selection,blocked)
}
function watchLink(info,v,now) {
  // Estimate usable throughput by measuring how quickly the buffered media
  // window grows, scaled by the measured compressed bitrate of this file.
  const metrics=info.network ||= {stable:0,stallCount:0,previous:null}
  const prior=metrics.previous
  metrics.previous={now,time:v.time,buffer:v.buffer,bytes:v.decodedBytes}
  if(!prior || !Number.isFinite(v.buffer) || v.seeking || v.paused || v.ended || v.error || v.adaptive) {
    if(v.seeking) metrics.stable=0
    return
  }
  const elapsed=(now-prior.now)/1000,played=v.time-prior.time
  if(elapsed<=0 || elapsed>4 || Math.abs(played-elapsed)>Math.max(elapsed,.6)) {
    metrics.stable=0
    return
  }
  const source=info.episode.sources[info.selection.source]
  const selected=source.variants[info.selection.quality]
  const delta=v.decodedBytes-prior.bytes
  if (played>.015 && delta>0 && delta<120000000) {
    const rate=delta*8e-6/played
    if(rate<120)metrics.bitrate=metrics.bitrate ? metrics.bitrate*.8+rate*.2:rate
  }
  const arriving=Math.max(0,played+v.buffer-prior.buffer)
  // The range endpoint and playback time are rounded independently. With
  // ample media cached, sub-millisecond changes mean no measurable transfer.
  if(metrics.bitrate && (arriving>.001 || v.buffer<8) && v.buffer+v.time<v.duration-.3) {
    const mbps=metrics.bitrate*arriving/elapsed
    const weight=arriving>elapsed*3?.25:.12
    metrics.mbps=metrics.mbps==null?mbps:(1-weight)*metrics.mbps+weight*mbps
  }
  if(v.readyState<3 || played<.01) {
    metrics.stable=0
    metrics.stalled??=now
    if(now-metrics.stalled>=750 && !metrics.counted) {
      metrics.stallCount++
      metrics.counted=true
    }
  } else {
    metrics.stable+=elapsed
    if(metrics.stable>25)metrics.stallCount=0
    metrics.stalled=null;metrics.counted=false
  }
  if(info.request.auto===false || info.title.offline || info.mediaURL.startsWith('file:') ||
      v.duration-v.time<=6 || v.buffer>=v.duration-v.time-.4 || !selected.height) return
  const options=source.variants.filter(row=>!info.attempted.has(row.url) && compatible(info.title,source,selected,source,row))
  const height=quality({levels:options.map(v=>v.height),current:selected.height,
    buffer:v.buffer,mbps:metrics.mbps,stalls:metrics.stallCount,stable:metrics.stable,since:(now-info.mounted)/1000})
  if(height>selected.height && now<(info.request.retryHigherAt||0)) return
  if(height!==selected.height) return source.variants.findIndex(v=>v.height===height && options.includes(v))
}
module.exports={normalizedLanguage,audioLanguages,eligibleTracks,compatible,sameLength,roomPicture,track,remainingOption,watchLink,isPlaylist,fixedHeight,fitsHeight}
