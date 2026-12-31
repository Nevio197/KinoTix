(() => {
  'use strict'

  // Keep the standard HTML5 player for normal playback. AVPlay is a second,
  // user-selectable renderer for embedded tracks on Samsung TVs.
  function available() {
    try { return typeof window.webapis?.avplay?.getTotalTrackInfo === 'function' }
    catch { return false }
  }

  function hasVideo(video) {
    if (!video.native) return video.videoWidth > 0 && video.videoHeight > 0
    // Some Tizen streams report the active video before the complete list.
    // Cache positive evidence for this load only. Empty lists may be temporary.
    if (video.confirmedVideo) return true
    for (const method of ['getTotalTrackInfo','getCurrentStreamInfo']) {
      try {
        const streams = video.api[method]()
        if (streams.some(stream => stream?.type === 'VIDEO')) {
          video.confirmedVideo = true
          return true
        }
      } catch {}
    }
    return false
  }

  const languages = {
    ger:'de', deu:'de', eng:'en', fra:'fr', fre:'fr', spa:'es', ita:'it', pol:'pl',
    tur:'tr', nld:'nl', dut:'nl', rus:'ru', jpn:'ja', kor:'ko', por:'pt', ara:'ar',
    chi:'zh', zho:'zh', ukr:'uk', swe:'sv', dan:'da', nor:'no', hin:'hi', ces:'cs',
  }
  function language(raw) {
    const code = String(raw || '').split(/[-_]/)[0].toLowerCase()
    return /^[a-z]{2,3}$/.test(code) && code !== 'und' ? languages[code] || code : ''
  }
  let names
  try { names = new Intl.DisplayNames(['de'], {type:'language'}) } catch {}
  function describe(row, index) {
    const lang = language(row.language)
    const label = String(row.label || '').trim().slice(0, 60)
    let name = ''
    try { name = lang && names?.of(lang) || '' } catch {}
    if (!name) name = ({de:'Deutsch',en:'Englisch',fr:'Französisch',es:'Spanisch',it:'Italienisch'})[lang] || lang.toUpperCase()
    const title = label && name && label.toLowerCase() !== name.toLowerCase() ? name + ' · ' + label :
      name || label || 'Spur ' + (index + 1)
    return {...row, lang, label:title}
  }

  function tracks(video, kind) {
    let list
    if (video.native) list = video.tracks(kind)
    else {
      const audio = kind === 'audio'
      list = Array.from(audio ? video.audioTracks || [] : video.textTracks || []).map((track,index) => ({
        index, language:track.language, label:track.label, kind:track.kind,
        active:audio ? track.enabled : track.mode === 'showing',
      })).filter(row => audio || ['subtitles','captions'].includes(row.kind))
    }
    const items = list.map(describe)
    return items.map(row => {
      const same = items.filter(item => item.label === row.label)
      const ordinal = same.indexOf(row) + 1
      const byLanguage = row.lang ? items.filter(item => item.lang === row.lang) : same
      return {...row, key: (row.lang || row.label) + '/' + (byLanguage.indexOf(row) + 1),
        label:row.label + (same.length > 1 ? ' · ' + ordinal : '')}
    })
  }

  function select(video, kind, index) {
    if (video.native) return video.select(kind, index)
    if (kind === 'audio') {
      const audio = Array.from(video.audioTracks || [])
      if (!audio[index]) throw Error('Diese Tonspur ist nicht verfügbar.')
      audio[index].enabled = true
      audio.forEach((track,i) => { if (index !== i) track.enabled = false })
    } else {
      Array.from(video.textTracks || []).forEach((track,i) => {
        if (['subtitles','captions'].includes(track.kind)) track.mode = i === index ? 'showing' : 'disabled'
      })
    }
  }

  function restore(video, prefs) {
    for (const kind of ['audio','text']) {
      const rows = tracks(video, kind)
      if (!rows.length) continue
      const desired = prefs[kind]
      const match = rows.find(row => row.key === desired) ||
        rows.find(row => row.lang && row.lang === desired?.split('/')[0]) ||
        (kind === 'audio' && rows.find(row => row.lang === 'de'))
      try {
        if (match && !match.active) select(video, kind, match.index)
        else if (!match && kind === 'text') select(video, kind, -1)
      } catch { /* Leave unavailable formats on the player's default track. */ }
    }
  }

  class SamsungPlayer extends EventTarget {
    constructor() {
      super()
      this.native = true
      this.api = window.webapis.avplay
      this.surface = document.createElement('object')
      this.surface.type = 'application/avplayer'
      this.surface.className = 'samsung-surface'
      this.serial = 0
      this.paused = true
      this.position = 0
      this.duration = NaN
      this.pending = {}
      this.src = ''
    }
    emit(type) { this.dispatchEvent(new Event(type)) }
    state() { try { return this.api.getState() } catch { return 'NONE' } }
    close() {
      this.serial++
      this.confirmedVideo = false
      this.paused = true
      this.buffering = false
      clearTimeout(this.seeking?.timer)
      this.seeking = null
      this.pending = {}
      try { if (['PLAYING','PAUSED','READY'].includes(this.state())) this.api.stop() } catch {}
      try { if (this.state() !== 'NONE') this.api.close() } catch {}
    }
    load() {
      this.close()
      const serial = this.serial
      const valid = () => this.serial === serial
      const api = this.api
      this.position = 0
      this.duration = NaN
      this.subtitles = false
      this.ended = false
      let failed = false
      const fail = () => {
        if (!valid() || failed) return
        failed = true
        queueMicrotask(() => { if (valid()) this.emit('error') })
      }
      try {
        api.open(this.src)
        if (this.adaptive) {
          try {
            const low = navigator.connection?.saveData || Number(navigator.connection?.downlink) < 3
            api.setStreamingProperty('ADAPTIVE_INFO','STARTBITRATE=' + (low ? 'LOWEST' : 'AVERAGE'))
          } catch { /* AVPlay keeps its native adaptive policy if unsupported. */ }
        }
        api.setDisplayRect(0,0,1920,1080)
        api.setDisplayMethod('PLAYER_DISPLAY_MODE_LETTER_BOX')
        try { api.setSilentSubtitle(true) } catch {}
        api.setListener({
          onbufferingstart: () => {
            if (!valid()) return
            this.buffering = true
            if (!this.paused) this.emit('waiting')
          },
          onbufferingprogress: () => {},
          onbufferingcomplete: () => {
            if (!valid()) return
            this.buffering = false
            this.emit('canplay')
            if (!this.paused) this.emit('playing')
          },
          oncurrentplaytime: ms => {
            if (!valid() || failed || this.seeking || this.ended) return
            this.position = Math.max(0, Number(ms) / 1000)
            if (!this.duration || !Number.isFinite(this.duration)) {
              try { this.duration = Number(api.getDuration()) / 1000 } catch { return }
            }
            this.emit('timeupdate')
          },
          onstreamcompleted: () => {
            if (!valid() || failed || this.ended) return
            this.ended = true
            this.paused = true
            if (Number.isFinite(this.duration)) this.position = this.duration
            this.emit('ended')
          },
          onerror: fail,
          onevent: () => {},
        })
        api.prepareAsync(() => {
          if (!valid() || failed) return
          try { this.duration = Number(api.getDuration()) / 1000 } catch { fail(); return }
          this.emit('loadedmetadata')
        }, fail)
      } catch { fail() }
    }
    get currentTime() { return this.position }
    bandwidth() {
      try { return Number(this.api.getStreamingProperty('CURRENT_BANDWIDTH')) }
      catch { return NaN }
    }
    set currentTime(value) {
      if (!Number.isFinite(value)) return
      const previous = this.position
      this.position = value
      this.ended = false
      if (this.seeking) { this.seeking.next = value; return }
      const action = this.seeking = {previous}
      this.emit('seeking')
      try {
        const time = this.api.getCurrentTime?.()
        if (time >= 0 && Number.isFinite(time)) action.previous = time / 1000
      } catch {}
      const finish = ok => {
        if (this.seeking !== action) return
        clearTimeout(action.timer)
        this.seeking = null
        if (action.next != null) { this.currentTime = action.next; return }
        if (!ok) {
          // On an initial resume failure, let HTML5 restore the same position.
          if (this.state() === 'READY' && value > 1) {
            const serial = this.serial
            queueMicrotask(() => { if (serial === this.serial) this.emit('error') })
            return
          }
          this.position = Math.max(0, action.previous)
        }
        this.emit('seeked')
        this.emit('timeupdate')
        if (!this.paused && this.state() === 'READY') this.play().catch(() => this.emit('error'))
      }
      action.timer = setTimeout(() => finish(false), 9000)
      try { this.api.seekTo(Math.max(100, Math.round(value * 1000)), () => finish(true), () => finish(false)) }
      catch { finish(false) }
    }
    async play() {
      this.paused = false
      if (this.seeking && this.state() === 'READY') return
      if (this.state() !== 'PLAYING') {
        try { this.api.play() } catch (error) { this.paused = true; throw error }
      }
      for (const [kind,index] of Object.entries(this.pending)) {
        try { this.select(kind,index) } catch { delete this.pending[kind] }
      }
      if (!this.buffering) this.emit('playing')
    }
    pause() {
      if (this.paused) return
      if (this.state() === 'PLAYING') {
        try { this.api.pause() } catch { this.emit('error'); return }
      }
      this.paused = true
      this.emit('pause')
    }
    tracks(kind) {
      if (!['READY','PLAYING','PAUSED'].includes(this.state())) return []
      const type = kind === 'audio' ? 'AUDIO' : 'TEXT'
      let selected = this.pending[kind], rows
      try { rows = this.api.getTotalTrackInfo().filter(row => row.type === type) } catch { return [] }
      try { selected ??= this.api.getCurrentStreamInfo().find(row => row.type === type)?.index } catch {}
      return rows.map(row => {
        let info = {}
        try { info = JSON.parse(row.extra_info || '{}') || {} } catch {}
        return {index:row.index, language:info.language || info.track_lang || info.lang,
          label:info.label || info.track_name || '', active:(kind === 'audio' || this.subtitles) && selected === row.index}
      })
    }
    select(kind, index) {
      if (kind === 'text' && index < 0) {
        this.api.setSilentSubtitle(true)
        this.subtitles = false
        delete this.pending.text
        return
      }
      const state = this.state()
      if (state !== 'PLAYING' && !(state === 'PAUSED' && kind === 'text')) {
        this.pending[kind] = index
        if (kind === 'text') this.subtitles = true
        return
      }
      this.api.setSelectTrack(kind === 'audio' ? 'AUDIO' : 'TEXT',index)
      delete this.pending[kind]
      if (kind === 'text') {
        this.api.setSilentSubtitle(false)
        this.subtitles = true
      }
    }
  }

  window.KinoTracks = {available, hasVideo, tracks, select, restore, create:() => new SamsungPlayer()}
})()
