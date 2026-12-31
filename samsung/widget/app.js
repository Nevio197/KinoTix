(function () {
  'use strict'

  const root = document.getElementById('view')
  const nav = document.querySelector('nav')
  let intro = document.querySelector('.startup-intro')
  const playerControlsTimeout = 4000
  const seekHoldDelay = 450
  const mediaSeekDirection = { MediaRewind: -1, MediaFastForward: 1, MediaTrackPrevious: -1, MediaTrackNext: 1 }
  const keyNames = {
    13: 'Enter', 19: 'MediaPause', 27: 'Back', 37: 'ArrowLeft', 38: 'ArrowUp', 39: 'ArrowRight',
    40: 'ArrowDown', 412: 'MediaRewind', 413: 'MediaStop', 415: 'MediaPlay',
    417: 'MediaFastForward', 10009: 'Back', 10232: 'MediaTrackPrevious', 10233: 'MediaTrackNext', 10252: 'MediaPlayPause',
  }
  const arrows = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }
  let route = { name: 'home' }
  let stack = []
  let generation = 0
  let playing = null
  let catalog = null
  let categorySources = []
  let onCategoryScroll = null
  let searchResults = null
  let refreshSearch = null
  const posterLookups = new Map()
  const posterImages = new Map()
  let posterGeneration = 0
  let store
  let library = { bookmarks: [], views: [] }
  let account
  let party
  let features
  let accountPoll
  let syncState = {}
  let activeEpisodeID = null
  let bindingAccount = false
  let sleepDeadline = 0
  let sleepAfterEpisode = false
  let preferences
  try { preferences = JSON.parse(localStorage.getItem('kinotix.samsung.settings.v1')) } catch {}
  preferences = { autoNext: true, autoSkip: true, startup: true, rememberQuality: true, autoTrailer: true, ...preferences }
  let detailRequest
  const design = KinoTVDesign.create({
    nativePoster,
    allowPreviews: explicit => !intro && !playing && !document.hidden && route.name !== 'player' &&
      (explicit || preferences.autoTrailer),
    trailers: async (item, signal) => {
      await KinoTVGuide.ready
      if (signal.aborted || KinoTVGuide.enrich(item).identityConflict) return []
      const title = item.episodes ? item : await KinoProvider.detail(item, {signal})
      if (signal.aborted || title.url !== item.url || KinoMetadata.disagree(item,title)) return []
      return KinoTVGuide.trailers(title,signal)
    }
  })


  function savePreferences() {
    try { localStorage.setItem('kinotix.samsung.settings.v1', JSON.stringify(preferences)) } catch {}
  }
  let sync = null
  let refreshSyncSettings = null

  function persist() {
    try { store?.persist() }
    catch { root.prepend(status('Die Änderungen konnten auf diesem Fernseher nicht gespeichert werden.')) }
  }

  function storedTitle(title) {
    return { title: title.title, url: title.url, poster: title.poster || '', isSeries: Boolean(title.isSeries),
      ...KinoMetadata.properties(title) }
  }

  function episodeKey(episode) {
    return Number(episode.season) + ':' + Number(episode.episode)
  }

  function historyFor(title) {
    return library.views.find(view => view.title.url === title.url)
  }

  function lastViewed(title, episode) {
    return historyFor(title)?.positions?.[episodeKey(episode)]
  }

  function timeLabel(seconds) {
    const total = Math.max(0, Math.floor(Number(seconds) || 0))
    const hours = Math.floor(total / 3600)
    const minutes = Math.floor(total / 60) % 60
    const remainder = String(total % 60).padStart(2, '0')
    return hours ? hours + ':' + String(minutes).padStart(2, '0') + ':' + remainder : minutes + ':' + remainder
  }

  function safeURL(value) {
    try {
      const url = new URL(value)
      return url.protocol === 'https:' || url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname)
        ? url.href : ''
    } catch {
      return ''
    }
  }

  function registerRemote() {
    try {
      const api = window.tizen && window.tizen.tvinputdevice
      if (!api) return
      const names = ['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop', ...Object.keys(mediaSeekDirection)]
      const supported = api.getSupportedKeys().map(key => key.name)
      names.filter(name => supported.includes(name)).forEach(name => {
        try { api.registerKey(name) } catch {}
      })
    } catch {}
  }

  function el(tag, className, text) {
    const node = document.createElement(tag)
    if (className) node.className = className
    if (text !== undefined) node.textContent = text
    return node
  }

  function button(label, callback, options = {}) {
    const node = el('button', options.className || 'action', label)
    node.type = 'button'
    if (options.focus) node.dataset.focus = options.focus
    if (options.aria) node.setAttribute('aria-label', options.aria)
    node.addEventListener('click', callback)
    return node
  }

  function status(label, className = 'status loading') {
    const node = el('p', className, label)
    node.setAttribute('role', 'status')
    return node
  }

  function message(title, detail, retry) {
    const box = el('section', 'message')
    box.append(el('h2', '', title), el('p', '', detail))
    if (retry) box.append(button('Erneut versuchen', retry, { className: 'action primary', focus: 'retry' }))
    return box
  }

  function errorText(error, fallback) {
    const text = typeof error?.message === 'string' ? error.message.trim() : ''
    return text && !/^(?:Failed to fetch$|NetworkError)/i.test(text) ? text : fallback
  }

  function focusElement(node) {
    if (!node) return
    node.focus({ preventScroll: true })
    node.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }

  function focusKey(key, fallback) {
    const picked = key && Array.from(document.querySelectorAll('[data-focus]')).find(node => node.dataset.focus === key)
    focusElement(picked || fallback || document.querySelector('nav [aria-current="page"]'))
  }

  function memory() {
    const previous = { ...route, focus: document.activeElement?.dataset.focus }
    if (route.name === 'category') previous.scroll = window.scrollY
    return previous
  }

  function navigate(next, options = {}) {
    if (options.reset) stack = []
    else if (!options.replace && !['player','room'].includes(route.name)) stack.push(memory())
    if (playing) releasePlayer()
    party?.routeChanged(next)
    route = next
    show()
  }

  function back() {
    if (playing?.closeMenu()) return
    if (playing?.room) { playing.room.show(); return }
    if (route.name === 'room') { party.dismiss(); return }
    if (document.fullscreenElement) {
      document.exitFullscreen().catch(() => {})
      return
    }
    if (route.name === 'home') {
      focusKey('nav-home')
      return
    }
    const previous = stack.pop() || { name: 'home' }
    navigate(previous, { replace: true })
  }

  function show() {
    if (intro) return
    design.stop()
    detailRequest?.abort()
    detailRequest = null
    const id = ++generation
    onCategoryScroll = null
    refreshSyncSettings = null
    refreshSearch = null
    document.body.classList.toggle('playing', route.name === 'player')
    const activeNav = route.name === 'category' ? 'categories' : route.name === 'room' ? 'together' : route.name
    nav.querySelectorAll('button').forEach(node => {
      if (node.dataset.action === activeNav) node.setAttribute('aria-current', 'page')
      else node.removeAttribute('aria-current')
    })
    root.replaceChildren()
    window.scrollTo(0, 0)
    if (route.name === 'home') void renderHome(id)
    else if (route.name === 'categories' || route.name === 'category') void renderCategories(id)
    else if (route.name === 'search') renderSearch()
    else if (route.name === 'detail') void renderDetail(id)
    else if (route.name === 'player') void renderPlayer(id)
    else if (route.name === 'library') renderLibrary()
    else if (route.name === 'settings') renderSettings()
    else if (route.name === 'together') party.hub()
    else if (route.name === 'layout') renderLayout()
    else if (route.name === 'wrapped') void KinoTVWrapped.render({root,features,el,button,focus:focusElement,
      navigate,current:() => generation === id})
    else if (route.name === 'trip') {
      detailRequest = new AbortController()
      void KinoTrip.render({root,features,el,button,focus:focusElement,library,store,historyFor,signal:detailRequest.signal})
    }
    else if (route.name === 'sync') renderSyncSettings()
    else if (route.name === 'profiles') renderProfiles()
    else if (route.name === 'sources') renderSources()
    else if (route.name === 'add-source') renderAddSource()
    else if (route.name === 'diagnostics') void renderDiagnostics(id)
  }

  async function nativePoster(address) {
    if (posterImages.has(address)) return posterImages.get(address)
    const ownerGeneration = posterGeneration
    const pending = (async () => {
      const url = KinoFormats.https(address)
      const response = await KinoTransport.request(url.href, {
        allowedHosts: [url.hostname], maxBytes: 2 * 1024 * 1024, responseType: 'bytes'
      })
      if (response.status !== 200 || !(response.body instanceof Uint8Array) || response.body.length < 12 ||
          ownerGeneration !== posterGeneration) return ''
      const bytes = response.body
      const magic = String.fromCharCode(...bytes.subarray(0, 12))
      const mime = bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'image/jpeg' :
        magic.startsWith('\x89PNG\r\n\x1a\n') ? 'image/png' : /^GIF8[79]a/.test(magic) ? 'image/gif' :
          magic.startsWith('RIFF') && magic.slice(8) === 'WEBP' ? 'image/webp' : ''
      return mime ? URL.createObjectURL(new Blob([bytes], {type: mime})) : ''
    })().catch(() => '')
    posterImages.set(address, pending)
    if (posterImages.size > 80) {
      const first = posterImages.keys().next().value
      void posterImages.get(first).then(blob => { if (blob) URL.revokeObjectURL(blob) })
      posterImages.delete(first)
    }
    const blob = await pending
    if (!blob && posterImages.get(address) === pending) posterImages.delete(address)
    return blob
  }

  function clearPosters() {
    design.clear()
    posterGeneration++
    posterLookups.clear()
    for (const pending of posterImages.values()) void pending.then(blob => { if (blob) URL.revokeObjectURL(blob) })
    posterImages.clear()
  }

  function poster(title) {
    const frame = el('span', 'poster')
    frame.setAttribute('aria-hidden', 'true')
    const image = safeURL(title.poster)
    let refreshed = false
    const recovered = new Set()
    const placeholder = () => {
      frame.replaceChildren(el('span', 'poster-placeholder', '▶'))
      if (refreshed || !KinoFormats.decodeTitle(title.url)) return
      refreshed = true
      if (!posterLookups.has(title.url)) {
        if (posterLookups.size >= 100) posterLookups.delete(posterLookups.keys().next().value)
        const lookup = KinoProvider.detail(title, {background:true}).then(detail => safeURL(detail.poster)).catch(() => {
          if (posterLookups.get(title.url) === lookup) posterLookups.delete(title.url)
          return ''
        })
        posterLookups.set(title.url, lookup)
      }
      void posterLookups.get(title.url).then(address => {
        if (!address || !frame.isConnected || recovered.has(address)) return
        title.poster = address
        persist()
        showImage(address)
      })
    }
    function showImage(address) {
      const picture = el('img')
      picture.src = address
      picture.alt = ''
      picture.loading = 'lazy'
      picture.addEventListener('error', () => {
        if (!address.startsWith('https:') || recovered.has(address)) { placeholder(); return }
        recovered.add(address)
        void nativePoster(address).then(blob => {
          if (!frame.isConnected) return
          if (blob) showImage(blob)
          else placeholder()
        })
      }, { once: true })
      frame.replaceChildren(picture)
    }
    if (image) showImage(image)
    else placeholder()
    return frame
  }

  function grid(titles, context, history = false, list = el('div', 'grid ' + (history ? 'history-grid' : 'poster-grid'))) {
    titles.forEach(value => {
      const title = history ? value.title : value
      const node = button('', () => navigate({ name: 'detail', title }), {
        className: 'card' + (history ? ' history-card' : ''), focus: context + ':' + title.url, aria: title.title,
      })
      const meta = el('span', 'card-meta')
      meta.append(el('span', 'title-text', title.title))
      if (['parts','related'].includes(context)) {
        const entry = historyFor(title)
        const progress = entry?.positions[entry.lastEpisode]
        const labels = [context === 'parts' && title.part && 'Teil ' + title.part, title.year,
          progress?.finished ? 'Gesehen' : progress?.duration > 0 ?
            Math.min(100, Math.round(progress.seconds / progress.duration * 100)) + ' %' : ''].filter(Boolean)
        if (labels.length) meta.append(el('span','caption',labels.join(' · ')))
      }
      if (context === 'semantic' && title.reason) meta.append(el('span','caption', title.reason))
      if (history) {
        const latest = value.positions[value.lastEpisode]
        const next = latest?.finished && value.successor?.after === value.lastEpisode && value.successor.episode ?
          value.successor : null
        const current = next || latest
        const episode = current && title.isSeries ? 'S' + current.season + ' · F' + current.episode + '  •  ' : ''
        if (latest) {
          meta.append(el('span', 'caption', episode + (next ? 'Nächste Folge' : latest.finished ? 'Gesehen' : timeLabel(latest.seconds))))
          if (!latest.finished && latest.duration > 0) {
            const track = el('span', 'progress-track')
            const fill = el('span')
            fill.style.width = Math.min(100, latest.seconds / latest.duration * 100) + '%'
            track.append(fill)
            meta.append(track)
          }
        }
      }
      node.append(poster(title), meta)
      design.bind(node, title)
      list.append(node)
    })
    return list
  }

  function headingSection(heading, content) {
    const section = el('section')
    section.append(el('h2', 'section-title', heading), content)
    return section
  }

  function canContinue(entry) {
    const last = entry.positions[entry.lastEpisode]
    return last && (!last.finished || (entry.title.isSeries &&
      entry.successor?.after === entry.lastEpisode && Boolean(entry.successor.episode)))
  }

  // Older TV versions and synced progress know the last episode only.
  // Recheck completed series occasionally, including when a new season arrives.
  async function checkNewEpisodes(id, renderHistory) {
    const now = Date.now()
    const pending = library.views.filter(entry => !entry.hidden && entry.title.isSeries &&
      entry.positions[entry.lastEpisode]?.finished && (entry.successor?.after !== entry.lastEpisode ||
        !(entry.successor.checkedAt > now - 6 * 3600000)))
      .sort((a,b) => b.updated - a.updated).slice(0, 8)
    for (const entry of pending) {
      if (id !== generation || document.hidden) return
      const last = entry.lastEpisode
      try {
        const detail = await KinoProvider.detail(entry.title, {background:true})
        if (id !== generation || document.hidden) return
        if (detail.url !== entry.title.url || last !== entry.lastEpisode ||
            historyFor(entry.title) !== entry || entry.hidden) continue
        const previous = entry.successor
        rememberSuccessor(entry, sortedEpisodes(detail))
        if (previous === entry.successor) continue
        persist()
        if (previous?.after !== last || previous.season !== entry.successor.season ||
            previous.episode !== entry.successor.episode) renderHistory()
      } catch { /* An offline catalog cannot confirm or remove a next episode. */ }
    }
  }

  function rail(items, context, history = false) {
    const list = grid(items,context,history)
    list.classList.add('rail')
    return list
  }

  function renderLayout() {
    const settings = features.home()
    root.append(el('h1','page-title','Startseite anpassen'))
    const hint = store.primary() ? 'Reihen werden mit deinem Hauptprofil abgeglichen.' :
      'Die Auswahl wird für dieses Profil auf dem Fernseher gespeichert.'
    root.append(el('p','status',store.profile() + ' · ' + hint))
    const list = el('section','row-editor')
    const controls = el('div','action-row')
    const save = (focus) => {
      features.home(settings)
      route.focus = focus
      show()
    }
    for (const [index, name] of settings.order.entries()) {
      const row = el('div','row-setting')
      const hide = settings.hidden.includes(name)
      const toggle = button(hide ? 'Einblenden' : 'Ausblenden', () => {
        settings.hidden = hide ? settings.hidden.filter(id => id !== name) : [...settings.hidden,name]
        save('show-' + name)
      }, {focus:'show-' + name, aria:KinoTVProfile.labels[name] + (hide ? ' einblenden' : ' ausblenden')})
      toggle.setAttribute('aria-pressed',String(!hide))
      row.classList.toggle('row-off',hide)
      row.append(el('strong','',KinoTVProfile.labels[name]), toggle)
      for (const [step, label] of [[-1,'↑'],[1,'↓']]) {
        const move = button(label, () => {
          const target = index+step
          settings.order.splice(target,0,...settings.order.splice(index,1))
          save(target+step < 0 || target+step >= settings.order.length ? 'show-' + name : 'move-' + name + step)
        }, {focus:'move-' + name + step,aria:KinoTVProfile.labels[name] + (step < 0 ? ' nach oben' : ' nach unten')})
        move.disabled = index+step < 0 || index+step >= settings.order.length
        row.append(move)
      }
      list.append(row)
    }
    controls.append(button('Zur Mediathek', () => navigate({name:'home'},{reset:true}), {className:'action primary',focus:'apply-layout'}),
      button('Standard wiederherstellen', () => {
        features.home({order:KinoTVProfile.order,hidden:[]})
        route.focus='reset-layout'
        show()
      }, {focus:'reset-layout'}))
    root.append(list,controls)
    if (features.warning()) root.append(status(features.warning(),'status'))
    focusKey(route.focus,list.querySelector('button'))
  }

  async function renderHome(id) {
    const settings = features.home()
    const bar = el('div','home-toolbar')
    bar.append(el('span','profile-tag', store.profile()))
    const tools = el('div','action-row')
    tools.append(button('Startseite anpassen',() => navigate({name:'layout'}), {focus:'edit-home'}),
      button('Film-Match',()=>void party.match(),{focus:'home-match'}),
      button('Reisemodus',()=>navigate({name:'trip'}),{focus:'trip'}),
      button('Wrapped',()=>navigate({name:'wrapped'}),{focus:'wrapped'}))
    bar.append(tools)
    const rows = el('div','home-rows')
    const information = el('div','home-info')
    root.append(bar,rows,information)
    const groups = {}
    for (const name of settings.order) {
      if (settings.hidden.includes(name)) continue
      const area = groups[name] = el('section')
      area.hidden = true
      area.dataset.row = name
      rows.append(area)
    }
    function replace(name, list) {
      if (!groups[name]) return
      const area = groups[name]
      area.replaceChildren()
      area.hidden = !list?.children.length
      if (!area.hidden) area.append(el('h2','section-title',KinoTVProfile.labels[name]), list)
    }
    function renderHistory() {
      const active = document.activeElement
      const restore = [groups.continue,groups.new].some(node=>node?.contains(active)) && active.dataset.focus
      const history = library.views.filter(entry => !entry.hidden && canContinue(entry)).sort((a,b)=>b.updated-a.updated)
      const ongoing = history.filter(entry => !entry.positions[entry.lastEpisode].finished)
      const released = history.filter(entry => entry.positions[entry.lastEpisode].finished)
      if (groups.continue) replace('continue',rail(ongoing.slice(0,16),'history',true))
      if (groups.new) replace('new',rail(released.slice(0,16),'next',true))
      if (restore) focusKey(restore,rows.querySelector('button') || tools.querySelector('button'))
      else if (rows.contains(active)) active.scrollIntoView({block:'nearest',inline:'nearest'})
    }
    renderHistory()
    if (groups.lists) replace('lists',rail(library.bookmarks.slice(0,32),'my-list'))
    if (!catalog) {
      information.append(status('Katalog wird geladen …'))
      focusKey(route.focus,document.querySelector('[data-focus="nav-home"]'))
    }
    try {
      if (!catalog) {
        const result = await window.KinoProvider.home()
        if (id !== generation) return
        catalog = Array.isArray(result) ? result : []
      }
      information.replaceChildren()
      if (groups.catalog) replace('catalog',grid(catalog,'home'))
      if (groups.taste && library.views.some(entry=>!entry.hidden)) {
        await KinoTVGuide.ready
        if (id !== generation) return
        const known = library.views.filter(entry=>!entry.hidden).sort((a,b)=>b.updated-a.updated).map(entry=>entry.title)
        const verified = row => !KinoTVGuide.enrich(row).identityConflict
        const suggestions = KinoTVGuide.core()?.taste(known.filter(verified),catalog.filter(verified)) || []
        replace('taste',rail(suggestions.slice(0,12),'taste'))
      }
      if (!rows.querySelector('.card')) {
        if (catalog.length) information.append(message('Alle verfügbaren Reihen sind ausgeblendet',
          'Blende eine Reihe ein oder stelle die Standardansicht wieder her.',() => navigate({name:'layout'})))
        else information.append(message('Deine Mediathek ist leer',
          'Füge eine eigene Quelle hinzu oder melde dich mit deinem Google-Konto an.',() => navigate({name:'sources'})))
      }
    } catch (error) {
      if (id !== generation) return
      information.replaceChildren(message('Katalog gerade nicht erreichbar',errorText(error,'Prüfe die Internetverbindung des Fernsehers.'),reloadCatalog))
    }
    const current = document.activeElement
    if (!current || current === document.body || !current.closest('#view') && current.dataset.action === 'home') {
      focusKey(route.focus,rows.querySelector('button') || tools.querySelector('button'))
    }
    void checkNewEpisodes(id,renderHistory)
  }

  function reloadCatalog() {
    catalog = null
    show()
  }

  function categoryChoices(categories) {
    if (!categories.length) {
      return message('Keine Kategorien verfügbar', 'Die eingerichteten Kataloge haben keine Kategorien geliefert.', show)
    }
    const groups = new Map()
    for (const category of categories) {
      if (!groups.has(category.sourceName)) groups.set(category.sourceName, el('div', 'grid category-grid'))
      groups.get(category.sourceName).append(button(category.name, () => navigate({
        name: 'category', category
      }), { className: 'category-tile', focus: 'category:' + category.id }))
    }
    const sections = document.createDocumentFragment()
    for (const [name, choices] of groups) {
      sections.append(groups.size > 1 ? headingSection(name, choices) : choices)
    }
    return sections
  }

  function categorySource(category, sources) {
    const source = sources.find(item => category.id.startsWith(item.id + ':'))
    return source ? JSON.stringify(source) : ''
  }

  async function renderCategories(id) {
    const { category } = route
    categorySources = store.sources()
    if (category) {
      root.append(button('← Kategorien', back, { focus: 'category-back' }))
    }
    const heading = el('div', 'category-heading')
    heading.append(el('h1', '', category ? category.name : 'Kategorien'))
    const content = el('div', 'category-content')
    root.append(heading, content)
    if (category) {
      renderCategoryTitles(id, category, content)
      return
    }
    content.append(status('Kategorien werden geladen …'))
    const initialFocus = document.activeElement
    try {
      const categories = await KinoProvider.categories()
      if (id !== generation) return
      content.replaceChildren(categoryChoices(categories))
    } catch (error) {
      if (id !== generation) return
      content.replaceChildren(message('Kategorien nicht erreichbar',
        errorText(error, 'Der Katalog konnte nicht geladen werden.'), show))
    }
    if (document.activeElement === initialFocus || document.activeElement === document.body) {
      focusKey(route.focus, content.querySelector('button'))
    }
  }

  function renderCategoryTitles(id, category, content) {
    const saved = route.list
    const source = categorySource(category, categorySources)
    if (!saved || saved.source !== source) {
      route.list = { source, items: new Map(), pages: new Set(), next: null, error: '', refreshIndex: Boolean(saved) }
      if (saved) { delete route.focus; delete route.scroll }
    }
    const state = route.list
    const initialFocus = document.activeElement
    const cards = grid([...state.items.values()], 'category-title')
    const footer = el('div', 'category-footer')
    const notice = status('', 'status')
    const more = button('Mehr Titel laden', () => loadMore(), { focus: 'category-next' })
    footer.append(notice, more)
    content.append(cards, footer)
    let loading = false
    let initialFocusSet = false
    let lastScroll = window.scrollY

    function exhausted() {
      return state.pages.size > 0 && !state.next
    }

    function updateFooter() {
      footer.setAttribute('aria-busy', String(loading))
      let text = ''
      if (state.error) text = state.error
      else if (loading) text = state.items.size ? 'Weitere Titel werden geladen …' : 'Titel werden geladen …'
      else if (exhausted()) text = state.items.size ? 'Alle Titel geladen.' : 'Diese Kategorie enthält keine Titel.'
      notice.textContent = text
      notice.hidden = !text
      more.hidden = exhausted() || (loading && document.activeElement !== more)
      more.setAttribute('aria-disabled', String(loading))
      more.dataset.focus = state.error ? 'category-retry' : 'category-next'
      more.textContent = state.error ? 'Erneut versuchen' : 'Mehr Titel laden'
    }

    function restoreFocus() {
      if (initialFocusSet) return
      const fallback = cards.firstElementChild || (!more.hidden && more) || (exhausted() && root.querySelector('[data-focus="category-back"]'))
      if (!fallback) return
      if (document.activeElement === initialFocus || document.activeElement === document.body) {
        focusKey(route.focus, fallback)
        if (Number.isFinite(route.scroll)) window.scrollTo(0, route.scroll)
      }
      lastScroll = window.scrollY
      initialFocusSet = true
    }

    async function loadMore() {
      if (loading || exhausted() || id !== generation) return
      loading = true
      state.error = ''
      const fromButton = document.activeElement === more
      const startCount = state.items.size
      const startPages = state.pages.size
      updateFooter()
      try {
        if (state.refreshIndex) {
          const categories = await KinoProvider.categories()
          if (id !== generation) return
          if (!categories.some(item => item.id === category.id)) throw Error('Diese Kategorie ist nicht mehr im Katalog.')
          state.refreshIndex = false
        }
        do {
          const cursor = state.next
          const page = await KinoProvider.categoryPage(category.id, cursor)
          if (id !== generation) return
          const added = []
          for (const title of page.items) {
            if (state.items.has(title.url)) continue
            state.items.set(title.url, title)
            added.push(title)
          }
          grid(added, 'category-title', false, cards)
          state.pages.add(cursor)
          state.next = page.next && !state.pages.has(page.next) ? page.next : null
          restoreFocus()
          // Skip a short run of duplicate-only pages without waiting for another scroll.
        } while (state.next && (state.pages.size < 3 ||
          (state.items.size === startCount && state.pages.size - startPages < 5)))
      } catch (error) {
        if (id !== generation) return
        state.error = errorText(error, 'Weitere Titel konnten nicht geladen werden.')
      } finally {
        if (id === generation) {
          if (fromButton && document.activeElement === more) {
            const target = cards.children[startCount] || (exhausted() && (cards.lastElementChild || root.querySelector('[data-focus="category-back"]')))
            if (target) focusElement(target)
          }
          loading = false
          updateFooter()
          restoreFocus()
        }
      }
    }

    function autoLoad() {
      if (initialFocusSet && !state.error) void loadMore()
    }
    cards.addEventListener('focusin', event => {
      const card = event.target.closest('.card')
      if (!card) return
      const columns = getComputedStyle(cards).gridTemplateColumns.split(' ').length
      if (Array.prototype.indexOf.call(cards.children, card) >= cards.childElementCount - 2 * columns) autoLoad()
    })
    onCategoryScroll = () => {
      const down = window.scrollY > lastScroll
      lastScroll = window.scrollY
      if (down && footer.getBoundingClientRect().top <= window.innerHeight * 2) autoLoad()
    }
    if (!state.error && !exhausted() && state.pages.size < 3) {
      if (state.items.size) restoreFocus()
      void loadMore()
    } else {
      updateFooter()
      restoreFocus()
    }
  }
  window.addEventListener('scroll', () => onCategoryScroll?.(), { passive: true })

  function renderSearch() {
    root.append(el('h1', 'page-title', 'Suche'))
    const form = el('form', 'search-entry')
    const field = el('input')
    field.type = 'search'
    field.placeholder = 'Film oder Serie'
    field.maxLength = 125
    field.value = route.query || ''
    field.dataset.focus = 'search-input'
    field.autocomplete = 'off'
    field.setAttribute('aria-label', 'Film oder Serie')
    const submit = el('button', 'action primary', 'Suchen')
    submit.type = 'submit'
    submit.dataset.focus = 'submit-search'
    const semantic = button('KI-Suche',()=>void ask(),{focus:'semantic-search'})
    form.append(field, submit, semantic)
    const layout = el('section', 'search-layout')
    const keys = el('div', 'search-keys')
    keys.setAttribute('role', 'group')
    keys.setAttribute('aria-label', 'Bildschirmtastatur')
    const output = el('div', 'search-results')
    layout.append(keys, output)
    root.append(form, layout)
    let timer
    let revision = 0
    let pending
    let lastKey
    for (const letters of ['QWERTZUIOPÜ', 'ASDFGHJKLÖÄ', 'YXCVBNM,.-', '1234567890ß']) {
      const row = el('div', 'key-row')
      for (const char of letters) {
        row.append(button(char, () => set(field.value + char), { focus: 'key-' + char }))
      }
      keys.append(row)
    }
    const actions = el('div', 'key-actions')
    actions.append(
      button('Leerzeichen', () => set(field.value + ' '), { className: 'wide-key', focus: 'spacing' }),
      button('← Löschen', () => set(field.value.slice(0, -1)), { className: 'wide-key', focus: 'delete' }),
      button('Leeren', () => set(''), { className: 'wide-key', focus: 'clear' })
    )
    const example = button('Beispiel · Wie Interstellar, einfacher, auf Deutsch, maximal zwei Stunden', () => {
      set('Sowas wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden')
      void ask()
    }, {focus:'semantic-example',className:'semantic-example'})
    keys.append(actions, example)
    keys.addEventListener('focusin', event => { lastKey = event.target })
    layout.addEventListener('keydown', event => {
      const key = keyNames[event.keyCode] || event.key
      let target
      if (key === 'ArrowRight' && keys.contains(event.target) && !event.target.nextElementSibling) {
        target = output.querySelector('.search-suggestion')
      } else if (key === 'ArrowLeft' && event.target.classList.contains('search-suggestion')) {
        target = lastKey || keys.querySelector('button')
      }
      if (target) {
        event.preventDefault()
        event.stopPropagation()
        focusElement(target)
      }
    })
    field.addEventListener('input', () => set(field.value))
    form.addEventListener('submit', event => {
      event.preventDefault()
      void refresh(true, true)
    })
    function set(text) {
      route.ask = false
      detailRequest?.abort()
      field.value = text.slice(0, field.maxLength)
      route.query = field.value
      route.fullResults = false
      revision++
      clearTimeout(timer)
      output.replaceChildren()
      if (field.value.trim().length < 2) hint()
      else timer = setTimeout(() => { if (form.isConnected) void refresh(false) }, 250)
    }
    function hint() {
      output.replaceChildren(status('Ab zwei Zeichen erscheinen Titelvorschläge. Nutze die KI-Suche für Wünsche in eigenen Worten.', 'status'))
    }
    function replaceResults(content) {
      const selected = output.contains(document.activeElement) && document.activeElement.dataset.focus
      output.replaceChildren(content)
      if (selected) focusKey(selected, output.querySelector('button') || submit)
    }
    function display(items, full) {
      if (!items.length) {
        replaceResults(message('Keine Treffer', 'Probiere einen anderen Titel oder eine kürzere Suche.'))
      } else if (full) {
        replaceResults(headingSection('Suchergebnisse', grid(items, 'result')))
      } else {
        const list = el('div', 'suggestion-list')
        for (const title of items.slice(0, 5)) {
          list.append(button(title.title, () => navigate({ name: 'detail', title }), {
            className: 'search-suggestion', focus: 'suggest:' + title.url
          }))
        }
        replaceResults(headingSection('Vorschläge', list))
      }
    }
    async function ask() {
      clearTimeout(timer)
      detailRequest?.abort()
      const request = detailRequest = new AbortController()
      const ticket = ++revision
      route.ask = true
      route.query = field.value
      const query = field.value.trim()
      if (query.length < 2) { hint(); focusElement(field); return }
      const active = () => ticket === revision && form.isConnected && !request.signal.aborted
      const origin = document.activeElement
      output.replaceChildren(status('Deine Kataloge werden lokal verglichen …'))
      try {
        const matches = await KinoTVGuide.search(query, request.signal)
        if (!active()) return
        if (!matches.length) replaceResults(message('Kein bestätigter Treffer',
          'Prüfe die Filter. Ohne bestätigte Sprach- oder Laufzeitangaben wird ein verlangter Filter nicht erfüllt.'))
        else {
          const list = grid(matches.slice(0,24).map(({item,reason})=>({...item,reason})), 'semantic')
          replaceResults(headingSection('Passend zu deinem Wunsch',list))
        }
      } catch {
        if (!active()) return
        replaceResults(message('KI-Suche gerade nicht verfügbar','Mit „Suchen“ findest du Titel weiterhin über ihren Namen.'))
      }
      if (document.activeElement === origin) focusElement(output.querySelector('button') || submit)
    }
    async function refresh(full, focusResults = false, background = false) {
      route.ask = false
      detailRequest?.abort()
      clearTimeout(timer)
      const ticket = ++revision
      const query = field.value.trim()
      route.query = field.value
      route.fullResults = full
      if (query.length < 2) { hint(); return }
      const current = () => ticket === revision && form.isConnected
      const origin = document.activeElement
      try {
        if (searchResults?.query !== query) {
          if (!background) output.replaceChildren(status(full ? 'Suche läuft …' : 'Vorschläge werden geladen …'))
          if (pending?.query !== query) {
            const known = library.bookmarks.concat(library.views.map(view => view.title))
            pending = { query, request: window.KinoProvider.search(query, known) }
          }
          const items = await pending.request
          if (!current()) return
          searchResults = { query, items }
        }
        display(searchResults.items, full)
      } catch (error) {
        if (!current()) return
        pending = null
        replaceResults(message('Suche nicht verfügbar', errorText(error, 'Die Verbindung zum Katalog ist fehlgeschlagen.'), () => refresh(full, true)))
      }
      if (focusResults && (document.activeElement === origin || document.activeElement === document.body)) {
        focusElement(output.querySelector('button') || submit)
      }
    }
    refreshSearch = () => {
      pending = null
      if (route.ask) void ask()
      else void refresh(Boolean(route.fullResults), false, true)
    }
    if (route.ask) void ask()
    else void refresh(Boolean(route.fullResults))
    focusKey(route.focus, keys.querySelector('button'))
  }

  function renderLibrary() {
    root.append(el('h1', 'page-title', 'Merkliste'))
    if (library.bookmarks.length > 1) {
      root.append(button('Zufällig auswählen', () => navigate({
        name: 'detail', title: library.bookmarks[Math.floor(Math.random() * library.bookmarks.length)]
      }), { focus: 'random-saved', className: 'action primary' }))
    }
    root.append(library.bookmarks.length ? grid(library.bookmarks, 'saved') :
      message('Deine Merkliste ist leer', 'Merke Filme oder Serien auf ihrer Titelseite.'))
    const previous = library.views.filter(entry => entry.hidden || !canContinue(entry)).sort((a,b) => b.updated - a.updated)
    if (previous.length) root.append(headingSection('Gesehen und ausgeblendet', grid(previous, 'previous', true)))
    focusKey(route.focus, root.querySelector('button'))
  }

  function sortedEpisodes(title) {
    return (Array.isArray(title.episodes) ? title.episodes : []).slice().sort((a, b) => a.season - b.season || a.episode - b.episode)
  }

  function rememberSuccessor(entry, episodes) {
    if (!entry?.positions[entry.lastEpisode]?.finished) return
    const index = episodes.findIndex(episode => episodeKey(episode) === entry.lastEpisode)
    if (index < 0) return
    const next = episodes[index + 1]
    entry.successor = {after:entry.lastEpisode, season:next?.season, episode:next?.episode, checkedAt:Date.now()}
  }

  function visibilityButton(history) {
    const toggle = button('', () => {
      history.hidden = !history.hidden
      persist()
      update()
    }, {focus:'history-visibility'})
    function update() {
      toggle.textContent = history.hidden ? 'Wieder in Weiterschauen anzeigen' : 'Aus Weiterschauen ausblenden'
    }
    update()
    return toggle
  }

  async function renderDetail(id) {
    const selected = route.title
    const tools = el('div', 'detail-controls action-row')
    tools.append(button('← Zurück', back, { focus: 'back' }))
    root.append(tools, status('Titel wird geladen …'))
    try {
      const prior = historyFor(selected)
      const last = prior?.positions[prior.lastEpisode]
      const hint = prior ? {...selected, ...prior.title, isSeries: prior.title.isSeries || selected.isSeries} : selected
      if (prior && (KinoMetadata.disagree(selected,prior.title) || KinoTVGuide.enrich(selected).identityConflict)) hint.identityConflict = true
      detailRequest = new AbortController()
      const raw = route.detail || await (KinoProvider.playableDetail || KinoProvider.detail)(hint, last, detailRequest.signal)
      await KinoTVGuide.ready
      const title = raw && KinoTVGuide.preferredTracks(KinoTVGuide.enrich(raw), selected)
      if (id !== generation) return
      if (!title || typeof title.title !== 'string') throw new Error('Es sind keine Titelangaben verfügbar.')
      route.detail = title
      const episodes = sortedEpisodes(title)
      const history = historyFor(title)
      const latest = history?.positions?.[history.lastEpisode]
      const previousIndex = latest ? episodes.findIndex(episode => episodeKey(episode) === history.lastEpisode) : -1
      const suggested = previousIndex >= 0 ? episodes[previousIndex + (latest.finished ? 1 : 0)] || episodes[previousIndex] :
        latest && title.isSeries ? null : episodes[0]
      if (latest?.finished && previousIndex >= 0) {
        rememberSuccessor(history, episodes)
        persist()
      }
      root.replaceChildren(tools)
      const description = el('div', 'hero-content')
      description.append(el('div', 'badge', title.isSeries ? 'Serie' : 'Film'), el('h1', '',
        title.year ? KinoCore.titleOf(title) || title.title : title.title))
      const facts = [title.year, title.runtime && title.runtime + ' Min.', title.genres?.slice(0, 3).join(' · ')].filter(Boolean)
      if (facts.length) description.append(el('p', 'caption', facts.join('   ·   ')))
      if (title.identityConflict) description.append(el('p', 'caption',
        'Die Titelangaben widersprechen sich. Du kannst den Titel einzeln abspielen.'))
      if (title.playbackProvider) description.append(el('p', 'caption', 'Wiedergabe über ' + title.playbackProvider))
      if (!suggested && latest) description.append(el('p', 'caption', 'Deine zuletzt gesehene Folge ist gerade nicht verfügbar.'))
      if (title.description) description.append(el('p', '', title.description))
      const actions = el('div', 'action-row')
      if (suggested) {
        const position = lastViewed(title, suggested)
        const label = position?.finished ? '↻ Erneut abspielen' : position ? 'Fortsetzen bei ' + timeLabel(position.seconds) :
          title.isSeries && latest?.finished ? '▶ Staffel ' + suggested.season + ' · Folge ' + suggested.episode : '▶ Abspielen'
        const play = button(label, () => navigate({ name: 'player', title, episode: suggested }), {
          className: 'action primary', focus: 'play',
        })
        if (title.isSeries) play.setAttribute('aria-label', label + ', Staffel ' + suggested.season + ' Folge ' + suggested.episode)
        actions.append(play)
        if (!title.identityConflict && KinoFormats.decodeTitle(title.url)) {
          actions.append(button('Together starten', () => void party.start(title, suggested), {focus:'together'}))
        }
      }
      const marked = () => library.bookmarks.some(item => item.url === title.url)
      const bookmark = button(marked() ? '✓ Gemerkt' : '+ Merken', () => {
        if (marked()) library.bookmarks = library.bookmarks.filter(item => item.url !== title.url)
        else library.bookmarks.unshift(storedTitle(title))
        bookmark.textContent = marked() ? '✓ Gemerkt' : '+ Merken'
        bookmark.setAttribute('aria-pressed', String(marked()))
        persist()
      }, { focus: 'bookmark' })
      bookmark.setAttribute('aria-pressed', String(marked()))
      actions.append(bookmark)
      if (history && (history.hidden || canContinue(history))) actions.append(visibilityButton(history))
      description.append(actions)
      const hero = el('section', 'hero')
      hero.append(poster(title), description)
      root.append(hero)
      void design.tint(hero, title)
      if (KinoTVGuide.hasTrailer(title)) {
        const preview = button('Trailer ansehen', () => design.schedule(preview, title, true, hero.querySelector('.poster')), {focus:'preview'})
        preview.setAttribute('aria-pressed', 'false')
        actions.append(preview)
      }
      if (!episodes.length) root.append(message('Derzeit keine Quelle', 'Versuche es später erneut.', () => {
        route.detail = null
        show()
      }))
      else if (title.isSeries) renderEpisodes(title, episodes, (suggested || episodes[0]).season)
      if (!title.isSeries) void renderRelated(title, detailRequest.signal)
      focusKey(route.focus, root.querySelector('[data-focus="play"]') || bookmark)
    } catch (error) {
      if (id !== generation) return
      const saved = historyFor(selected)
      if (saved && (saved.hidden || canContinue(saved))) tools.append(visibilityButton(saved))
      root.replaceChildren(tools, message('Titel konnte nicht geladen werden', errorText(error, 'Prüfe die Internetverbindung.'), show))
      focusKey(route.focus, root.querySelector('[data-focus="retry"]'))
    }
  }

  async function renderRelated(title, signal) {
    const box = el('section','related-rows')
    root.append(box)
    try {
      const rows = await KinoTVGuide.related(title, signal)
      if (!rows || signal.aborted || !box.isConnected) return
      if (rows.parts.length) box.append(headingSection(title.collection || 'Weitere Teile', rail(rows.parts, 'parts')))
      if (rows.suggestions.length) {
        box.append(headingSection('Das könnte dir auch gefallen', rail(rows.suggestions.slice(0, 16),'related')))
      }
    } catch { /* A missing recommendation must never block the player. */ }
  }

  function renderEpisodes(title, episodes, initialSeason) {
    const section = el('section')
    const choices = el('div', 'seasons')
    const episodeGrid = el('div', 'grid episodes')
    const seasons = Array.from(new Set(episodes.map(episode => episode.season)))
    const toolbar = el('div','action-row episodes-header')
    toolbar.append(el('h2', 'section-title', 'Folgen'))
    let together = false
    if (!title.identityConflict && KinoFormats.decodeTitle(title.url)) {
      const mode = button('Folge für Together auswählen', () => {
        together = !together
        mode.setAttribute('aria-pressed',String(together))
        mode.textContent = together ? 'Together aktiv · Zur Einzelwiedergabe' : 'Folge für Together auswählen'
        episodeGrid.classList.toggle('room-selection', together)
      }, {focus:'episode-mode'})
      mode.setAttribute('aria-pressed','false')
      toolbar.append(mode)
    }
    section.append(toolbar)
    if (seasons.length > 1) section.append(choices)
    section.append(episodeGrid)
    root.append(section)
    function select(season) {
      route.season = season
      Array.from(choices.children).forEach(choice => choice.setAttribute('aria-pressed', String(Number(choice.dataset.season) === season)))
      episodeGrid.replaceChildren()
      episodes.filter(episode => episode.season === season).forEach(episode => {
        const saved = lastViewed(title, episode)
        const node = button('Folge ' + episode.episode, () => together ? party.start(title, episode) : navigate({ name: 'player', title, episode }), {
          className: 'episode', focus: 'episode:' + episodeKey(episode),
        })
        if (saved) node.append(el('span', 'caption', saved.finished ? 'Gesehen' : 'Bei ' + timeLabel(saved.seconds)))
        episodeGrid.append(node)
      })
    }
    seasons.forEach(season => {
      const choice = button('Staffel ' + season, () => select(season), { focus: 'season:' + season })
      choice.dataset.season = String(season)
      choices.append(choice)
    })
    select(seasons.includes(route.season) ? route.season : initialSeason)
  }

  function renderSettings() {
    root.append(el('h1', 'page-title', 'Einstellungen'))
    const row = el('div', 'action-row')
    row.append(button(store.profile(), () => navigate({ name: 'profiles' }), { focus: 'profile' }))
    row.append(button('Google-Konto', () => navigate({ name: 'sync' }), { focus: 'sync' }))
    row.append(button('Quellen und Kataloge', () => navigate({ name: 'sources' }), { focus: 'sources' }))
    row.append(button('Netzwerkdiagnose', () => navigate({ name: 'diagnostics' }), { focus: 'diagnose' }))
    row.append(button('Startseite anpassen', () => navigate({name:'layout'}), {focus:'edit-home'}))
    root.append(row)
    const playbackOptions = el('div', 'action-row')
    function preferenceButton(key, label, focus) {
      const control = button('', () => {
        preferences[key] = !preferences[key]
        savePreferences()
        update()
      }, { focus })
      function update() {
        control.textContent = label + ' · ' + (preferences[key] ? 'An' : 'Aus')
        control.setAttribute('aria-pressed', String(preferences[key]))
      }
      update()
      return control
    }
    playbackOptions.append(preferenceButton('autoNext', 'Nächste Folge automatisch', 'auto-next'),
      preferenceButton('autoSkip', 'Intro und Abspann automatisch', 'auto-skip'),
      preferenceButton('rememberQuality', 'Qualität pro Serie merken', 'remember-quality'),
      preferenceButton('startup', 'KinoTix-Startfilm', 'startup'),
      preferenceButton('autoTrailer', 'Trailer automatisch abspielen', 'auto-trailer'))
    const analytics = button('', () => { features.stats(!features.stats()); updateStats() }, {focus:'collect'})
    function updateStats() {
      analytics.textContent = 'Wrapped-Statistik · ' + (features.stats() ? 'An' : 'Aus')
      analytics.setAttribute('aria-pressed',String(features.stats()))
    }
    updateStats()
    playbackOptions.append(analytics)
    root.append(playbackOptions, el('p', 'caption', 'KinoTix 0.4.5 · Samsung TV'))
    root.append(el('p', 'caption', 'Zeitmarken von IntroDB · ODbL. Serieninformationen von TVmaze · CC BY-SA.'))
    focusKey(route.focus, row.querySelector('button'))
  }

  function renderProfiles() {
    root.append(el('h1', 'page-title', 'Profile'))
    root.append(button('← Zurück', back, { focus: 'back' }))
    const choices = el('div', 'action-row')
    for (const name of store.profiles()) {
      const choice = button(name, () => { store.setProfile(name); navigate({ name: 'home' }, { reset: true }) }, { focus: 'profile:' + name })
      choice.setAttribute('aria-pressed', String(name === store.profile()))
      choices.append(choice)
    }
    const form = el('form', 'search-entry')
    const field = el('input')
    field.type = 'text'
    field.placeholder = 'Neues Profil'
    field.maxLength = 40
    field.setAttribute('aria-label', 'Neuer Profilname')
    field.dataset.focus = 'profile-name'
    const submit = button('Profil hinzufügen', () => {}, { focus: 'add-profile' })
    submit.type = 'submit'
    form.append(field, submit)
    form.addEventListener('submit', event => {
      event.preventDefault()
      try {
        store.addProfile(field.value)
        navigate({ name: 'home' }, { reset: true })
      } catch (error) { root.append(status(errorText(error, 'Das Profil konnte nicht hinzugefügt werden.'))) }
    })
    root.append(choices, form,
      el('p', 'caption', 'Mein Profil synchronisiert deinen Wiedergabestand. Weitere Profile speichern ihre Merkliste und ihren Verlauf auf diesem Fernseher.'))
    focusKey(route.focus, choices.querySelector('button'))
  }

  function renderSyncSettings() {
    const tools = el('div', 'action-row detail-controls')
    tools.append(button('← Zurück', back, { focus: 'back' }))
    const section = el('section', 'sync-panel')
    root.append(tools, el('h1', 'page-title', 'Google-Konto'), section)
    const indicator = status(syncState.message || 'Konto wird geprüft …', 'status')
    section.append(indicator)
    refreshSyncSettings = () => {
      const before = [syncState.connected, syncState.awaitingConfirmation, Boolean(syncState.qrUrl)].join('|')
      const after = account.status()
      const next = [after.connected, after.awaitingConfirmation, Boolean(after.qrUrl)].join('|')
      syncState = after
      if (before !== next) show()
      else indicator.textContent = syncState.message || ''
    }
    if (syncState.connected) {
      section.append(el('p', '', syncState.email || 'Google-Konto verbunden'))
      section.append(el('p', '', 'Kataloge, Videolinks und der Wiedergabestand werden mit deinen angemeldeten Geräten synchronisiert.'))
      const refresh = button('Jetzt synchronisieren', () => { void account.exchange() }, { focus: 'sync-now', className: 'action primary' })
      section.append(refresh, button('Abmelden', () => runAccount(() => account.signOut()), { focus: 'sign-out' }))
      focusKey(route.focus, refresh)
    } else if (syncState.awaitingConfirmation) {
      section.append(el('p', '', syncState.email || 'Konto bestätigen'))
      const confirm = button('Mit diesem Konto verbinden', () => runAccount(() => account.confirmSignIn()), { focus: 'confirm-account', className: 'action primary' })
      section.append(confirm, button('Abbrechen', () => runAccount(() => account.cancelSignIn()), { focus: 'cancel-sign-in' }))
      focusKey(route.focus, confirm)
    } else if (syncState.qrUrl) {
      const qr = qrcode(0, 'M')
      qr.addData(syncState.qrUrl)
      qr.make()
      const code = el('div', 'qr-code')
      code.innerHTML = qr.createSvgTag({ cellSize: 6, margin: 4, scalable: true })
      section.append(code, el('p', '', 'Scanne den QR-Code mit deinem Handy und melde dich mit demselben Google-Konto wie auf deinen anderen Geräten an. Bestätige anschließend das Konto hier am Fernseher.'))
      const cancel = button('Abbrechen', () => runAccount(() => account.cancelSignIn()), { focus: 'cancel-sign-in' })
      section.append(cancel)
      focusKey(route.focus, cancel)
    } else {
      section.append(el('p', '', 'Deine Quellen und der Wiedergabestand kommen über dein KinoTix-Konto auf den Fernseher.'))
      const signIn = button('Mit Handy anmelden', () => runAccount(() => account.beginSignIn()), { focus: 'sign-in', className: 'action primary' })
      signIn.disabled = !syncState.configured || syncState.restoring
      section.append(signIn)
      focusKey(route.focus, signIn)
    }
  }

  async function runAccount(operation) {
    const target = generation
    const controls = root.querySelectorAll('button')
    controls.forEach(node => { node.disabled = true })
    try {
      await operation()
      syncState = account.status()
      if (route.name === 'sync' && target === generation) show()
    } catch (error) {
      syncState = account.status()
      if (target === generation) {
        controls.forEach(node => { node.disabled = false })
        root.append(status(errorText(error, 'Das Konto ist gerade nicht erreichbar.'), 'status'))
      }
    }
  }

  function renderSources() {
    root.append(el('h1', 'page-title', 'Quellen und Kataloge'))
    const actions = el('div', 'action-row')
    actions.append(button('← Zurück', back, { focus: 'back' }),
      button('Quelle hinzufügen', () => navigate({ name: 'add-source' }), { focus: 'add-source', className: 'action primary' }))
    root.append(actions)
    const list = el('section', 'source-list')
    for (const source of store.sources()) {
      const item = el('article', 'source-row')
      item.append(el('h2', '', source.name), el('p', 'caption', new URL(source.origin).hostname),
        button('Entfernen', async () => {
          try { await store.removeCatalog(source.id); await account.exchange(); show() }
          catch (error) { root.append(status(errorText(error, 'Die Quelle konnte nicht entfernt werden.'))) }
        }, { focus: 'remove:' + source.id }))
      list.append(item)
    }
    if (!list.children.length) list.append(el('p', '', 'Dein Konto hat noch keinen Katalog.'))
    root.append(list)
    focusKey(route.focus, actions.querySelector('[data-focus="add-source"]'))
  }

  function renderAddSource() {
    root.append(el('h1', 'page-title', 'Quelle hinzufügen'))
    root.append(button('← Zurück', back, { focus: 'back' }))
    const form = el('form', 'source-form')
    const field = el('textarea')
    field.placeholder = 'HTTPS-Videolink, Katalogadresse oder KinoTix-Katalogdatei als JSON'
    field.setAttribute('aria-label', 'Video- oder Katalogquelle')
    field.dataset.focus = 'source-address'
    field.rows = 4
    const report = status('', 'status')
    const submit = button('Quelle übernehmen', () => {}, { focus: 'source-submit', className: 'action primary' })
    submit.type = 'submit'
    form.append(field, submit, report)
    form.addEventListener('submit', async event => {
      event.preventDefault()
      if (submit.disabled) return
      submit.disabled = true
      report.textContent = 'Quelle wird geprüft …'
      try {
        const text = field.value.trim()
        if (text.startsWith('{')) await store.addCatalog(JSON.parse(text))
        else {
          const url = KinoFormats.https(text)
          if (/\.(?:mp4|m4v|webm|mov|ogv|m3u8)$/i.test(url.pathname)) await store.addMedia(url.href)
          else {
            const body = await KinoTransport.text(url.href, { allowedHosts: [url.hostname], maxBytes: 65536 })
            if (!form.isConnected) return
            await store.addCatalog(JSON.parse(body))
          }
        }
        await account.exchange()
        if (form.isConnected) back()
      } catch (error) {
        report.textContent = errorText(error, 'Die Quelle konnte nicht hinzugefügt werden.')
        submit.disabled = false
      }
    })
    root.append(form)
    focusElement(field)
  }

  async function renderDiagnostics(id) {
    root.append(el('h1', 'page-title', 'Netzwerkdiagnose'))
    const tools = el('div', 'action-row')
    const run = button('Erneut prüfen', show, { focus: 'recheck' })
    tools.append(button('← Zurück', back, { focus: 'back' }), run)
    const result = el('section')
    result.append(status('Verbindung wird geprüft …'))
    root.append(tools, result)
    focusKey(route.focus, run)
    try {
      let rows = [{ label: 'Internetstatus', value: navigator.onLine ? 'Online' : 'Offline' }]
      if (typeof window.KinoProvider?.diagnostics === 'function') {
        const extra = await window.KinoProvider.diagnostics()
        rows = rows.concat(Array.isArray(extra) ? extra : Object.keys(extra || {}).map(label => ({ label, value: extra[label] })))
      }
      if (id !== generation) return
      const display = el('dl', 'diag')
      rows.forEach(({ label, value }) => display.append(el('dt', '', String(label)), el('dd', '', String(value))))
      result.replaceChildren(display)
    } catch (error) {
      if (id !== generation) return
      result.replaceChildren(message('Verbindungsprüfung fehlgeschlagen', errorText(error, 'Der Fernseher konnte den Katalog nicht erreichen.')))
    }
  }

  function savePosition(session, finished = session.finished, allowStart = false) {
    if (session.room && !session.room.canSave()) return
    const { video, title, episode } = session
    const duration = Number(video.duration)
    const seconds = Number(video.currentTime)
    if (!session.ready || !Number.isFinite(duration) || duration <= 0 || !Number.isFinite(seconds) || seconds < 1 && !finished && !allowStart) return
    const key = episodeKey(episode)
    let entry = historyFor(title)
    if (!entry) {
      entry = { title: storedTitle(title), positions: {}, updated: 0, hidden: false }
      library.views.push(entry)
    }
    entry.lastEpisode = key
    entry.title = storedTitle(title)
    entry.updated = Math.max(Date.now(), entry.updated + 1)
    entry.hidden = false
    const position = { season: episode.season, episode: episode.episode, seconds, duration, finished, updatedAt: entry.updated }
    entry.positions[key] = position
    if (finished) rememberSuccessor(entry, sortedEpisodes(title))
    else delete entry.successor
    session.lastSave = session.position = seconds
    persist()
    const update = { title: entry.title, ...position }
    void store.recordProgress(update).then(() => account.exchange()).catch(() => {})
  }

  function releasePlayer() {
    if (!playing) return
    const session = playing
    playing = null
    session.tracker?.stop()
    session.requests.abort()
    session.cancelSeek(false)
    activeEpisodeID = null
    savePosition(session)
    session.room?.close()
    sync?.flush()
    clearTimeout(session.deadline)
    clearTimeout(session.controlsTimer)
    clearTimeout(session.sleepTimer)
    clearInterval(session.countdownId)
    if (document.fullscreenElement === session.panel) document.exitFullscreen().catch(() => {})
    if (session.video.native) {
      session.video.close()
      document.documentElement.classList.remove('using-samsung')
    } else {
      session.video.pause()
      session.video.removeAttribute('src')
      session.video.load()
    }
  }

  async function renderPlayer(id) {
    const { title, episode } = route
    const excluded = new Set(route.excluded || [])
    const pref = store.playback?.(title.url) || {}
    if (title.preferredAudio) pref.audio = title.preferredAudio + '/1'
    if (title.preferredSubtitle) pref.text = title.preferredSubtitle + '/1'
    const rememberQuality = title.isSeries && preferences.rememberQuality
    const nextActiveID = KinoFormats.decodeTitle(title.url) ?
      await KinoFormats.episodeID(title.url, episode.season, episode.episode) : title.url
    if (id !== generation) return
    activeEpisodeID = nextActiveID
    const panel = el('section', 'player')
    panel.tabIndex = -1
    const heading = title.title + (title.isSeries ? '  ·  Staffel ' + episode.season + ' Folge ' + episode.episode : '')
    const native = (route.native ?? pref.samsung) && window.KinoTracks?.available()
    const video = native ? KinoTracks.create() : el('video')
    if (native) document.documentElement.classList.add('using-samsung')
    else {
      video.preload = route.together ? 'auto' : 'metadata'
      video.playsInline = true
      video.setAttribute('aria-label', 'Videowiedergabe')
    }
    const overlay = status('Quelle wird geladen …', 'overlay status')
    const countdown = el('aside', 'countdown')
    countdown.hidden = true
    const titleBar = el('header', 'player-title')
    titleBar.append(el('h1', '', heading))
    if (title.playbackProvider) titleBar.append(el('div', 'caption', 'Wiedergabe über ' + title.playbackProvider))
    if (route.nativeFailed) titleBar.append(el('div', 'caption', 'Samsung-Player nicht verfügbar. Standardplayer aktiv.'))
    const position = el('div', 'progress-track')
    const fill = el('span')
    position.append(fill)
    const clock = el('div', 'time')
    const elapsed = el('span', '', '0:00')
    const remaining = el('span', '', '–:––')
    clock.append(elapsed, el('span', '', '◀ oder ▶ zum Spulen gedrückt halten'), remaining)
    const seekPreview = el('aside', 'seek-preview')
    const seekTarget = el('strong')
    seekPreview.append(seekTarget, el('span', '', 'Loslassen zum Springen'))
    seekPreview.hidden = true
    const meter = el('div')
    meter.append(position, clock)
    const controls = el('div', 'player-controls')
    const tools = el('div', 'action-row')
    const play = button('Pause', togglePlayback, { className: 'action primary', focus: 'pause' })
    const qualityButton = button('Beste Qualität', toggleQuality, { focus: 'quality' })
    qualityButton.hidden = true
    const trackMenu = el('div', 'quality-menu track-menu')
    trackMenu.hidden = true
    const trackButton = button('Ton & Untertitel', () => toggleTracks(), {focus:'tracks'})
    trackButton.hidden = true
    const sleepMenu = el('div', 'quality-menu')
    sleepMenu.hidden = true
    const sleep = button('Schlaftimer', () => {
      toggleMenu(sleepMenu, sleep)
    }, { focus: 'sleep' })
    for (const minutes of [0,15,30,45,60,90,-1]) {
      sleepMenu.append(button(minutes === 0 ? 'Aus' : minutes === -1 ? 'Nach dieser Folge' : minutes + ' Minuten', () => {
        sleepDeadline = minutes > 0 ? Date.now() + minutes * 60000 : 0
        sleepAfterEpisode = minutes === -1
        refreshSleepTimer()
        sleepMenu.hidden = true
        focusElement(sleep)
        scheduleHide()
      }, { focus: 'sleep:' + minutes }))
    }
    const availableEpisodes = sortedEpisodes(title)
    const nextIndex = availableEpisodes.findIndex(item => episodeKey(item) === episodeKey(episode)) + 1
    const following = title.isSeries && nextIndex > 0 ? availableEpisodes[nextIndex] : null
    const skip = button('Intro überspringen', () => {
      if (session.undo && Date.now() < session.undo.until) {
        seekTo(session.undo.position, true)
        session.undo = null
        updateSkip()
      } else if (session.activeMarker) {
        session.undo = { position: video.currentTime, until: Date.now() + 7000 }
        session.usedMarkers.add(session.activeMarker.key)
        seekTo(session.activeMarker.range[1])
        session.activeMarker = null
        updateSkip()
      }
    }, { focus: 'skip', className: 'action primary' })
    skip.hidden = true
    const quality = el('div', 'quality-menu')
    quality.hidden = true
    tools.append(button('← Zurück', back, { focus: 'back' }), play,
      button('−10 s', () => seekBy(-10), { focus: 'rewind' }),
      button('+10 s', () => seekBy(10), { focus: 'ahead' }),
      qualityButton, trackButton, skip, sleep)
    if (following) tools.append(button('Nächste Folge', () => session.room ? session.room.next(following) : navigate({
      name: 'player', title, episode: following
    }, { replace: true }), { focus: 'next-episode' }))
    if (typeof panel.requestFullscreen === 'function') {
      tools.append(button('Vollbild', () => {
        if (document.fullscreenElement) document.exitFullscreen().catch(() => {})
        else panel.requestFullscreen().catch(() => {})
      }, { focus: 'fullscreen' }))
    }
    controls.append(meter, tools, quality, sleepMenu, trackMenu)
    panel.append(native ? video.surface : video, titleBar, controls, overlay, countdown, seekPreview)
    root.append(panel)
    focusElement(play)

    let seekGesture = null
    const session = playing = {
      video, panel, title, episode, variants: [], tried: [], selected: null, qualityMode: 'best', ready: false, finished: false,
      preferredAudio:KinoMetadata.language(pref.audio?.split('/')[0]) || title.language,
      lastSave: -5, position: 0, deadline: null, countdownId: null, controlsTimer: null, playing: false,
      showControls, handleMediaKey, setPlayback, seekTo, beginSeek, finishSeek, cancelSeek, closeMenu,
      seeking: () => Boolean(seekGesture), armDeadline, clearLoading: () => { clearDeadline(); overlay.hidden = true },
      requests: new AbortController(), more:false, waitingForSource:false, recovering:false,
      markers: {}, usedMarkers: new Set(), activeMarker: null, undo: null, manualSeekTarget: null,
    }
    panel.addEventListener('focusout', () => cancelSeek())
    panel.addEventListener('pointerdown', () => { cancelSeek(); showControls() })
    panel.addEventListener('pointermove', () => showControls())
    panel.addEventListener('fullscreenchange', () => showControls())
    const saved = lastViewed(title, episode)
    session.position = route.position ?? (saved && !saved.finished ? saved.seconds : 0)
    session.playing = route.startPlaying !== false
    if (route.together) {
      session.playing = false
      session.room = party.attach(session, tools)
      if (!session.room) { party.dismiss(); return }
    }
    session.tracker = features.track(session)
    const adaptive = KinoAdaptive.create({session,features,swap:(variant,shouldPlay) => {
      session.tried = []
      load(variant,shouldPlay)
    }})
    let reopenTracks = route.openTracks
    for (const list of [video.audioTracks, video.textTracks]) {
      for (const event of ['addtrack','removetrack']) list?.addEventListener?.(event, () => {
        if (playing !== session || !session.ready) return
        window.KinoTracks?.restore(video, pref)
        refreshTrackButton()
        if (!trackMenu.hidden) buildTracks()
      }, {signal:session.requests.signal})
    }
    refreshSleepTimer()
    function refreshSleepTimer() {
      clearTimeout(session.sleepTimer)
      const remaining = sleepDeadline - Date.now()
      if (sleepDeadline && remaining > 0) {
        sleep.textContent = 'Timer · ' + Math.ceil(remaining / 60000) + ' Min.'
        session.sleepTimer = setTimeout(refreshSleepTimer, remaining)
        return
      }
      sleep.textContent = sleepAfterEpisode ? 'Timer · Folgenende' : 'Schlaftimer'
      if (sleepDeadline) {
        sleepDeadline = 0
        clearInterval(session.countdownId)
        countdown.hidden = true
        setPlayback(false)
        showControls()
      }
    }
    video.addEventListener('loadedmetadata', async () => {
      if (playing !== session || !session.selected) return
      if (session.room) {
        // A valid audio track also produces loadedmetadata and canplay. Delay
        // confirmation until this exact source has a picture. Allow AVPlay
        // and adaptive streams to deliver their track descriptions later.
        const variant = session.selected
        let missingSince = null
        while (!KinoTracks.hasVideo(video)) {
          if (native ? video.buffering : video.readyState < 3) missingSince = null
          else missingSince ??= performance.now()
          if (missingSince !== null && performance.now() - missingSince >= 1250) {
            if (native) switchRenderer(false, true)
            else {
              session.videoMissing = true
              useFallback()
            }
            return
          }
          await new Promise(done => setTimeout(done,125))
          if (playing !== session || session.selected !== variant || session.waitingForSource || session.recovering) return
        }
      }
      if (!adaptive.validate()) return
      if (session.expectedLength && (!Number.isFinite(video.duration) ||
          Math.abs(session.expectedLength - video.duration) > Math.min(2, Math.max(.5, session.expectedLength*.001)))) {
        useFallback()
        return
      }
      session.expectedLength = 0
      if (session.position > 0 && Number.isFinite(video.duration)) {
        video.currentTime = Math.min(session.position, Math.max(0, video.duration - .25))
      }
      session.ready = true
      window.KinoTracks?.restore(video, pref)
      refreshTrackButton()
      setPlayback(session.room ? false : session.playing, true)
      if (session.room && (native || video.readyState >= 3)) session.room.playable()
      if (reopenTracks) {
        reopenTracks = false
        if (!trackButton.hidden) toggleTracks()
      }
    })
    video.addEventListener('canplay', () => { if (playing === session) session.room?.playable() })
    video.addEventListener('timeupdate', () => {
      if (playing !== session || seekGesture) return
      displayPosition(video.currentTime)
      updateSkip()
      if (Math.abs(video.currentTime - session.lastSave) >= 5) savePosition(session)
    })
    video.addEventListener('playing', () => {
      if (playing !== session || !session.selected) return
      clearDeadline()
      overlay.hidden = true
      session.room?.playable()
      refreshTrackButton()
      play.textContent = 'Pause'
      scheduleHide()
      sync?.flush()
    })
    video.addEventListener('pause', () => {
      if (playing !== session || !session.ready || !video.paused || seekGesture?.pausedForPreview) return
      clearDeadline()
      play.textContent = '▶ Abspielen'
      savePosition(session)
      showControls()
      sync?.flush()
    })
    video.addEventListener('waiting', () => {
      if (playing !== session || !session.playing || seekGesture?.pausedForPreview) return
      overlay.hidden = false
      overlay.textContent = 'Wird geladen …'
      session.room?.wait()
      armDeadline(9500)
    })
    video.addEventListener('error', () => {
      if (playing !== session || !session.selected) return
      if (native) switchRenderer(false, true)
      else useFallback()
    })
    video.addEventListener('ended', () => {
      if (playing !== session) return
      cancelSeek(false)
      session.finished = true
      session.playing = false
      play.textContent = '↻ Erneut abspielen'
      showControls()
      savePosition(session, true)
      sync?.flush()
      const episodes = sortedEpisodes(title)
      const index = episodes.findIndex(value => episodeKey(value) === episodeKey(episode))
      const next = title.isSeries && episodes[index + 1]
      if (sleepAfterEpisode) { sleepAfterEpisode = false; refreshSleepTimer(); return }
      if (next && preferences.autoNext && (!session.room || session.room.isHost())) nextEpisode(next)
    })

    function requestMarkers() {
      if (typeof KinoProvider.markers !== 'function') return
      void KinoProvider.markers(title, episode).then(markers => {
        if (playing === session) { session.markers = markers; updateSkip() }
      }).catch(() => {})
    }

    function updateSkip() {
      if (playing !== session || !session.ready || seekGesture) return
      const now = video.currentTime
      const duration = video.duration
      const labels = { intro: 'Intro überspringen', recap: 'Rückblick überspringen', outro: 'Abspann überspringen' }
      if (session.undo && Date.now() < session.undo.until) {
        skip.textContent = 'Sprung rückgängig'
        skip.hidden = false
        return
      }
      session.undo = null
      session.activeMarker = null
      for (const name of ['recap','intro','outro']) {
        const range = session.markers[name]
        if (!Array.isArray(range) || range.length !== 2 || !range.every(Number.isFinite) ||
            range[0] < 0 || range[1] <= range[0] || !Number.isFinite(duration) || range[1] > duration + 2 ||
            name === 'outro' && range[0] < duration / 2) continue
        const post = session.markers.post_credits
        let parts = [range]
        if (name === 'outro' && Array.isArray(post) && post.length === 2 && post.every(Number.isFinite) &&
            post[0] >= 0 && post[1] > post[0] && post[0] < range[1] && post[1] > range[0]) {
          parts = [[range[0], Math.min(range[1], post[0])], [Math.max(range[0], post[1]), range[1]]]
        }
        const segment = parts.find(part => part[1] > part[0] && now >= part[0] && now < part[1])
        if (!segment) continue
        const key = name + ':' + segment[0]
        const end = segment[1]
        const manualLanding = session.manualSeekTarget !== null &&
          session.manualSeekTarget >= segment[0] && session.manualSeekTarget < end
        if (!manualLanding && session.usedMarkers.has(key)) continue
        session.activeMarker = { name, key, range: segment }
        if (preferences.autoSkip && !session.room && !manualLanding && name !== 'recap' && !video.paused) {
          session.usedMarkers.add(key)
          session.undo = { position: now, until: Date.now() + 7000 }
          seekTo(end)
          showControls()
          skip.textContent = 'Sprung rückgängig'
        } else skip.textContent = labels[name]
        skip.hidden = false
        return
      }
      if (document.activeElement === skip) focusElement(play)
      skip.hidden = true
    }

    function updateVariants(received, more) {
      if (id !== generation || playing !== session || session.recovering) return
      session.more = more
      session.variants = (Array.isArray(received) ? received : []).map((item, index) => ({
        url: safeURL(item.url), height: Number(item.height) || 0,
        source: Number.isInteger(item.source) ? item.source : 0,
        group:item.group || 'default',
        language:item.language || (item.languages ? '' : title.language) || '',
        languages:item.languages || (item.language ? [item.language] : title.languages),
        edition:item.edition || title.edition || '', bitrate:Number(item.bitrate) || 0, adaptive:item.adaptive === true,
        sourceName: item.sourceName || 'Quelle ' + (index + 1)
      })).filter(item => item.url).sort((a,b) => b.height - a.height || a.source - b.source)
      qualityButton.hidden = session.variants.length < 2 && !session.variants.some(KinoAdaptive.adaptive)
      if (session.selected) updateQualityLabel(session.selected)
      if (!quality.hidden && session.variants.length) {
        const selected = quality.contains(document.activeElement) && document.activeElement.dataset.focus
        buildQuality()
        if (selected) focusKey(selected, quality.querySelector('button'))
      }
      if (session.waitingForSource) useFallback()
    }

    function autoVariant() {
      return adaptive.initial(session.variants,session.selected || adaptive.first(session.variants))
    }

    try {
      const suggested = await adaptive.prepare()
      if (id !== generation || playing !== session) return
      const manual = route.manualHeight != null || rememberQuality && pref.mode === 'manual'
      const preferredHeight = manual ? route.manualHeight ?? pref.height : 0
      const received = await window.KinoProvider.sources(episode, {
        signal:session.requests.signal, preferredHeight, preferredSource:manual ? pref.source : suggested,
        preferredAudio:session.preferredAudio, preferredEdition:title.edition,
        onUpdate:updateVariants, onFailure:adaptive.noteFailure,
      })
      if (id !== generation || playing !== session) return
      if (!session.variants.length) updateVariants(received, false)
      if (!session.variants.length) throw new Error('Für diese Auswahl ist gerade keine abspielbare Quelle verfügbar.')
      let first = adaptive.first(session.variants,suggested)
      if (manual) {
        const available = session.variants.filter(row => row.height === preferredHeight)
        const exact = adaptive.first(available,pref.source)
        if (!exact && preferredHeight != null) {
          session.qualityMode = 'manual'
          session.manualHeight = preferredHeight
          if (session.more) {
            session.waitingForSource = true
            overlay.textContent = 'Gewählte Auflösung wird gesucht …'
            requestMarkers()
            return
          }
          void tryCatalog('Die manuelle Qualität ist nicht verfügbar. Wähle eine andere Stufe oder versuche es erneut.')
          return
        }
        if (exact) {
          first = exact
          session.manualHeight = preferredHeight
          session.qualityMode = 'manual'
        }
      } else if (rememberQuality && pref.mode === 'auto' || KinoAdaptive.adaptive(first)) {
        first = adaptive.initial(session.variants,first)
        session.qualityMode = 'auto'
      }
      const previous = session.variants.find(row => row.url === route.selectedURL)
      if (previous) { first = previous; session.qualityMode = route.mode || 'best' }
      if (session.qualityMode === 'manual') session.manualHeight = first.height
      session.expectedLength = route.expectedLength
      load(first, session.playing)
      requestMarkers()
    } catch (error) {
      if (id !== generation || playing !== session) return
      void tryCatalog(errorText(error, 'Die Videoquelle ist nicht verfügbar.'))
    }

    function load(variant, shouldPlay) {
      session.tracker?.stop()
      cancelSeek(false)
      clearDeadline()
      session.waitingForSource = false
      if (session.ready && Number.isFinite(video.currentTime) && video.currentTime > 0) session.position = video.currentTime
      session.ready = false
      session.selected = variant
      session.videoMissing = false
      adaptive.use(variant)
      session.room?.loadingMedia()
      trackMenu.hidden = true
      trackButton.hidden = true
      session.playing = shouldPlay
      play.disabled = false
      session.tried.push(variant.url)
      overlay.hidden = false
      overlay.textContent = 'Quelle wird geladen …'
      showControls()
      updateQualityLabel(variant)
      if (native) video.adaptive = KinoAdaptive.adaptive(variant)
      video.src = variant.url
      video.load()
      armDeadline(18000)
    }

    function useFallback() {
      if (playing !== session || session.recovering) return
      clearDeadline()
      if (!session.waitingForSource) adaptive.failure()
      if (session.ready && Number.isFinite(video.duration)) session.expectedLength = video.duration
      const version = activeVersion()
      const compatible = session.variants.filter(variant => !session.tried.includes(variant.url) && !adaptive.rejected(variant) &&
        KinoAdaptive.compatible(version,variant) &&
        (session.qualityMode !== 'manual' || variant.height === session.manualHeight))
      const candidate = adaptive.first(compatible)
      if (candidate) {
        if (session.qualityMode !== 'manual') session.qualityMode = 'auto'
        load(candidate, session.playing)
      } else if (session.more) {
        session.waitingForSource = true
        overlay.hidden = false
        overlay.textContent = 'Weitere Quellen werden geladen …'
      } else void tryCatalog(session.qualityMode === 'manual' ?
        'Die manuelle Qualität ist gerade nicht verfügbar. Wähle eine andere Qualität oder versuche es erneut.' :
        'Die verfügbaren Quellen konnten nicht abgespielt werden.')
    }

    function activeVersion() {
      const selected = session.selected || title
      const language = selected.languages?.includes(session.preferredAudio) ? session.preferredAudio : selected.language
      return {language, edition:selected.edition}
    }

    async function tryCatalog(reason) {
      if (session.recovering || playing !== session) return
      const primary = KinoFormats.decodeTitle(title.url)
      if (!primary || !KinoProvider.alternate) { showPlaybackError(reason); return }
      session.recovering = true
      clearDeadline()
      session.waitingForSource = false
      excluded.add(episode.catalogId || title.playbackCatalogId || primary.id)
      if (session.ready && video.currentTime > 0) session.position = video.currentTime
      savePosition(session)
      session.ready = false
      const version = activeVersion()
      session.selected = null
      session.room?.loadingMedia()
      video.pause()
      overlay.hidden = false
      overlay.textContent = 'Weitere Kataloge werden geprüft …'
      let alternative
      try { alternative = await KinoProvider.alternate({...title,...version}, episode, [...excluded], session.requests.signal) }
      catch { /* Preserve the original playback failure. */ }
      if (id !== generation || playing !== session) return
      const match = alternative?.episodes.find(row => episodeKey(row) === episodeKey(episode))
      if (!match || alternative.url !== title.url || excluded.has(alternative.playbackCatalogId)) {
        session.recovering = false
        showPlaybackError(reason)
        return
      }
      navigate({name:'player', title:{...alternative,preferredAudio:version.language,preferredSubtitle:title.preferredSubtitle},
        episode:match, position:session.position, together:route.together,
        manualHeight:session.qualityMode === 'manual' ? session.manualHeight : undefined, expectedLength:session.expectedLength,
        startPlaying:session.playing, excluded:[...excluded]}, {replace:true})
    }

    function clearDeadline() {
      clearTimeout(session.deadline)
      session.deadline = null
    }

    function armDeadline(delay) {
      if (session.deadline !== null) return
      session.deadline = setTimeout(() => {
        if (playing !== session) return
        if (native) { switchRenderer(false, true); return }
        useFallback()
      }, delay)
    }

    function showPlaybackError(text) {
      cancelSeek(false)
      clearDeadline()
      if (session.ready) session.position = video.currentTime
      savePosition(session)
      session.ready = false
      session.playing = false
      session.selected = null
      video.pause()
      play.disabled = true
      // A single replacement resolution still needs a reachable manual choice.
      if (session.variants.length) qualityButton.hidden = false
      overlay.hidden = false
      overlay.replaceChildren(el('p', '', text), button('Erneut versuchen', showPlayer, { className: 'action primary', focus: 'retry' }))
      showControls()
      focusElement(overlay.querySelector('button'))
      session.room?.failed()
    }

    function showPlayer() {
      navigate({ name: 'player', title, episode, together:route.together, position:session.position,
        manualHeight:session.qualityMode === 'manual' ? session.manualHeight : undefined }, { replace: true })
    }

    function scheduleHide() {
      clearTimeout(session.controlsTimer)
      if (playing !== session || seekGesture || video.paused || !quality.hidden || !sleepMenu.hidden || !trackMenu.hidden || !countdown.hidden) return
      session.controlsTimer = setTimeout(() => {
        if (playing !== session || video.paused) return
        if (controls.contains(document.activeElement)) panel.focus({ preventScroll: true })
        titleBar.hidden = true
        controls.hidden = true
      }, playerControlsTimeout)
    }

    function showControls() {
      if (playing !== session) return false
      const wasHidden = controls.hidden
      titleBar.hidden = false
      controls.hidden = false
      if (wasHidden && !play.disabled) focusElement(play)
      scheduleHide()
      return wasHidden
    }

    function handleMediaKey(key) {
      if (key === 'MediaStop') {
        back()
        return
      }
      showControls()
      if (key === 'MediaPlayPause' || key === 'MediaPlay' && video.paused) togglePlayback()
      else if (key === 'MediaPause' && !video.paused) togglePlayback()
    }

    function togglePlayback() {
      if (!session.selected) return
      setPlayback(session.ready ? video.paused : !session.playing)
    }

    function setPlayback(shouldPlay, fromRoom = false) {
      if (session.room && !fromRoom) { session.room.direct(shouldPlay ? 'play' : 'pause', video.currentTime); return }
      cancelSeek(false)
      session.playing = shouldPlay
      if (!session.ready) return
      if (shouldPlay) {
        if (session.finished) {
          clearInterval(session.countdownId)
          countdown.hidden = true
          session.finished = false
          session.manualSeekTarget = null
          video.currentTime = 0
        }
        const selected = session.selected
        armDeadline(18000)
        void video.play().catch(() => {
          if (playing !== session || session.selected !== selected || !session.playing || !video.paused ||
              seekGesture?.pausedForPreview) return
          if (native) { switchRenderer(false, true); return }
          clearDeadline()
          session.playing = false
          overlay.hidden = false
          overlay.textContent = 'Drücke Abspielen, um zu starten.'
          play.textContent = '▶ Abspielen'
          showControls()
        })
      } else {
        clearDeadline()
        video.pause()
        overlay.hidden = true
        play.textContent = '▶ Abspielen'
      }
    }

    function displayPosition(seconds) {
      elapsed.textContent = timeLabel(seconds)
      if (Number.isFinite(video.duration) && video.duration > 0) {
        remaining.textContent = timeLabel(video.duration)
        fill.style.width = Math.min(100, Math.max(0, seconds / video.duration * 100)) + '%'
      }
    }

    function clampPosition(seconds) {
      return Math.max(0, Math.min(seconds, video.duration - .25))
    }

    function gesturePosition(gesture, now) {
      const seconds = Math.max(0, (now - gesture.start - seekHoldDelay) / 1000)
      const advance = 10 + Math.floor(20 * Math.min(seconds, 1.5) +
        60 * Math.min(Math.max(0, seconds - 1.5), 2) + 180 * Math.max(0, seconds - 3.5))
      return clampPosition(gesture.origin + gesture.direction * advance)
    }

    function pauseForPreview(gesture) {
      if (session.room) return
      if (!video.paused) {
        gesture.pausedForPreview = true
        clearDeadline()
        video.pause()
      }
    }

    function drawSeekPreview() {
      const gesture = seekGesture
      if (!gesture) return
      const now = performance.now()
      // Recover from a remote disconnect where the final keyup never arrives.
      if (now - gesture.start >= 120000) { cancelSeek(); return }
      pauseForPreview(gesture)
      gesture.target = gesturePosition(gesture, now)
      seekTarget.textContent = (gesture.direction > 0 ? '▶▶  ' : '◀◀  ') + timeLabel(gesture.target)
      seekPreview.hidden = false
      displayPosition(gesture.target)
      gesture.timer = setTimeout(drawSeekPreview, 100)
    }

    function cancelSeek(resume = true) {
      if (!seekGesture) return false
      const resumePlayback = resume && seekGesture.pausedForPreview
      clearTimeout(seekGesture.timer)
      seekGesture = null
      seekPreview.hidden = true
      displayPosition(video.currentTime)
      scheduleHide()
      if (resumePlayback) setPlayback(true)
      return true
    }

    function seekKeyGroup(key) {
      // Some Samsung remotes report a distinct track key when holding FF/REW.
      return mediaSeekDirection[key] ? 'media:' + mediaSeekDirection[key] : key
    }

    function beginSeek(key, event) {
      if (!session.ready || !Number.isFinite(video.duration) || video.duration <= 0 ||
          !quality.hidden || !sleepMenu.hidden || !trackMenu.hidden || !countdown.hidden) return false
      const horizontal = key === 'ArrowLeft' || key === 'ArrowRight'
      let direction = mediaSeekDirection[key]
      if (horizontal) direction = key === 'ArrowRight' ? 1 : -1
      if (key === 'Enter') {
        const focus = document.activeElement?.dataset.focus
        if (!controls.hidden && (focus === 'rewind' || focus === 'ahead')) direction = focus === 'ahead' ? 1 : -1
      }
      if (!direction) return false
      const group = seekKeyGroup(key)
      const now = performance.now()
      const longKey = key === 'MediaTrackPrevious' || key === 'MediaTrackNext'
      if (seekGesture?.group === group) {
        if (longKey && seekPreview.hidden) {
          clearTimeout(seekGesture.timer)
          seekGesture.start = now - seekHoldDelay
          drawSeekPreview()
        }
        return true
      }
      if (event.repeat) return true
      const reversing = seekGesture && !seekPreview.hidden
      const origin = reversing ? seekGesture.target : video.currentTime
      const pausedForPreview = Boolean(seekGesture?.pausedForPreview)
      cancelSeek(false)
      const hidden = showControls()
      const held = longKey || reversing
      seekGesture = {
        group, direction, origin, start: held ? now - seekHoldDelay : now,
        navigateOnTap: horizontal && !hidden, pausedForPreview, target: null, timer: null,
      }
      clearTimeout(session.controlsTimer)
      if (held) drawSeekPreview()
      else {
        // Keep the next-episode countdown from taking over a rewind near the credits.
        if (video.duration - video.currentTime <= 1) pauseForPreview(seekGesture)
        seekGesture.timer = setTimeout(drawSeekPreview, seekHoldDelay)
      }
      return true
    }

    function finishSeek(key) {
      if (!seekGesture || seekGesture.group !== seekKeyGroup(key)) return false
      const gesture = seekGesture
      const now = performance.now()
      const navigateOnTap = gesture.navigateOnTap && seekPreview.hidden && now - gesture.start < seekHoldDelay
      const target = gesture.target ?? gesturePosition(gesture, now)
      cancelSeek(false)
      if (navigateOnTap) focusDirectional(key, false)
      else seekTo(target, true)
      if (gesture.pausedForPreview) setPlayback(true)
      return true
    }

    function seekBy(offset) {
      if (!session.ready || !Number.isFinite(video.duration)) return
      seekTo(video.currentTime + offset, true)
    }

    function seekTo(seconds, manual = false, fromRoom = false) {
      if (session.room && !fromRoom) { session.room.direct('seek', seconds); return }
      session.position = Math.max(0, seconds)
      if (!session.ready || !Number.isFinite(video.duration)) return
      session.position = clampPosition(session.position)
      session.manualSeekTarget = manual ? session.position : null
      if (manual) session.undo = null
      session.tracker?.flush()
      adaptive.seek()
      if (session.finished) {
        session.finished = false
        play.textContent = '▶ Abspielen'
      }
      video.currentTime = session.position
      displayPosition(session.position)
      savePosition(session, false, true)
      sync?.flush()
    }

    function refreshTrackButton() {
      const api = window.KinoTracks
      trackButton.hidden = !api || !session.ready || (!api.available() &&
        api.tracks(video, 'audio').length < 2 && !api.tracks(video, 'text').length)
    }

    function rememberTracks(settings) {
      Object.assign(pref, settings)
      try { store.rememberPlayback(title.url, settings) } catch { /* The selection is still active. */ }
    }

    function switchRenderer(useSamsung, failed = false) {
      if (playing !== session || !session.selected) return
      const position = session.ready && video.currentTime > 0 ? video.currentTime : session.position
      rememberTracks({samsung:useSamsung})
      navigate({name:'player', title, episode, position, selectedURL:session.selected.url, together:route.together,
        mode:session.qualityMode, startPlaying:session.playing, excluded:[...excluded],
        manualHeight:session.qualityMode === 'manual' ? session.manualHeight : undefined,
        expectedLength:session.ready && Number.isFinite(video.duration) ? video.duration : session.expectedLength,
        native:useSamsung, nativeFailed:failed, openTracks:!failed}, {replace:true})
    }

    function buildTracks() {
      const focused = trackMenu.contains(document.activeElement) && document.activeElement.dataset.focus
      trackMenu.replaceChildren()
      const info = el('p', 'caption')
      for (const kind of ['audio','text']) {
        const rows = KinoTracks.tracks(video, kind)
        const audio = kind === 'audio'
        const group = el('div', 'track-group')
        group.append(el('strong', '', audio ? 'Tonspur' : 'Untertitel'))
        if (!rows.length) group.append(el('span','caption', audio ? 'Standardton' : 'Keine Spur verfügbar'))
        if (!audio && rows.length) rows.unshift({index:-1,key:'off',label:'Aus',active:!rows.some(row => row.active)})
        for (const row of rows) {
          const option = button(row.label, () => {
            try {
              KinoTracks.select(video, kind, row.index)
              if (audio && row.lang) session.preferredAudio = row.lang
              rememberTracks({[kind]:row.key})
              if (native && video.pending[kind] != null) {
                buildTracks()
                trackMenu.querySelector('.track-info').textContent = 'Wird beim Fortsetzen aktiviert.'
              } else closeMenu()
            } catch { info.textContent = 'Diese Spur ist für das Video nicht verfügbar.' }
          }, {focus:'track:' + kind + ':' + row.index})
          option.setAttribute('aria-pressed', String(row.active))
          group.append(option)
        }
        trackMenu.append(group)
      }
      if (KinoTracks.available()) {
        const renderer = button(native ? 'Zum Standardplayer' : 'Weitere Spuren mit Samsung-Player prüfen',
          () => switchRenderer(!native), {focus:'switch-renderer'})
        trackMenu.append(renderer)
      }
      info.classList.add('track-info')
      trackMenu.append(info)
      if (focused) focusKey(focused, trackMenu.querySelector('button') || trackButton)
    }

    function toggleTracks() {
      if (trackMenu.hidden) buildTracks()
      toggleMenu(trackMenu, trackButton)
    }

    function closeMenu() {
      for (const [menu, trigger] of [[quality,qualityButton],[sleepMenu,sleep],[trackMenu,trackButton]]) {
        if (menu.hidden) continue
        menu.hidden = true
        focusElement(trigger.hidden ? play : trigger)
        scheduleHide()
        return true
      }
      if (countdown.hidden) return false
      clearInterval(session.countdownId)
      countdown.hidden = true
      focusElement(play)
      return true
    }

    function toggleMenu(menu, trigger) {
      if (!menu.hidden) { closeMenu(); return }
      for (const other of [quality,sleepMenu,trackMenu]) other.hidden = other !== menu
      showControls()
      focusElement(menu.querySelector('[aria-pressed="true"]') || menu.querySelector('button') || trigger)
      scheduleHide()
    }

    function toggleQuality() {
      if (quality.hidden) buildQuality()
      toggleMenu(quality, qualityButton)
    }

    function buildQuality() {
      quality.replaceChildren()
      function choice(label, mode, variant) {
        const siblings = session.variants.filter(row => row.source === variant.source && row.height === variant.height)
        const option = button(label, () => {
          quality.hidden = true
          session.qualityMode = mode
          session.manualHeight = mode === 'manual' ? variant.height : undefined
          session.expectedLength = 0
          adaptive.clear()
          if (rememberQuality) {
            try { store.rememberPlayback(title.url, {mode, height:variant.height, source:variant.source}) }
            catch { /* Keep this selection for the current video. */ }
          }
          session.tried = []
          if (session.selected?.url === variant.url) {
            session.tried.push(variant.url)
            updateQualityLabel(variant)
          } else load(variant, session.playing)
          focusElement(qualityButton)
          scheduleHide()
        }, {focus: 'quality:' + (mode === 'manual' ? variant.source + ':' + variant.height + ':' + siblings.indexOf(variant) : mode)})
        option.setAttribute('aria-pressed', String(session.qualityMode === mode &&
          (mode !== 'manual' || session.selected?.url === variant.url)))
        quality.append(option)
      }
      if (!session.variants.every(KinoAdaptive.adaptive)) {
        const best = session.variants.find(row=>KinoAdaptive.compatible(activeVersion(),row))
        choice('Beste Qualität', 'best', best || session.selected || adaptive.first(session.variants))
      }
      choice('Automatisch', 'auto', autoVariant())
      for (const variant of session.variants) {
        if (KinoAdaptive.adaptive(variant) && session.variants.length === 1) continue
        choice(qualityLabel(variant), 'manual', variant)
      }
    }

    function updateQualityLabel(variant) {
      qualityButton.textContent = session.qualityMode === 'best' ? 'Beste Qualität' :
        session.qualityMode === 'auto' ? 'Qualität: Auto' : 'Qualität: ' + qualityLabel(variant)
    }

    function qualityLabel(variant) {
      const differing = field => session.variants.some(row=>row[field] !== variant[field])
      const label = [variant.height ? variant.height + 'p' : 'Original',
        differing('language') && variant.language?.toUpperCase(),differing('edition') && variant.edition].filter(Boolean).join(' · ')
      const same = session.variants.filter(row => row.height === variant.height)
      if (same.length < 2) return label
      const siblings = same.filter(row => row.source === variant.source)
      const suffix = siblings.length > 1 ? ' · ' + (siblings.findIndex(row => row.url === variant.url) + 1) : ''
      return label + ' · ' + variant.sourceName + suffix
    }

    function nextEpisode(next) {
      let seconds = 8
      const heading = el('h2', '')
      const tick = () => { heading.textContent = 'Nächste Folge in ' + seconds + ' s' }
      const open = () => {
        clearInterval(session.countdownId)
        if (session.room) { countdown.hidden = true; void session.room.next(next) }
        else navigate({ name: 'player', title, episode: next }, { replace: true })
      }
      const actions = el('div', 'action-row')
      actions.append(button('Jetzt abspielen', open, { className: 'action primary', focus: 'play-next' }),
        button('Abbrechen', () => {
          clearInterval(session.countdownId)
          countdown.hidden = true
          focusElement(play)
        }, { focus: 'cancel-next' }))
      countdown.replaceChildren(heading, actions)
      countdown.hidden = false
      tick()
      focusElement(actions.querySelector('button'))
      session.countdownId = setInterval(() => {
        seconds--
        if (seconds <= 0) open()
        else tick()
      }, 1000)
    }
  }

  function focusDirectional(direction, includeOffscreen) {
    const directionVector = arrows[direction]
    const active = document.activeElement
    const grid = active?.parentElement
    if (directionVector[0] && grid?.classList.contains('rail')) {
      focusElement(directionVector[0] > 0 ? active.nextElementSibling : active.previousElementSibling)
      return
    }
    if (!includeOffscreen && directionVector[1] && grid?.classList.contains('grid') && !grid.classList.contains('rail')) {
      const cells = Array.from(grid.children)
      const columns = getComputedStyle(grid).gridTemplateColumns.split(' ').length
      const index = cells.indexOf(active)
      const row = Math.floor(index / columns) + directionVector[1]
      if (row >= 0 && row * columns < cells.length) {
        focusElement(cells[Math.min(row * columns + index % columns, cells.length - 1)])
        return
      }
    }
    const candidates = Array.from(document.querySelectorAll('button:enabled, input:enabled, textarea:enabled')).filter(node => {
      return node !== active && node.getClientRects().length && !node.closest('[hidden],[inert]')
        && (!playing?.room?.visible() || node.closest('.room-overlay'))
        && (!document.fullscreenElement || document.fullscreenElement.contains(node))
    })
    if (!active || active === document.body) {
      focusElement(candidates[0])
      return
    }
    const current = active.getBoundingClientRect()
    const x = current.x + current.width / 2
    const y = current.y + current.height / 2
    const score = candidates.map(node => {
      const box = node.getBoundingClientRect()
      if (!includeOffscreen && (box.bottom < 0 || box.top > window.innerHeight)) return null
      const dx = box.x + box.width / 2 - x
      const dy = box.y + box.height / 2 - y
      const primary = dx * directionVector[0] + dy * directionVector[1]
      const offset = Math.abs(dx * directionVector[1] + dy * directionVector[0])
      return primary > 5 ? { node, rank: primary + offset * 2.85 } : null
    }).filter(Boolean).sort((a, b) => a.rank - b.rank)
    if (score.length) focusElement(score[0].node)
    else if (!includeOffscreen) focusDirectional(direction, true)
  }

  document.addEventListener('keydown', event => {
    const key = keyNames[event.keyCode] || event.key
    const session = playing
    const backKey = ['Escape', 'Back', 'GoBack', 'BrowserBack'].includes(key)
    if (session?.room?.key(event, key)) { event.preventDefault(); return }
    if (!session?.room?.visible() && session?.beginSeek(key, event)) {
      event.preventDefault()
      return
    }
    if (session?.cancelSeek() && backKey) {
      event.preventDefault()
      return
    }
    if (session && !session.room?.visible() && (key === 'Enter' || arrows[key])) {
      if (key === 'Enter' && event.repeat) {
        event.preventDefault()
        return
      }
      if (session.showControls()) {
        event.preventDefault()
        return
      }
    }
    if (arrows[key]) {
      if (['INPUT', 'TEXTAREA'].includes(event.target.tagName) && (key === 'ArrowLeft' || key === 'ArrowRight')) return
      event.preventDefault()
      focusDirectional(key, false)
      return
    }
    if (backKey) {
      if (route.name === 'home' && !document.fullscreenElement) return
      event.preventDefault()
      back()
      return
    }
    if (key === 'Enter' && event.target.tagName === 'BUTTON' && !event.repeat) {
      event.preventDefault()
      event.target.click()
      return
    }
    if (!session || !session.selected) return
    if (['MediaPlayPause', 'MediaPlay', 'MediaPause', 'MediaStop'].includes(key)) {
      event.preventDefault()
      if (!event.repeat) session.handleMediaKey(key)
    }
  })
  document.addEventListener('keyup', event => {
    if (playing?.finishSeek(keyNames[event.keyCode] || event.key)) event.preventDefault()
  })
  document.getElementById('chrome').addEventListener('click', event => {
    const target = event.target.closest('[data-action]')
    if (target) navigate({ name: target.dataset.action }, { reset: true })
  })
  function hidePlayer() {
    if (playing) { playing.cancelSeek(); playing.tracker?.stop(); savePosition(playing) }
  }
  window.addEventListener('blur', () => playing?.cancelSeek())
  window.addEventListener('pagehide', hidePlayer)
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hidePlayer()
    else features?.schedule(300)
  })
  window.addEventListener('online', () => features?.schedule(300))
  store = KinoLibrary.create({
    getActive: () => activeEpisodeID,
    onChange: () => {
      library = store.view()
      features?.activate()
      catalog = null
      searchResults = null
      if (bindingAccount) return
      if (refreshSearch) refreshSearch()
      else if (route.name === 'categories' || route.name === 'category') {
        const sources = store.sources()
        const changed = route.name === 'category' ? categorySource(route.category, sources) !== route.list?.source :
          sources.length !== categorySources.length || sources.some((source, index) => source !== categorySources[index])
        if (changed) {
          route.focus = document.activeElement?.dataset.focus
          show()
        }
      }
      else if (['home', 'library', 'sources'].includes(route.name)) {
        route.focus = document.activeElement?.dataset.focus
        show()
      }
    }
  })
  library = store.view()
  account = KinoAccount.create({
    async onAccount(owner) {
      bindingAccount = true
      try {
        if (playing) releasePlayer()
        party?.reset()
        KinoTVGuide.clear()
        stack = []
        if (route.name !== 'sync') {
          generation++
          onCategoryScroll = null
          route = { name: 'home' }
          root.replaceChildren()
        }
        clearPosters()
        await store.setAccount(owner)
        library = store.view()
        catalog = null
        searchResults = null
        if (route.name !== 'sync') { route = { name: 'home' }; stack = []; show() }
      } finally { bindingAccount = false }
    },
    onRows: rows => store.applyRows(rows),
    getPending: () => store.pending(),
    acknowledge: rows => store.acknowledge(rows),
    onChange(state) {
      if (state.connected && !syncState.connected) features?.schedule(700)
      if (refreshSyncSettings) refreshSyncSettings()
      else syncState = state
    }
  })
  sync = { flush: () => account.exchange() }
  features = KinoTVProfile.create({store, account, notify:kind => {
    if (kind === 'home' && route.name === 'home') { route.focus = document.activeElement?.dataset.focus; show() }
  }})
  party = KinoTVParty.create({root, el, button, focus:focusElement, navigate, route:() => route, store,
    account, historyFor, poster, timeLabel})
  accountPoll = setInterval(() => {
    if (!document.hidden && account.status().qrUrl) {
      void account.pollSignIn().catch(error => {
        if (route.name === 'sync') root.append(status(errorText(error, 'Anmeldung gerade nicht erreichbar.')))
      })
    }
  }, 2500)
  window.addEventListener('pagehide', () => { clearInterval(accountPoll); features.close(); party.reset(); account.close?.() })
  function playStartupIntro() {
    if (!intro) { show(); return }
    if (!preferences.startup) {
      intro.remove()
      intro = null
      show()
      return
    }
    const video = intro.querySelector('video')
    const skip = intro.querySelector('button')
    let deadline
    function finish() {
      if (!intro) return
      const overlay = intro
      intro = null
      clearTimeout(deadline)
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('visibilitychange', onVisibility)
      video.removeEventListener('timeupdate', armDeadline)
      video.removeEventListener('error', finish)
      video.pause()
      video.removeAttribute('src')
      video.load()
      overlay.remove()
      show()
    }
    function onKey(event) {
      event.stopImmediatePropagation()
      event.preventDefault()
      const key = keyNames[event.keyCode] || event.key
      if (!event.repeat && ['Enter','Back','Escape','GoBack','BrowserBack','MediaStop'].includes(key)) finish()
    }
    function onVisibility() { if (document.hidden) finish() }
    function armDeadline() {
      clearTimeout(deadline)
      deadline = setTimeout(finish, 10000)
    }
    skip.onclick = finish
    skip.focus({ preventScroll: true })
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('visibilitychange', onVisibility)
    video.addEventListener('ended', finish, { once: true })
    video.addEventListener('error', finish, { once: true })
    video.addEventListener('timeupdate', armDeadline)
    armDeadline()
    void video.play().catch(finish)
  }
  registerRemote()
  playStartupIntro()
  void store.setAccount(null).then(() => account.start()).catch(error => {
    syncState = account.status()
    if (route.name === 'sync') root.append(status(errorText(error, 'Das Konto konnte nicht geöffnet werden.')))
  })
})()
