(() => {
  'use strict'

  const adaptive = row => row?.adaptive || /\.(?:m3u8|mpd)(?:$|[?#])/i.test(row?.url || '')
  const includes = (row,code) => !code || row?.language === code || row?.languages?.includes(code)
  const sameEdition = (left,right) => KinoCore.norm(left?.edition) === KinoCore.norm(right?.edition)
  const compatible = (left,right) => includes(right,left?.language) && (!left?.edition || sameEdition(left,right))
  const sameLanguages = (a,b) => (a?.languages || []).every(code => includes(b,code))
  const sameCut = (left,right) => left.source === right.source && left.group === right.group &&
    left.language === right.language && sameLanguages(left,right) && sameLanguages(right,left) &&
    sameEdition(left,right) && !adaptive(left) && !adaptive(right)
  const factor = (height) => height >= 2160 ? 20 : height >= 1440 ? 12 : height >= 1080 ? 6 :
    height >= 720 ? 3 : height >= 480 ? 1.5 : .7

  // No URL, path, query or account token leaves the playback session. The local
  // history key is an opaque digest of catalog, player host and source slot.
  async function sourceIDs(episode, title) {
    const rows = (episode.sources || []).slice(0,6)
    if (!episode.catalogId) return []
    return Promise.all(rows.map((address,slot) => {
      let host
      try { host = new URL(address).hostname } catch { return null }
      return KinoFormats.sha256([episode.catalogId,host,slot,title.language || '',title.edition || ''].join('|'))
    }))
  }

  function buffer(video) {
    const time = video.currentTime, ranges = video.buffered
    if (ranges) for (let n = ranges.length - 1; n >= 0; n--) {
      if (ranges.start(n) <= time + .05 && ranges.end(n) >= time) return ranges.end(n) - time
    }
    return video.native ? NaN : 0
  }

  function bandwidth(video, variant, previous, now) {
    const end = buffer(video) + video.currentTime
    if (video.native) {
      const current = video.bandwidth?.()
      if (Number.isFinite(current) && current > 0) return current/1000000
    }
    // When Resource Timing is available, prefer the actual transferred size.
    const transfer = performance.getEntriesByName?.(variant.url,'resource')?.at(-1)
    if (transfer?.transferSize > 65536 && transfer.responseEnd - transfer.responseStart > 40) {
      return transfer.transferSize * .008 / (transfer.responseEnd - transfer.responseStart)
    }
    // Cross-origin players often omit byte timing. Use growth of continuously
    // buffered media and the advertised bitrate, then the OS network estimate.
    if (previous.end > 0 && now - previous.at >= 600 && !video.seeking) {
      const delta = end - previous.end
      if (delta > 0 && delta < 30) {
        const rate = variant.bitrate > 0 ? variant.bitrate / 1000000 : factor(variant.height)
        const estimate = rate * delta / ((now - previous.at)/1000)
        previous.mbps = previous.mbps ? previous.mbps * .65 + estimate * .35 : estimate
      }
    }
    Object.assign(previous, {end,at:now})
    return previous.mbps || Number(navigator.connection?.downlink) || 0
  }

  function create({session, features, swap}) {
    const {video, episode, title} = session
    const signal = session.requests.signal
    const start = performance.now()
    const failed = new Set()
    const rejected = new Set()
    let keys = [], current, last, switches = [], choosing = false
    let measured = {}, heldUntil = 0, validating
    const online = () => navigator.onLine !== false
    const id = source => keys[source]
    const saved = source => id(source) ? features.score(id(source)) : {}
    const remember = (source, change) => {
      if (!id(source) || signal.aborted || !online()) return
      const stats = saved(source)
      const weight = Math.pow(.5, Math.max(0, Date.now() - (stats.updated || Date.now())) / (14*86400000))
      for (const field of ['failures','success','stalls','wait','startMs']) stats[field] = Number(stats[field] || 0) * weight
      change(stats)
      stats.updated = Date.now()
      features.score(id(source),stats)
    }

    const priority = source => {
      const stat = saved(source)
      if (!stat.updated) return 0
      return KinoCore.sourceScore(stat)
    }
    async function prepare() {
      try { keys = await sourceIDs(episode,title) } catch { keys = [] }
      if (keys.length < 2 || signal.aborted) return
      const ranking = keys.map((_,index) => ({index,score:priority(index),when:saved(index).updated || 0}))
      if (ranking.every(row => !row.when)) return
      ranking.sort((a,b)=>b.score-a.score || a.index-b.index)
      const oldest = ranking.slice().sort((a,b)=>a.when-b.when)[0]
      // Give a new or long-idle source another opportunity occasionally.
      if ((!oldest.when || Date.now()-oldest.when>7*86400000) && Math.random()<.12) return oldest.index
      return ranking[0].index
    }

    function first(variants, preferred) {
      const cuts = variants.filter(row=>!title.edition || sameEdition(title,row))
      const versions = cuts.length ? cuts : variants
      const matching = versions.filter(row=>includes(row,session.preferredAudio || title.language))
      const rows = matching.length ? matching : versions
      if (preferred != null) {
        const explicit = rows.find(variant=>variant.source===preferred)
        if (explicit) return explicit
      }
      return rows.slice().sort((a,b) => priority(b.source)-priority(a.source) || b.height-a.height || a.source-b.source)[0]
    }

    function initial(variants, current = session.selected) {
      if (!current || adaptive(current)) return current || variants[0]
      const measured = variants.filter(variant => variant.height > 0 && sameCut(current, variant))
      const downlink = Number(navigator.connection?.downlink)
      const target = navigator.connection?.saveData ? 480 : !downlink || downlink >= 25 ? Infinity :
        downlink >= 10 ? 1080 : downlink >= 5 ? 720 : 480
      return measured.find(variant => variant.height <= target) || measured.at(-1) || current
    }

    function noteFailure(source, definite = false) {
      if (source == null || !online()) return
      if (!definite) { failed.add(source); return }
      remember(source, stats => { stats.failures = Math.min(12,stats.failures+1) })
    }
    function failure() {
      if (!current || current.failed || signal.aborted) return
      current.failed = true
      rejected.add(current.variant.url)
      // Penalize an isolated decoding error, or a network failure only after a
      // different source works. A dropped local connection is not a provider fault.
      noteFailure(current.variant.source, [3,4].includes(video.error?.code))
    }
    function play() {
      if (!current || signal.aborted) return
      const time = performance.now()
      if (!current.firstFrame) {
        current.firstFrame = time
        current.successAt = time
        current.stable = time
        remember(current.variant.source, stats => {
          const startup = Math.min(15000,Math.max(0,time-current.requested))
          stats.startMs = stats.startMs ? stats.startMs*.7 + startup*.3 : startup
          stats.height = current.variant.height || video.videoHeight || 0
        })
        for (const source of failed) if (source !== current.variant.source) noteFailure(source,true)
        failed.clear()
      }
      if (current.stalled) {
        const wait = Math.max(0,(time-current.stalled)/1000)
        if (wait >= .7 && online()) {
          remember(current.variant.source, stats => {
            stats.stalls = Math.min(8,stats.stalls+1)
            stats.wait = Math.min(90,stats.wait+wait)
          })
        }
        current.stalled = null
        current.stable = time
      }
    }
    function wait() {
      if (!current?.firstFrame || !online() || video.seeking || session.seeking() || !session.playing ||
          performance.now()<heldUntil || video.paused) return
      current.stalled ||= performance.now()
    }
    function seek() {
      measured = {}
      heldUntil = performance.now()+2800
      if (current) { current.stalled = null; current.stable = heldUntil }
    }
    function use(variant) {
      const now = performance.now()
      const previous = current
      current = {variant, requested:previous ? now : start, entered:now, stable:now, played:0, stalled:null, failed:false}
      measured = {}
      heldUntil = now + 1250
      if (previous?.variant.source !== variant.source) switches = []
      if (previous?.variant.source !== variant.source && !choosing) validating = null
    }
    function activeTrack(kind) {
      try { return window.KinoTracks?.tracks(video,kind).find(row=>row.active)?.lang }
      catch { return '' }
    }
    function retains(kind,language) {
      if (!language) return true
      let available
      try { available = window.KinoTracks?.tracks(video,kind).filter(row=>row.lang) } catch { return true }
      // Some Tizen streams announce tracks only after loadedmetadata. A
      // positive contradiction is actionable, a missing list is not proof.
      return !available?.length || available.some(row=>row.lang === language)
    }
    function validate() {
      if (!validating) return true
      const {variant,duration,paused,audio,text} = validating
      validating = null
      if (Number.isFinite(video.duration) && Math.abs(video.duration-duration) <= Math.min(2, Math.max(.5,duration*.001)) &&
          retains('audio',audio) && retains('text',text)) return true
      rejected.add(current.variant.url)
      swap(variant,!paused)
      return false
    }
    function change(next) {
      if (!current || current.variant.url === next.url || !session.ready || choosing || !sameCut(current.variant,next)) return
      const duration = video.duration
      if (!Number.isFinite(duration) || duration <= 0) return
      const now = performance.now()
      switches = switches.filter(stamp => now-stamp < 120000)
      if (switches.length >= 3) return
      switches.push(now)
      validating = {duration, variant:current.variant, paused:!session.playing,
        audio:activeTrack('audio'),text:activeTrack('text')}
      choosing = true
      try { swap(next, session.playing) } finally { choosing = false }
    }

    function evaluate() {
      if (!current || signal.aborted || signal !== session.requests.signal || !session.ready || session.finished ||
          document.hidden || session.seeking() || video.seeking || !session.playing || !online()) return
      const now = performance.now()
      if (now < heldUntil) return
      if (current.firstFrame && !video.paused && !current.stalled && last) {
        current.played += Math.max(0,Math.min(1,(now-last)/1000))
        if (current.played >= 10 && !current.credited) {
          current.credited = true
          remember(current.variant.source, stats => {
            stats.success = Math.min(24,stats.success+1)
            stats.failures *= .8
            stats.stalls *= .82
            stats.wait *= .82
          })
        }
      }
      last = now
      const selected = current.variant
      if (session.qualityMode !== 'auto' || adaptive(selected) || !selected.height || !current.firstFrame || video.paused) return
      const variants = session.variants.filter(row => row.height && sameCut(row,selected) && !rejected.has(row.url))
      const heights = variants.map(row => row.height)
      if (new Set(heights).size !== heights.length || variants.length < 2) return
      const stall = current.stalled && (now-current.stalled>=1000)
      const remaining = Number(video.duration)-Number(video.currentTime)
      if (remaining<8) return
      const bufferSeconds = stall ? 0 : buffer(video)
      const mbps = bandwidth(video, selected, measured, now)
      const level = KinoCore.quality({levels:heights,current:selected.height,buffer:bufferSeconds,mbps,
        stalls:stall ? 1 : 0,stable:current.stalled ? 0 : Math.max(0,(now-current.stable)/1000),since:(now-current.entered)/1000})
      const next = variants.find(item => item.height === level)
      if (next && next !== selected && !(navigator.connection?.saveData && level > selected.height)) change(next)
    }
    const timer = setInterval(evaluate, 750)
    signal.addEventListener('abort',()=>clearInterval(timer),{once:true})
    video.addEventListener('playing',play,{signal})
    video.addEventListener('waiting',wait,{signal})
    video.addEventListener('seeking',seek,{signal})
    video.addEventListener('pause',seek,{signal})
    return {prepare, first, initial, failure, noteFailure, use, validate, seek,
      rejected:row=>rejected.has(row.url), clear:()=>{rejected.clear();validating=null;switches=[]}}
  }

  window.KinoAdaptive = {create, adaptive, compatible, sameCut, buffer}
})()
