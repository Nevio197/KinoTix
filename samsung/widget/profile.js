(() => {
  'use strict'

  const order = ['continue','new','lists','taste','catalog']
  const labels = {continue:'Weiterschauen',new:'Neue Folgen',lists:'Meine Merkliste',taste:'Für dich',catalog:'Neu im Katalog'}
  const unique = () => {
    if (crypto.randomUUID) return crypto.randomUUID()
    const bytes = crypto.getRandomValues(new Uint8Array(16))
    bytes[6] = (bytes[6] & 15) | 64
    bytes[8] = (bytes[8] & 63) | 128
    const id = [...bytes].map(b => b.toString(16).padStart(2,'0')).join('')
    return id.slice(0,8)+'-'+id.slice(8,12)+'-'+id.slice(12,16)+'-'+id.slice(16,20)+'-'+id.slice(20)
  }
  const validID = value => /^(?:tt[0-9]{7,12}|n[a-f0-9]{64})$/.test(value)
  const valid = e => e && /^[a-f0-9-]{36}$/i.test(e.id) && Number.isInteger(e.start) && Number.isFinite(e.seconds) &&
    e.seconds >= 1 && e.seconds <= 300 && validID(e.media) && Array.isArray(e.genres)
  const genres = values => Array.isArray(values) ? values.filter(item =>
    typeof item === 'string' && /^[a-zA-ZÄÖÜäöüß0-9 &+–-]{1,40}$/.test(item)).slice(0,6) : []

  function read(key, fallback) {
    try { return JSON.parse(localStorage.getItem(key)) ?? fallback } catch { return fallback }
  }

  // Short immutable intervals use IndexedDB, separate from the previous
  // progress/playlist storage. An offline interval keeps the same UUID when
  // sent, retried and later read back from the account.
  function log() {
    let opened
    async function connect() {
      if (!window.indexedDB) return null
      if (opened) return opened
      opened = new Promise(resolve => {
        const request = indexedDB.open('kinotix.tv.wrapped', 1)
        request.onupgradeneeded = () => {
          const table = request.result.createObjectStore('events', {keyPath:['scope','id']})
          table.createIndex('scope','scope')
          table.createIndex('queue',['scope','queued'])
        }
        request.onerror = request.onblocked = () => resolve(null)
        request.onsuccess = () => resolve(request.result)
      })
      return opened
    }
    async function put(scope, events, queued) {
      if (!events.length) return
      const db = await connect()
      const records = events.filter(valid).map(event => ({scope, id:event.id, event, queued:Number(queued)}))
      if (!db) {
        const key = scope + '.log'
        const table = read(key,{})
        for (const record of records) table[record.id] = record
        localStorage.setItem(key, JSON.stringify(table))
        return
      }
      await new Promise((resolve,reject) => {
        const tx = db.transaction('events','readwrite')
        tx.oncomplete = resolve
        tx.onabort = () => reject(tx.error)
        for (const row of records) tx.objectStore('events').put(row)
      })
    }
    async function get(scope, queued = false) {
      const db = await connect()
      if (!db) {
        const records = Object.values(read(scope + '.log', {})).filter(record =>
          record?.scope === scope && (!queued || record.queued))
        return records.slice(0, queued ? 100 : undefined).map(record=>record.event).filter(valid)
      }
      return new Promise((resolve,reject) => {
        const table = db.transaction('events','readonly').objectStore('events')
        const query = queued ? table.index('queue').getAll([scope,1],100) : table.index('scope').getAll(scope)
        query.onsuccess = () => resolve(query.result.map(record => record.event).filter(valid))
        query.onerror = () => reject(query.error)
      })
    }
    return {get, put}
  }

  function create({store, account, notify}) {
    const records = log()
    let scope, data, network, timer, repeat = false, closed = false, writing = Promise.resolve(), warning = ''
    const layout = value => window.KinoCore?.home(value) || {order:[...order],hidden:[],updated:0}
    function save() {
      try { localStorage.setItem(scope, JSON.stringify(data)) }
      catch { warning = 'Der lokale Speicher reicht für diese Änderung nicht aus.' }
    }
    function activate() {
      if (scope === store.scope()) return
      clearTimeout(timer)
      network = null
      repeat = false
      scope = store.scope()
      const saved = read(scope,{})
      data = {home:layout(saved.home),stats:saved.stats !== false,cursor:Number(saved.cursor)||0,
        trip:saved.trip || null, offer:Boolean(saved.offer), scores:saved.scores || {}}
      warning = ''
      schedule()
    }
    function schedule(delay = 1000) {
      if (!store.primary() || closed) return
      if (network) {repeat=true;return}
      clearTimeout(timer)
      timer = setTimeout(sync, delay)
    }
    function sync() {
      if (network) return network
      if (!store.primary() || scope !== store.scope() || !account.status().connected) return Promise.resolve(false)
      clearTimeout(timer)
      const target = scope
      const state = data
      const active = () => scope === target && data === state && store.primary() && store.scope() === target
      network = (async () => {
        await writing
        for (let page = 0; page < 30 && active(); page++) {
          const enabled = state.stats
          const queued = enabled ? await records.get(target, true) : []
          if (!active() || state.stats !== enabled) return false
          const payload = {op:'sync', since:state.cursor}
          if (!enabled) payload.stats = false
          if (queued.length) payload.events = queued
          if (state.home.updated > 0) payload.home = state.home
          if (state.offer && state.trip) payload.trip = state.trip
          const response = await account.features('profile', payload)
          if (!active() || !response?.ok) return false
          if (response.home?.updated > state.home.updated) {
            state.home = layout(response.home)
            notify('home')
          }
          if (response.trip?.updated >= (state.trip?.updated || 0)) {
            state.trip = response.trip
            state.offer = false
          }
          if (enabled && state.stats && Array.isArray(response.events)) {
            await records.put(target, [...queued,...response.events], false)
            if (!active()) return false
            if (Number.isSafeInteger(response.cursor)) state.cursor = Math.max(state.cursor,response.cursor)
          }
          save()
          if (!response.more && queued.length < 100 && !state.offer) return true
        }
        return false
      })().catch(() => false).finally(() => {
        if (active()) {
          network = null
          schedule(repeat ? 1000 : 60000)
          repeat = false
        }
      })
      return network
    }

    function home(next) {
      if (next) {
        data.home = layout({...next,updated:Math.max(Date.now(), data.home.updated+1)})
        save()
        schedule()
      }
      return {order:[...data.home.order],hidden:[...data.home.hidden],updated:data.home.updated}
    }
    function stats(value) {
      if (typeof value === 'boolean') { data.stats = value; save(); schedule() }
      return data.stats
    }
    async function offer(trip) {
      data.trip = {...trip, updated:Math.max(Date.now(),(data.trip?.updated||0)+1)}
      data.offer = true
      save()
      if (!store.primary()) return false
      const current = data
      if (network) await network
      if (current !== data) return false
      if (current.offer) await sync()
      return current === data && !current.offer
    }
    function score(id, stats) {
      if (!/^[a-f0-9]{64}$/.test(id)) return {}
      if (stats) {
        delete data.scores[id]
        data.scores[id] = stats
        const keys = Object.keys(data.scores)
        for (const key of keys.slice(0, Math.max(0,keys.length-120))) delete data.scores[key]
        save()
      }
      return {...(data.scores[id] || {})}
    }

    async function history() {
      const target = scope
      await writing
      const result = await records.get(target).catch(() => [])
      return target === scope ? result : []
    }

    // Direct links have no public catalog identity. Count them locally under
    // an opaque per-profile value; their identifier is never sent to the room.
    async function identifier(title) {
      if (!KinoFormats.isMediaID(title.url)) return (await KinoTVGuide.identity(title))?.id
      const key = scope + '.video.' + title.url.slice(6)
      let media = read(key,null)
      if (!validID(media)) {
        media = 'n' + (unique()+unique()).replace(/-/g,'').toLowerCase()
        localStorage.setItem(key, JSON.stringify(media))
      }
      return media
    }

    function track(session) {
      const {title, episode, video} = session
      const target = scope, options = data
      const share = store.primary() && !KinoFormats.isMediaID(title.url)
      let source
      let watching = false, lastWall, lastMedia, start = 0, seconds = 0
      const validScope = () => data === options && options.stats && scope === target
      function flush() {
        const units = Math.floor(seconds * 100) / 100
        if (units < 1 || !start || !validScope()) return
        source ||= identifier(title).catch(() => null)
        const event = {id:unique(),start,seconds:units,genres:genres(title.genres),
          season:title.isSeries ? episode.season : 0, episode:title.isSeries ? episode.episode : 0}
        seconds = 0
        start = 0
        writing = writing.then(async () => {
          event.media = await source
          if (!validID(event.media)) return
          await records.put(target, [event], share)
          if (share && validScope()) schedule(1500)
        }).catch(() => { warning = 'Ein Statistikabschnitt konnte nicht gespeichert werden.' })
      }
      function reset() { lastWall = performance.now(); lastMedia = video.currentTime }
      function sample() {
        if (!watching || !validScope() || video.paused || video.seeking || session.seeking() || !session.ready ||
            session.finished || document.hidden || session.room && !session.room.canSave()) { reset(); return }
        const now = performance.now()
        const wall = (now - lastWall)/1000
        const progress = video.currentTime - lastMedia
        // Seek, resumed timer after standby, rewind and stalls are not viewing.
        if (wall > 0 && wall < 4 && progress > 0 && Math.abs(progress - wall) <= Math.max(.16,wall*.25)) {
          if (!start) start = Math.round(Date.now() - wall*1000)
          seconds += Math.min(wall, progress)
          if (seconds >= 90) flush()
        } else if (progress < 0 || progress > wall + .6 || wall > 4) flush()
        lastWall = now
        lastMedia = video.currentTime
      }
      function stop() { watching = false; flush(); reset() }
      function play() { if (!watching) { watching = true; reset() } }
      const signal = session.requests.signal
      const listen = (target,event,callback) => target.addEventListener(event, callback, {signal})
      listen(video,'playing',play)
      listen(video,'timeupdate',sample)
      for (const event of ['waiting','pause','ended','error','emptied','seeking']) listen(video,event,stop)
      listen(video,'seeked',() => { if (!video.paused && !video.seeking) play() })
      listen(document,'visibilitychange', () => { if (document.hidden) stop(); else if (!video.paused) play() })
      return {stop, flush, reset}
    }

    activate()
    return {activate, home, stats, trip:()=>data.trip, offer, track, score, sync, schedule, history,
      warning:()=>warning, close:()=>{closed=true;clearTimeout(timer)}}
  }

  window.KinoTVProfile = {create, labels, order}
})()
