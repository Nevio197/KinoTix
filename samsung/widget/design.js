(() => {
  'use strict'

  // Small quantized palette. Limit the foreground and surface independently
  // so the darkest and brightest covers both preserve the focus ring.
  function sample(image) {
    const canvas = document.createElement('canvas')
    canvas.width = canvas.height = 24
    const ctx = canvas.getContext('2d', {willReadFrequently:true})
    ctx.drawImage(image, 0, 0, 24, 24)
    const pixels = ctx.getImageData(0, 0, 24, 24).data
    const groups = new Map()
    for (let i = 0; i < pixels.length; i += 4) {
      const r = pixels[i], g = pixels[i+1], b = pixels[i+2]
      const light = .22 * r + .71 * g + .07 * b
      if (pixels[i+3] < 200 || light < 18 || light > 242) continue
      const chroma = Math.max(r,g,b) - Math.min(r,g,b)
      const key = (r >> 5) << 6 | (g >> 5) << 3 | b >> 5
      const bucket = groups.get(key) || {count:0, score:0, rgb:[0,0,0]}
      bucket.score += .2 + chroma / 100
      bucket.count++
      bucket.rgb[0] += r
      bucket.rgb[1] += g
      bucket.rgb[2] += b
      groups.set(key, bucket)
    }
    const best = [...groups.values()].sort((a,b) => b.score - a.score)[0]
    if (!best) return null
    const color = best.rgb.map(channel => channel / best.count)
    const rgb = values => 'rgb(' + values.map(Math.round).join(',') + ')'
    return {
      accent:rgb(color.map(value => 176 + value * .3)),
      surface:rgb(color.map(value => 18 + value * .19))
    }
  }

  function create({nativePoster, allowPreviews, trailers}) {
    const colors = new Map()
    let current
    async function readTrailer(url, first, last, signal) {
      if (!KinoTrailerStream.allowed(url)) throw Error()
      const reply = await KinoTransport.request(url, {allowedHosts:[new URL(url).hostname],signal,
        priority:'playback',redirect:'error',maxBytes:last-first+1,responseType:'bytes',
        headers:{Range:'bytes='+first+'-'+last}})
      if (reply.status!==206) throw Error()
      return reply.body
    }
    const apply = (hero, palette) => {
      if (!palette || !hero.isConnected) return
      hero.style.setProperty('--wash', palette.surface)
      hero.style.setProperty('--accent', palette.accent)
      hero.classList.add('tinted')
    }

    async function tint(hero, title) {
      const image = hero.querySelector('.poster img')
      if (!image) return
      const key = image.src
      if (colors.has(key)) { apply(hero, colors.get(key)); return }
      try {
        await image.decode()
      } catch { /* Use the same HTTPS fallback as covers. */ }
      if (!hero.isConnected) return
      let palette
      try { palette = sample(image) }
      catch {
        const candidate = await nativePoster(key)
        if (!hero.isConnected || !candidate) return
        const local = new Image()
        local.src = candidate
        try { await local.decode(); palette = sample(local) } catch { return }
      }
      if (palette && hero.isConnected && title.poster === key) {
        if (colors.size >= 96) colors.delete(colors.keys().next().value)
        colors.set(key, palette)
        apply(hero, palette)
      }
    }

    function stop(owner) {
      const preview = current
      if (!preview || owner && preview.owner !== owner) return
      current = null
      clearTimeout(preview.timer)
      clearTimeout(preview.prepare)
      clearTimeout(preview.deadline)
      preview.request.abort()
      preview.stream?.()
      if (preview.explicit) preview.owner.setAttribute('aria-pressed', 'false')
      preview.video?.pause()
      preview.video?.removeAttribute('src')
      preview.video?.load()
      preview.panel?.remove()
    }

    function position() {
      if (!current) return
      const {anchor, owner, panel} = current
      if (!owner.isConnected || !anchor.isConnected || document.hidden) { stop(); return }
      const box = anchor.getBoundingClientRect()
      const rail = anchor.closest('.rail')?.getBoundingClientRect()
      const top = document.querySelector('#chrome')?.getBoundingClientRect().bottom || 0
      const visibleWidth = Math.min(window.innerWidth, box.right, rail?.right ?? Infinity) -
        Math.max(0, box.left, rail?.left ?? 0)
      const visibleHeight = Math.min(window.innerHeight, box.bottom) - Math.max(top, box.top)
      if (visibleWidth < box.width * .6 || visibleHeight < box.height * .5 || !box.width || !box.height) {
        stop()
        return
      }
      if (!panel) return
      const width = Math.min(window.innerWidth * .34, (window.innerHeight - top - 40) * 16/9)
      const left = Math.max(22, Math.min(window.innerWidth - width - 22, box.left + (box.width - width)/2))
      const y = Math.max(top + 13, Math.min(window.innerHeight - width * 9/16 - 30, box.top + (box.height - width * 9/16)/2))
      Object.assign(panel.style, {left:left + 'px', top:y + 'px', width:width + 'px'})
    }

    async function load(preview) {
      if (current !== preview || !allowPreviews(preview.explicit)) { stop(preview.owner); return }
      position()
      if (current !== preview) return
      let options = []
      try { options = await (preview.options || trailers(preview.title, preview.request.signal)) }
      catch { /* A missing preview is a normal catalog condition. */ }
      if (current !== preview) return
      const candidates = options.filter(item => item.kind === 'trailer' && item.titleID === preview.title.url &&
        KinoFormats.accountVideoURL(item.url)).slice(0, 3)
      function next() {
        if (current !== preview) return
        clearTimeout(preview.deadline)
        if (preview.video) {
          preview.stream?.()
          preview.stream = null
          preview.video.pause()
          preview.video.removeAttribute('src')
          preview.video.load()
          preview.panel?.remove()
        }
        const item = candidates.shift()
        if (!item || !allowPreviews(preview.explicit)) { stop(); return }
        const panel = preview.panel = document.createElement('aside')
        panel.className = 'trailer-panel'
        panel.setAttribute('aria-hidden', 'true')
        panel.hidden = true
        const video = preview.video = document.createElement('video')
        video.muted = video.defaultMuted = true
        video.playsInline = true
        video.preload = 'metadata'
        video.disablePictureInPicture = true
        const badge = document.createElement('span')
        badge.textContent = 'Trailer' + (item.language === 'de' ? ' · Deutsch' : '') + ' · Stumm'
        panel.append(video, badge)
        document.body.append(panel)
        const active = () => current === preview && preview.video === video
        const fail = () => { if (active()) next() }
        preview.deadline = setTimeout(fail, 12500)
        video.addEventListener('loadedmetadata', () => {
          if (!active()) return
          if (!Number.isFinite(video.duration) || video.duration < 3 || video.duration > 360 ||
              item.duration && Math.abs(video.duration - item.duration) > 5 ||
              preview.title.runtime && video.duration >= preview.title.runtime * 60) { fail(); return }
          void video.play().catch(fail)
        }, {once:true})
        video.addEventListener('playing', () => {
          if (!active()) return
          clearTimeout(preview.deadline)
          position()
          if (active()) panel.hidden = false
        }, {once:true})
        video.addEventListener('ended', () => { if (active()) stop() }, {once:true})
        video.addEventListener('error', fail, {once:true})
        if (item.source === 'VIDEOBUSTER') {
          preview.stream = window.KinoTrailerStream?.start({video,url:item.url,
            read:readTrailer,signal:preview.request.signal,fail})
        }
        if (!preview.stream) video.src = item.url
      }
      next()
    }

    function schedule(owner, title, explicit = false, anchor = owner) {
      if (current?.owner === owner) { if (explicit) stop(); return }
      stop()
      if (!allowPreviews(explicit)) return
      const preview = current = {owner, title, explicit, anchor, request:new AbortController()}
      if (explicit) owner.setAttribute('aria-pressed', 'true')
      if (!explicit && KinoTVGuide.hasTrailer(title)) {
        // Warm only the metadata for an already identified preview. The
        // video and its media requests still wait for the full dwell time.
        preview.prepare = setTimeout(() => {
          if (current === preview) preview.options = trailers(title,preview.request.signal).catch(()=>[])
        },700)
      }
      preview.timer = setTimeout(() => { void load(preview) }, explicit ? 0 : 1950)
    }

    function bind(owner, title) {
      const run = () => schedule(owner, title, false, owner.querySelector('.poster') || owner)
      owner.addEventListener('focus', run)
      owner.addEventListener('blur', () => stop(owner))
      owner.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse') run() })
      owner.addEventListener('pointerleave', () => stop(owner))
    }

    window.addEventListener('scroll', position, {capture:true, passive:true})
    window.addEventListener('resize', position)
    window.addEventListener('pagehide', () => stop())
    window.addEventListener('blur', () => stop())
    document.addEventListener('visibilitychange', () => { if (document.hidden) stop() })
    document.addEventListener('focusin', event => { if (current && event.target !== current.owner) stop() }, true)
    return {tint, stop, bind, schedule, clear() { stop(); colors.clear() }}
  }

  window.KinoTVDesign = {create}
})()
