/* A verified public trailer can have its sample index at the very end of the
 * MP4 file. Feed that index, followed by the original video samples, to MSE.
 * Do not retain responses, create files, or request any private catalog URL.
 */
(() => {
  'use strict'
  const allowed = value => /^https:\/\/vod-cache-\d+\.cdnflix\.de\/clips\/[A-Za-z0-9_-]+\/public\/[A-Za-z0-9_/-]+\.mp4$/.test(value)
  const maxBytes = 96 * 1024 * 1024
  const block = 384 * 1024

  function start({video,url,signal,read,fail}) {
    if (signal.aborted || !allowed(url) || !window.MediaSource?.isTypeSupported ||
        !window.KinoMP4?.createFile || typeof read !== 'function') return null
    const source = new MediaSource()
    const local = URL.createObjectURL(source)
    const mp4 = KinoMP4.createFile(true)
    const queued = []
    const visited = new Set()
    const request = new AbortController()
    let sb, ended = false, stopped = false, busy = false, next = 0, total = 0, clock, frames = 0
    function close() {
      if (stopped) return
      stopped = true
      request.abort()
      signal.removeEventListener('abort',close)
      clearTimeout(clock)
      queued.length = 0
      mp4.stop()
      URL.revokeObjectURL(local)
    }
    function error() {
      if (stopped) return
      close()
      fail()
    }
    function append() {
      if (!sb || stopped || sb.updating || source.readyState !== 'open') return
      try {
        if (sb.buffered.length && video.currentTime - sb.buffered.start(0) > 45) {
          sb.remove(0,video.currentTime-12)
        } else if (queued.length) {
          sb.appendBuffer(queued.shift())
        } else if (ended) {
          source.endOfStream()
        }
      } catch { error() }
    }
    mp4.onError = error
    mp4.onReady = info => {
      if (stopped) return
      const list = info.tracks.filter(t=>t.type==='video')
      const track = list[0]
      const duration = track?.duration / track?.timescale
      if (sb || list.length!==1 || !/^avc[13]\.[A-Fa-f0-9]{6}$/.test(track?.codec) ||
          !(duration>=3 && duration<=360) || !(track.nb_samples>0 && track.nb_samples<=30000)) {
        error()
        return
      }
      const type = 'video/mp4; codecs="'+track.codec+'"'
      if (!MediaSource.isTypeSupported(type)) {error();return}
      sb = source.addSourceBuffer(type)
      sb.addEventListener('error',error,{signal:request.signal})
      sb.addEventListener('updateend',append,{signal:request.signal})
      source.duration = duration
      // Previews are silent. Only the original H.264 video track is needed.
      mp4.setSegmentOptions(track.id,null,{nbSamples:12,rapAlignement:false})
      queued.push(mp4.initializeSegmentation().buffer)
      append()
      mp4.start()
    }
    mp4.onSegment = (id,_,buffer,number,last) => {
      if (stopped) return
      if (!sb || !buffer?.byteLength || number<=frames || queued.length>220) {error();return}
      frames = number
      mp4.releaseUsedSamples(id,number)
      queued.push(buffer)
      ended = Boolean(last)
      append()
    }
    async function fetchNext() {
      if (busy || ended || stopped || source.readyState!=='open') return
      busy = true
      try {
        if (queued.length>12 || video.buffered.length && video.buffered.end(video.buffered.length-1)-video.currentTime>12) return
        if (!Number.isSafeInteger(next) || next<0 || next>=maxBytes || visited.has(next) || visited.size>480) {error();return}
        const offset = next
        visited.add(offset)
        const size = !offset ? 64*1024 : block
        const data = await read(url,offset,offset+size-1,request.signal)
        if (stopped) return
        if (!(data instanceof Uint8Array) || !data.byteLength || data.byteLength>size ||
            (total+=data.byteLength)>maxBytes || !sb && total>2*1024*1024) {error();return}
        const bytes = data.byteOffset===0 && data.byteLength===data.buffer.byteLength ?
          data.buffer : data.slice().buffer
        bytes.fileStart = offset
        next = mp4.appendBuffer(bytes)
        if (sb && !ended && next===offset) mp4.flush()
      } catch { error() }
      finally {
        busy = false
        if (!ended && !stopped) clock = setTimeout(fetchNext,
          queued.length>12 || video.buffered.length && video.buffered.end(video.buffered.length-1)-video.currentTime>12 ? 400 : 0)
      }
    }
    signal.addEventListener('abort',close,{once:true})
    source.addEventListener('sourceopen',fetchNext,{once:true,signal:request.signal})
    video.preload = 'auto'
    video.src = local
    return close
  }
  window.KinoTrailerStream = {start,allowed}
})()
