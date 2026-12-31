(() => {
  'use strict'

  // The same local file is a disposable regex worker. Catalog scripts are only text.
  if (typeof document === 'undefined') {
    self.onmessage = ({data}) => {
      if (data?.type !== 'kinotix-pattern') return
      try {
        if (typeof data.pattern !== 'string' || data.pattern.length > 450 || ![1, 2].includes(data.groups) ||
          !Array.isArray(data.texts) || data.texts.length > (data.groups === 1 ? 500 : 100)) throw Error('Ungültiges Muster.')
        const expression = new RegExp(data.pattern, 'g')
        const result = []
        let remaining = 500000
        for (const [script, input] of data.texts.entries()) {
          if (typeof input !== 'string' || remaining <= 0) break
          const value = input.slice(0, Math.min(100000, remaining))
          remaining -= value.length
          expression.lastIndex = 0
          if (data.groups === 1) {
            const match = expression.exec(value)
            result.push(match?.[1]?.slice(0, 2048) || '')
            continue
          }
          for (let match; (match = expression.exec(value)) !== null;) {
            if (match[1] && (data.groups === 1 || match[2])) {
              result.push(data.groups === 1 ? match[1].slice(0, 2048) :
                {height: Number(match[1]), url: match[2].slice(0, 2048), script})
            }
            if (result.length >= 20) break
            if (!match[0].length) expression.lastIndex++
          }
          if (result.length >= 20) break
        }
        self.postMessage({result})
      } catch { self.postMessage({error: true}) }
    }
    return
  }

  const F = window.KinoFormats
  if (!F) throw Error('Die KinoTix-Datenformate fehlen.')
  const sourceLimit = 30
  const textLimit = 2 * 1024 * 1024
  const indexLimit = 14 * 1024 * 1024
  const mediaPath = /\.(?:mp4|m4v|webm|mov|ogv|m3u8|mpd|mkv|ts)$/i
  const decorative = /(?:^|[_.-])(?:logo|icon|placeholder|spacer|blank|spinner|no[-_]?image)(?=[_.-]|$)/i
  let catalogs = new Map()
  let media = new Map()
  let epoch = 0
  let mediaEpoch = 0
  let lastRequest = 'Noch keine Katalogabfrage'
  const sourceHome = cachedListing(loadHome)
  const readIndex = cachedListing(loadIndex)
  const categoryIndex = new Map()
  const categoryPages = new Map()
  const categoryLinks = new Map()
  const searchNames = new WeakMap()
  const titleCache = new Map()
  // Only catalog pages and the detail response are evidence. Sitemap labels,
  // search aliases and a user's old bookmark must never replace a catalog row.
  const catalogPages = new WeakMap()
  const requests = new Map()
  const disputes = new Map()
  const checked = new Set()
  const disputeKey = 'kinotix.samsung.catalog-disputes.v1'
  const savedDisputes = new Map()
  try {
    for (const [digest,kind] of JSON.parse(localStorage.getItem(disputeKey) || '[]')) {
      if (/^[a-f0-9]{64}$/.test(digest) && ['card','detail'].includes(kind)) savedDisputes.set(digest,kind)
    }
  } catch { /* Storage may be disabled on this device. */ }
  const episodeSources = new WeakMap()
  const markerIdentities = new Map()
  const markerResponses = new Map()
  const markerTypes = ['intro', 'recap', 'outro', 'post_credits']
  const imdbID = /^tt\d{7,12}$/

  function setCatalogs(records) {
    const next = new Map()
    for (const raw of Array.isArray(records) ? records.slice(0, 100) : []) {
      try {
        let source
        if (raw?.version === 1) source = F.config(raw)
        else {
          const record = F.catalogRecord(raw)
          if (record && !record.removed) source = record.source
        }
        if (source && next.size < sourceLimit) {
          const previous = catalogs.get(source.id)
          next.set(source.id, previous && JSON.stringify(previous) === JSON.stringify(source) ? previous : source)
        }
      } catch {}
    }
    if (next.size === catalogs.size && [...next].every(([id, source]) => catalogs.get(id) === source)) return false
    for (const cache of [categoryIndex, categoryPages, categoryLinks]) {
      for (const key of cache.keys()) {
        const sourceId = key.slice(0, key.indexOf(':'))
        if (next.get(sourceId) !== catalogs.get(sourceId)) cache.delete(key)
      }
    }
    catalogs = next
    epoch++
    titleCache.clear()
    requests.clear()
    disputes.clear()
    checked.clear()
    return true
  }

  async function setMedia(records) {
    const ticket = ++mediaEpoch
    const next = new Map()
    for (const raw of Array.isArray(records) ? records.slice(0, 5000) : []) {
      const record = await F.mediaRecord(raw)
      if (record && !record.removed) {
        next.set(record.id, {title: record.title, url: record.id, address: record.url, poster: '',
          isSeries: false, provider: 'Videolink'})
      }
    }
    if (ticket !== mediaEpoch) return false
    const changed = JSON.stringify([...next.values()]) !== JSON.stringify([...media.values()])
    media = next
    return changed
  }

  function safeTree(html) {
    const template = document.createElement('template')
    template.innerHTML = html
    return template.content
  }

  function pick(root, selector) { return selector ? root.querySelector(selector) : null }
  function find(root, selector) { return selector ? [...root.querySelectorAll(selector)] : [] }
  function value(node) { return node?.textContent?.trim() || '' }
  function normalize(name) { return name.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('de') }
  const catalogHosts = source => [...new Set([new URL(source.origin).hostname, ...source.catalogHosts])]
  const playbackHosts = source => [...new Set([...source.playerHosts, ...source.mediaHosts])]
  const resourceHosts = source => [...new Set([...catalogHosts(source), ...playbackHosts(source), ...source.resourceHosts])]

  function titleSource(id) {
    const ref = F.decodeTitle(id)
    const source = ref && catalogs.get(ref.id)
    if (!source) throw Error('Dieser Katalog ist auf dem Fernseher nicht verfügbar.')
    const url = F.safeAddress(ref.pathname, source.origin, catalogHosts(source))
    if (!url) throw Error('Die Titeladresse gehört nicht zum Katalog.')
    return {source, url}
  }

  async function readPage(url, allowedHosts, limit = textLimit, request = {}) {
    if (!window.KinoTransport?.request) throw Error('Der Netzwerkdienst ist nicht verfügbar.')
    const target = F.https(url, allowedHosts)
    try {
      const response = await window.KinoTransport.request(target.href, {...request, allowedHosts, maxBytes: limit})
      if (response.status < 200 || response.status >= 300) {
        throw Object.assign(Error(`Die Quelle antwortet mit HTTP ${response.status}.`), {status:response.status})
      }
      if (typeof response.body !== 'string' || !response.body.length || new TextEncoder().encode(response.body).length > limit) {
        throw Error('Die Quelle liefert ungültige oder zu große Daten.')
      }
      const finalURL = F.https(response.url, allowedHosts)
      lastRequest = 'Quelle erreichbar'
      return {body: response.body, url: finalURL}
    } catch (error) {
      lastRequest = 'Abruf fehlgeschlagen'
      throw error
    }
  }

  function image(node, base, source) {
    if (!node) return ''
    for (const key of ['data-src', 'data-lazy-src', 'data-original', 'src']) {
      const url = F.safeAddress(node.getAttribute(key), base, resourceHosts(source))
      if (url && !decorative.test(url.pathname.split('/').pop())) return url.href
    }
    return ''
  }

  function listingPoster(node, title, base, source) {
    const card = node.closest('article,.short') || node
    let poster = '', best = -1
    for (const candidate of find(card, 'img').slice(0, 24)) {
      const url = image(candidate, base, source)
      if (!url) continue
      const matchesTitle = normalize(candidate.getAttribute('alt') || '') === normalize(title)
      const matchesLink = F.safeAddress(candidate.closest('a[href]')?.getAttribute('href'), base)?.href ===
        F.safeAddress(node.getAttribute('href'), base)?.href
      const width = Number(candidate.getAttribute('width')), height = Number(candidate.getAttribute('height'))
      if (!matchesTitle && !matchesLink && width > 0 && height > 0 && Math.max(width, height) < 64) continue
      const score = (matchesTitle ? 8 : 0) + (matchesLink ? 4 : 0) + (height > width ? 2 : 0) +
        (Math.max(width, height) >= 110 ? 1 : 0)
      if (score > best) { best = score; poster = url }
    }
    return poster
  }

  function catalogTitle(source, target, label, poster = '') {
    const url = F.safeAddress(target, source.origin, catalogHosts(source))
    const title = typeof label === 'string' ? label.trim().slice(0, 180) : ''
    const id = url && F.titleID(source.id, url.pathname)
    if (!id || !title) return null
    const address = new URL(url.pathname, source.origin).href
    return {url: id, address, title, poster, provider: source.name,
      isSeries: Boolean(source.detail.seriesPrefix && url.pathname.startsWith(source.detail.seriesPrefix))}
  }

  function cachedListing(load) {
    // A changed catalog gets a new source object, even when it reuses its old ID.
    const cache = new WeakMap()
    return (source, urgent = false, reload = false) => {
      const cached = cache.get(source)
      if (cached && cached.until > Date.now() && (!reload || cached.until === Infinity)) return cached.promise
      const entry = {until: Infinity}
      entry.promise = load(source, urgent === true).then(items => {
        entry.until = Date.now() + 120000
        return items
      }, error => {
        cache.delete(source)
        throw error
      })
      cache.set(source, entry)
      return entry.promise
    }
  }

  function listingItems(page, base, source, section = 'home') {
    if (source.listing.root && !pick(page, source.listing.root)) return null
    const results = new Map()
    for (const node of find(page, source.listing.items).slice(0, 200)) {
      const title = value(node) || node.getAttribute('title') || node.querySelector('img')?.getAttribute('alt') || ''
      const address = F.safeAddress(node.getAttribute('href'), base, catalogHosts(source))
      if (!address) continue
      const item = catalogTitle(source, address.href, title, listingPoster(node, title, base, source))
      if (item) {
        Object.assign(item,window.KinoMetadata?.listing(node))
        if (window.KinoMetadata?.disagree(results.get(item.url),item)) item.identityConflict = true
        results.set(item.url,item)
      }
    }
    if (catalogs.get(source.id) === source) {
      const pages = catalogPages.get(source) || new Map()
      // Replace the previous evidence from this page, including removals.
      // Keep other categories separate so a second page cannot hide a conflict.
      if (section !== 'home' && !pages.has(section) && pages.size >= 49) {
        pages.delete([...pages.keys()].find(key => key !== 'home'))
      }
      pages.set(section,results)
      catalogPages.set(source,pages)
    }
    return [...results.values()]
  }

  function categoryEntries(page, base, source) {
    const entries = new Map()
    const hosts = catalogHosts(source)
    function entry(anchor) {
      if (!anchor.matches('a[href]')) return null
      const url = F.safeAddress(anchor.getAttribute('href'), base, hosts)
      const name = value(anchor).replace(/\s+/g, ' ') || anchor.getAttribute('aria-label')?.trim()
      if (!url || !name || name.length > 100 || /[\x00-\x1f\x7f]/.test(name)) return null
      if (/^(?:anmelden|abmelden|login|logout|register|registrieren|kontakt|contact|impressum|datenschutz|privacy|hilfe|support|faq)$/i.test(name)) return null
      return {id: source.id + ':' + url.href, name, url, source}
    }
    function add(item) {
      if (item && entries.size < 100 && !entries.has(item.id)) entries.set(item.id, item)
    }
    if (source.listing.categories) {
      for (const anchor of find(page, source.listing.categories).slice(0, 500)) add(entry(anchor))
      return [...entries.values()]
    }
    const categoryLabel = /^(?:kategorien|genres|categories|filmgenres|filmkategorien)(?:\b|$)/i
    const regions = find(page, '[data-categories],[data-genres],.categories,.genres,#categories,#genres,.category-menu,.genre-menu')
    for (const node of find(page, 'nav[aria-label],aside[aria-label],[role="navigation"][aria-label]')) {
      if (categoryLabel.test(node.getAttribute('aria-label'))) regions.push(node)
    }
    for (const region of regions) {
      for (const anchor of find(region, 'a[href]').slice(0, 200)) add(entry(anchor))
    }
    // Some catalogs use an unlabelled sidebar. Accept a menu of sibling genre
    // directories; date archives, title links and unrelated utility links stay out.
    for (const list of find(page, 'aside ul,nav ul,[role="navigation"] ul,[class*="sidebar" i] ul,[id*="sidebar" i] ul').slice(0, 100)) {
      const links = find(list, ':scope > li > a[href]').slice(0, 200).map(entry).filter(Boolean)
      const groups = new Map()
      for (const item of links) {
        const match = /^(\/(?:[^/]+\/)+)[\p{L}][\p{L}\d%_-]*\/$/u.exec(item.url.pathname)
        if (!match || item.url.search) continue
        const prefix = item.url.origin + match[1]
        if (!groups.has(prefix)) groups.set(prefix, new Set())
        groups.get(prefix).add(item.id)
      }
      const group = [...groups.values()].sort((a, b) => b.size - a.size)[0]
      if (!group || group.size < 3 || group.size < links.length * 0.6) continue
      for (const item of links) {
        if (group.has(item.id) || item.url.pathname === '/' && !item.url.search &&
            /^(?:alle (?:filme|serien|titel)|all (?:movies|films|titles))$/i.test(item.name)) add(item)
      }
    }
    return [...entries.values()]
  }

  async function loadHome(source, urgent) {
    const response = await readPage(source.origin, catalogHosts(source), textLimit, urgent ? {priority:'playback'} : {})
    const page = safeTree(response.body)
    return {items: listingItems(page, response.url, source), categories: categoryEntries(page, response.url, source)}
  }

  async function homeOne(source, urgent, reload = false) {
    const {items} = await sourceHome(source, urgent === true, reload === true)
    if (!items) throw Error('Die Quelle liefert nicht die erwartete Katalogstruktur.')
    return items
  }

  async function categories() {
    const ticket = epoch
    const responses = await Promise.allSettled([...catalogs.values()].map(sourceHome))
    if (ticket !== epoch) throw Error('Der Katalog hat sich geändert. Öffne die Kategorien erneut.')
    const entries = responses.flatMap(result => result.status === 'fulfilled' ? result.value.categories : [])
    if (!entries.length && responses.some(result => result.status === 'rejected')) {
      throw Error('Die Kategorien sind gerade nicht erreichbar.')
    }
    categoryIndex.clear()
    for (const item of entries) categoryIndex.set(item.id, item)
    return entries.map(({id, name, source}) => ({id, name, sourceName: source.name}))
  }

  function nextCategoryPage(page, base, source, ordinal) {
    const hosts = catalogHosts(source)
    function link(node) {
      const url = F.safeAddress(node?.getAttribute('href'), base, hosts)
      return url && url.href !== base.href ? url.href : null
    }
    const selector = source.listing.nextPage || 'a[rel~="next"],link[rel~="next"]'
    for (const node of find(page, selector).slice(0, 30)) {
      const next = link(node)
      if (next) return next
    }
    if (source.listing.nextPage) return null
    const regions = find(page, '.pagination,.navigation,.pagenav,.paging,[aria-label*="seiten" i],[aria-label*="pagination" i]')
    for (const region of regions) {
      const anchors = find(region, 'a[href]').slice(0, 200)
      const current = find(region, '[aria-current="page"],.current,.active,span:not(a span)')
        .map(node => value(node)).find(label => /^\d{1,6}$/.test(label))
      const nextNumber = String((current ? Number(current) : ordinal) + 1)
      for (const anchor of anchors) {
        const label = [value(anchor), anchor.getAttribute('aria-label'), anchor.getAttribute('title')].filter(Boolean)
        if (!label.some(text => text === nextNumber || /^(?:nächste(?:\s+seite)?|weiter|vorwärts|next(?:\s+page)?)(?:$|[\s→›»+])/i.test(text))) continue
        const next = link(anchor)
        if (next) return next
      }
    }
    return null
  }

  async function categoryPage(id, pageRef) {
    const item = categoryIndex.get(id)
    if (!item) throw Error('Diese Kategorie ist nicht mehr verfügbar. Öffne die Übersicht erneut.')
    const url = pageRef == null ? item.url.href : pageRef
    const key = id + '\n' + url
    const ordinal = pageRef == null ? 1 : categoryLinks.get(key)
    if (!ordinal) throw Error('Diese Katalogseite ist nicht mehr verfügbar. Öffne die Kategorie erneut.')
    let cached = categoryPages.get(key)
    if (!cached || cached.until < Date.now()) {
      const pending = readPage(url, catalogHosts(item.source)).then(response => {
        if (catalogs.get(item.source.id) !== item.source) throw Error('Der Katalog hat sich geändert. Öffne die Kategorien erneut.')
        const page = safeTree(response.body)
        const items = listingItems(page, response.url, item.source, key)
        if (!items) throw Error('Die Quelle liefert nicht die erwartete Katalogstruktur.')
        const next = nextCategoryPage(page, response.url, item.source, ordinal)
        const nextKey = id + '\n' + next
        const forward = next && next !== item.url.href && next !== url &&
          (!categoryLinks.has(nextKey) || categoryLinks.get(nextKey) === ordinal + 1)
        if (forward) boundedCache(categoryLinks, nextKey, ordinal + 1, 2000)
        cached.until = Date.now() + 120000
        return {items, next: forward ? next : null}
      }).catch(error => {
        if (categoryPages.get(key) === cached) categoryPages.delete(key)
        throw error
      })
      cached = boundedCache(categoryPages, key, {promise: pending, until: Infinity}, 48)
    }
    return cached.promise
  }

  async function home({refresh=false} = {}) {
    const ticket = epoch
    const responses = await Promise.allSettled([...catalogs.values()].map(source=>homeOne(source,false,refresh)))
    if (ticket !== epoch) throw Error('Der Katalog hat sich geändert. Öffne die Mediathek erneut.')
    const result = new Map([...media.values()].map(item => [item.url, item]))
    for (const response of responses) {
      if (response.status === 'fulfilled') for (const item of response.value) result.set(item.url, item)
    }
    if (!result.size && responses.length && responses.every(item => item.status === 'rejected')) {
      throw Error('Die Kataloge sind gerade nicht erreichbar.')
    }
    const items = [...result.values()]
    await restoreDisputes(items)
    return items
  }

  async function loadIndex(source, urgent) {
    const {body:xml} = await readPage(source.index, catalogHosts(source), indexLimit, urgent ? {priority:'playback'} : {})
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error('Der Suchindex enthält nicht unterstützte XML-Deklarationen.')
    const tree = new DOMParser().parseFromString(xml, 'application/xml')
    const root = tree.documentElement
    if (!root || root.localName !== 'urlset' || tree.getElementsByTagName('parsererror').length) {
      throw Error('Der Suchindex enthält kein gültiges URL-Verzeichnis.')
    }
    const results = new Map()
    let count = 0
    for (const element of root.children) {
      if (element.localName !== 'url' || element.namespaceURI !== root.namespaceURI) continue
      const loc = [...element.children].find(node => node.localName === 'loc' && node.namespaceURI === root.namespaceURI)
      if (!loc) continue
      if (++count > 80000) break
      const address = F.safeAddress(value(loc), source.origin, catalogHosts(source))
      if (!address) continue
      let label
      try {
        label = decodeURIComponent(address.pathname.split('/').filter(Boolean).pop() || '')
          .replace(/^\d+-/, '').replace(/\.[a-z]{2,5}$/i, '').replace(/[-_]+/g, ' ').trim()
      } catch { continue }
      if (!label) continue
      const item = catalogTitle(source, address.href, label[0]?.toLocaleUpperCase('de') + label.slice(1))
      if (item) results.set(item.url, item)
    }
    return [...results.values()]
  }

  async function search(query, knownTitles = []) {
    const input = typeof query === 'string' ? query.trim().slice(0, 125) : ''
    if (!input) return home()
    const ticket = epoch
    const responses = await Promise.allSettled([...catalogs.values()].flatMap(source =>
      source.index ? [homeOne(source), readIndex(source)] : [homeOne(source)]))
    if (ticket !== epoch) throw Error('Der Katalog hat sich geändert. Suche erneut.')
    const phrase = normalize(input).replace(/ß/g, 'ss'), terms = phrase.split(/\s+/)
    // The index infers labels from paths. Never write profile data to the shared index.
    const saved = new Map()
    for (const candidate of knownTitles) {
      if (candidate?.hidden || !F.decodeTitle(candidate?.url)) continue
      const known = F.titleOf(candidate)
      if (known) saved.set(known.url, known)
    }
    const matches = new Map()
    function collect(items) {
      for (const item of items) {
        if (matches.has(item.url)) continue
        let name = searchNames.get(item)
        if (!name) {
          name = normalize(item.title).replace(/ß/g, 'ss')
          searchNames.set(item, name)
        }
        const known = saved.get(item.url)
        const label = known && normalize(known.title).replace(/ß/g, 'ss')
        if (label && terms.every(term => label.includes(term))) name = label
        else if (!terms.every(term => name.includes(term))) continue
        const rank = name === phrase ? 0 : name.startsWith(phrase) ? 1 : name.includes(' ' + phrase) ? 2 :
          name.includes(phrase) ? 3 : 4
        const display = known ? {...item, title: known.title, isSeries: item.isSeries || known.isSeries,
          poster: item.poster || known.poster || ''} : item
        matches.set(item.url, {item: display, rank})
      }
    }
    collect(media.values())
    for (const response of responses) {
      if (response.status === 'fulfilled') collect(response.value)
    }
    if (!matches.size && responses.length && responses.every(row => row.status === 'rejected')) {
      throw Error('Die Katalogsuche ist gerade nicht erreichbar.')
    }
    const items = [...matches.values()].sort((a, b) => a.rank - b.rank || a.item.title.length - b.item.title.length ||
      a.item.title.localeCompare(b.item.title, 'de')).slice(0, 80).map(entry => entry.item)
    await restoreDisputes(items)
    return items
  }

  function matchPattern(pattern, texts, groups) {
    if (!pattern || !texts.length) return Promise.resolve([])
    return new Promise((resolve, reject) => {
      let worker
      let timeout
      function finish(error, matches) {
        clearTimeout(timeout)
        worker?.terminate()
        if (error) reject(error)
        else resolve(matches)
      }
      try {
        worker = new Worker('provider.js')
        timeout = setTimeout(() => finish(Error('Die Videoauswahl hat ihr Zeitlimit überschritten.')), 1200)
        worker.onerror = () => finish(Error('Die Videoauswahl konnte nicht gelesen werden.'))
        worker.onmessage = ({data}) => {
          if (data?.error || !Array.isArray(data?.result)) finish(Error('Die Auswahlregel für die Quelle ist ungültig.'))
          else finish(null, data.result)
        }
        worker.postMessage({type: 'kinotix-pattern', pattern, texts: texts.slice(0, groups === 1 ? 500 : 100), groups})
      } catch { finish(Error('Die sichere Videoauswahl ist auf diesem Gerät nicht verfügbar.')) }
    })
  }

  function literalSource(input) {
    if (typeof input !== 'string' || input.length > 2048) return null
    let text = ''
    for (let index = 0; index < input.length; index++) {
      let char = input[index]
      if (char === '\\') {
        char = input[++index]
        if (char === 'u' || char === 'x') {
          const length = char === 'u' ? 4 : 2
          const digits = input.slice(index + 1, index + length + 1)
          if (!new RegExp('^[a-f0-9]{' + length + '}$', 'i').test(digits)) return null
          char = String.fromCharCode(parseInt(digits, 16))
          index += length
        } else if (!['\\', '/', '"', "'"].includes(char)) return null
      }
      if (!char || /[\u0000-\u001f\u007f]/.test(char)) return null
      text += char
    }
    try { encodeURIComponent(text) } catch { return null }
    return text
  }

  // Reads only literal season arrays used by static episode widgets.
  function matrixSlots(scripts) {
    let remaining = 500000
    const slots = []
    for (const raw of scripts.slice(0, 24)) {
      if (remaining <= 0 || slots.length >= 500) break
      const text = raw.slice(0, Math.min(100000, remaining))
      remaining -= text.length
      let index = 0, candidates = 0
      const failed = () => { throw Error('Kein statisches Folgenverzeichnis.') }
      function trivia() {
        while (index < text.length) {
          if (/\s/.test(text[index])) index++
          else if (text.startsWith('//', index)) {
            while (index < text.length && !/[\r\n]/.test(text[index])) index++
          } else if (text.startsWith('/*', index)) {
            const end = text.indexOf('*/', index + 2)
            index = end < 0 ? text.length : end + 2
          } else break
        }
      }
      function take(char) {
        trivia()
        if (text[index] !== char) return false
        index++
        return true
      }
      function expect(char) { if (!take(char)) failed() }
      function string() {
        trivia()
        const quote = text[index++]
        if (quote !== '"' && quote !== "'") failed()
        let literal = ''
        while (index < text.length) {
          const char = text[index++]
          if (char === quote) return literalSource(literal)
          if (char === '\r' || char === '\n') failed()
          literal += char
          if (char === '\\') {
            if (index >= text.length) failed()
            const next = text[index++]
            if (next === '\r' || next === '\n') {
              literal = literal.slice(0, -1)
              if (next === '\r' && text[index] === '\n') index++
            } else literal += next
          }
          if (literal.length > 2048) failed()
        }
        failed()
      }
      function skipQuoted() {
        const quote = text[index++]
        while (index < text.length) {
          const char = text[index++]
          if (char === quote) return
          if (char === '\\') index++
        }
      }
      function call() {
        expect('(')
        trivia()
        const count = /^\d{1,4}(?!\d)/.exec(text.slice(index))
        if (!count) failed()
        index += count[0].length
        expect(',')
        expect('[')
        const result = []
        if (!take(']')) {
          for (let season = 1; season <= 999; season++) {
            expect('[')
            if (!take(']')) {
              for (let episode = 1; episode <= 9999; episode++) {
                trivia()
                let url
                if (text.startsWith('null', index)) { index += 4; url = null }
                else url = string()
                if (url && result.length < 500) result.push({season, episode, url})
                if (take(']')) break
                expect(',')
                if (take(']')) break
                if (episode === 9999) failed()
              }
            }
            if (take(']')) break
            expect(',')
            if (take(']')) break
            if (season === 999) failed()
          }
        }
        // Some static players append a numeric option (for example volume).
        // Accept only the literal, never expressions, callbacks or remote code.
        if (take(',')) {
          trivia()
          const option = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?/i.exec(text.slice(index))?.[0]
          if (!option || option.length > 32 || !Number.isFinite(Number(option))) failed()
          index += option.length
        }
        expect(')')
        return result
      }
      while (index < text.length) {
        trivia()
        if (['"', "'", '`'].includes(text[index])) { skipQuoted(); continue }
        const start = index++
        if (text[start] !== '.' || !text.startsWith('show', start + 1) ||
          !/[a-z0-9_$]/i.test(text.slice(0, start).trim().slice(-1))) continue
        if (++candidates > 12) break
        index = start + 5
        try {
          const found = call()
          if (found.length) { slots.push(...found.slice(0, 500 - slots.length)); break }
        } catch { index = start + 5 }
      }
    }
    return slots
  }

  function sourceFields(node) {
    if (!node || !window.KinoMetadata) return {}
    const meta = KinoMetadata.listing(node)
    if (!meta.languages) Object.assign(meta,KinoMetadata.spokenTracks(node.getAttribute('data-language')))
    const result = {}
    for (const key of ['language','languages','subtitleLanguages','edition','runtime']) {
      if (meta[key] !== undefined) result[key] = meta[key]
    }
    return result
  }

  function addEpisode(records, source, base, season, episode, raw, node) {
    if (!Number.isInteger(season) || season < 1 || season > 999 ||
      !Number.isInteger(episode) || episode < 1 || episode > 9999) return
    const url = F.safeAddress(raw, base, playbackHosts(source))
    if (!url) return
    const key = season + ':' + episode
    if (!records.has(key)) {
      if (records.size >= 500) return
      const row = {season, episode, sources: []}
      records.set(key,row)
      episodeSources.set(row,{source,links:row.sources,fields:[]})
    }
    const row = records.get(key)
    if (row.sources.length < 6 && !row.sources.includes(url.href)) {
      row.sources.push(url.href)
      episodeSources.get(row).fields.push(sourceFields(node))
    }
  }

  const disputed = id => disputes.has(id)

  function claims(source,id) {
    const rows = []
    for (const page of catalogPages.get(source)?.values() || []) {
      if (page.has(id)) rows.push(page.get(id))
    }
    return rows
  }

  const fingerprint = (source,id) => F.sha256(source.origin + '\n' + id)
  async function restoreDisputes(items) {
    if (!savedDisputes.size || disputes.size === savedDisputes.size) return
    // Hash only while an unresolved conflict from an earlier session remains.
    // No address, title, source name, identity or access token is persisted.
    for (let at=0; at<items.length && disputes.size < savedDisputes.size; at+=32) {
      await Promise.all(items.slice(at,at+32).map(async item => {
        const id = item.url
        if (checked.has(id) || disputed(id)) return
        const source = catalogs.get(F.decodeTitle(id)?.id)
        if (!source) return
        const digest = await fingerprint(source,id)
        if (catalogs.get(source.id) !== source) return
        if (checked.size < 6400) checked.add(id)
        const kind = savedDisputes.get(digest)
        if (kind) disputes.set(id,kind)
      }))
    }
  }

  function consistent(row,detail) {
    const core = window.KinoTVGuide?.core?.()
    const left = identity(core?.enrich(row) || row), right = identity(core?.enrich(detail) || detail)
    if (!left || !right || left.isSeries !== right.isSeries) return false
    return left.imdb && right.imdb ? left.imdb === right.imdb : left.name === right.name
  }

  function recordProof(source,entry,digest,homeChecked) {
    const id = entry.url
    const cards = claims(source,id)
    const previous = disputes.get(id)
    const core = window.KinoTVGuide?.core?.()
    const conflict = window.KinoMetadata?.disagree(entry,...cards) || core?.enrich(entry).identityConflict
    let kind = previous
    if (conflict) kind = cards.length || previous === 'card' ? 'card' : 'detail'
    else if (previous === 'detail' || homeChecked && cards.length && cards.every(row=>consistent(row,entry))) kind = null
    if (kind === previous || !kind && !previous) return
    if (kind) {
      disputes.set(id,kind)
      savedDisputes.set(digest,kind)
    } else {
      disputes.delete(id)
      savedDisputes.delete(digest)
    }
    try {
      if (savedDisputes.size) localStorage.setItem(disputeKey,JSON.stringify([...savedDisputes]))
      else localStorage.removeItem(disputeKey)
    } catch { /* Continue enforcing this session's conflicts in memory. */ }
  }

  function episodeFields(item) {
    const entries = item.episodes.map(episode => episodeSources.get(episode)?.fields || [])
    const union = (rows,field,fallback) => {
      const explicit = rows.filter(row => Array.isArray(row[field]))
      return explicit.length ? [...new Set(explicit.flatMap(row => row[field]))] : fallback || []
    }
    if (entries.some(rows => rows.some(row => row.languages || row.subtitleLanguages))) {
      // Link declarations are narrower than a title-wide claim. A series
      // must satisfy the user's request for every episode, separately.
      item.trackLanguages = entries.map(rows => ({
        audio:union(rows,'languages',item.languages),subtitles:union(rows,'subtitleLanguages',item.subtitleLanguages)
      }))
      const common = key => item.trackLanguages[0][key].filter(code => item.trackLanguages.every(row=>row[key].includes(code)))
      item.languages = common('audio')
      item.language = item.languages.includes('de') ? 'de' : item.languages[0] || ''
      item.subtitleLanguages = common('subtitles')
    }
    if (entries.some(rows => rows.some(row => row.runtime))) {
      item.episodeRuntimes = entries.flatMap(rows => {
        const durations = rows.map(row=>row.runtime).filter(Boolean)
        return durations.length ? durations : [item.runtime || 0]
      })
      if (item.episodeRuntimes.every(Boolean)) item.runtime = Math.max(...item.episodeRuntimes)
    }
    return item
  }

  function forSelection(item, entry) {
    // Keep details independent from profile hints and reject contradictory
    // evidence even when the URL is cached from a previous selection.
    const source = catalogs.get(F.decodeTitle(entry.url)?.id)
    const cards = claims(source,entry.url)
    const card = cards[0]
    // A previous conflict marker on an old bookmark is not new evidence once
    // both the real listing and the detail page have been corrected.
    const selected = item.identityConflict && !disputed(entry.url) && card && consistent(card,entry)
      ? card : item
    const conflict = disputed(entry.url) || window.KinoMetadata?.disagree(selected,entry,...cards) ||
      window.KinoTVGuide?.core?.()?.enrich(selected).identityConflict
    const matches = !conflict && consistent(card || selected,entry)
    const extra = matches && window.KinoMetadata ? KinoMetadata.properties(card || selected) : {}
    if (!card && !entry.languages) {
      delete extra.language
      delete extra.languages
    }
    if (!card && !entry.subtitleLanguages) delete extra.subtitleLanguages
    if (!card && !entry.runtime) delete extra.runtime
    const result = {...extra,...entry, isSeries:entry.isSeries || item.isSeries === true,
      poster:entry.poster || F.safeAddress(item.poster)?.href || ''}
    if (!result.imdb && extra.imdb) result.imdb=extra.imdb
    if (!result.year && extra.year) result.year=extra.year
    if (conflict) result.identityConflict = true
    return episodeFields(result)
  }

  async function detail(item, {background = false, signal, refresh = false, fromInventory = false} = {}) {
    const id = item?.url
    if (F.isMediaID(id)) {
      const entry = media.get(id)
      if (!entry) throw Error('Dieser Videolink ist im Konto nicht verfügbar.')
      const episode = {id, season: 1, episode: 1, sources: [entry.address], titleURL: id}
      episodeSources.set(episode, {direct: entry.address})
      return {...entry, episodes: [episode], description: ''}
    }
    if (window.KinoTVGuide) await KinoTVGuide.ready
    const {source, url: requested} = titleSource(id)
    const ticket = epoch
    const digest = await fingerprint(source,id)
    if (ticket !== epoch || signal?.aborted) throw Error('Öffne den Titel erneut.')
    if (savedDisputes.has(digest)) disputes.set(id,savedDisputes.get(digest))
    const recheck = disputed(id) && !background
    const listing = await sourceHome(source,!background,recheck || refresh && !fromInventory).catch(() => null)
    if (ticket !== epoch || signal?.aborted) throw Error('Öffne den Titel erneut.')
    const cached = titleCache.get(id)
    if (!refresh && !recheck && cached && cached.until > Date.now()) return forSelection(item,cached.item)
    const current = {}
    boundedCache(requests,id,current,500)
    // Keep the original ID for progress, but resolve relative links against the final URL.
    const {body, url} = await readPage(requested.href, catalogHosts(source), textLimit,
      background ? {} : {priority: 'playback', signal})
    const page = safeTree(body)
    const rules = source.detail
    const title = value(pick(page, rules.title)).slice(0, 180)
    if (!title) throw Error('Der Katalog hat keine Details für diesen Titel geliefert.')
    const imdb = pick(page, rules.imdb)?.getAttribute('href')?.trim()
      .match(/^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d{7,12})(?:[/?#]|$)/i)?.[1]
    const year = Number(title.match(/\b(?:19|20)\d{2}\b(?=[)\s]*$)/)?.[0]) || null
    const records = new Map()
    const groups = find(page, rules.groups).slice(0, 24)
    const controlRows = groups.flatMap(group => find(group, rules.controls)).slice(0, 500)
    let captured = []
    if (rules.embedPattern && controlRows.length) {
      captured = await matchPattern(rules.embedPattern,
        controlRows.map(row => row.getAttribute(rules.sourceAttribute) || ''), 1)
    }
    // Controls are normally short onclick attributes. Match each only when no pattern is declared.
    let captureIndex = 0
    for (const group of groups) {
      const buttons = find(group, rules.controls).filter(button => controlRows.includes(button))
      for (const button of buttons) {
        const numbers = (button.getAttribute(rules.episodeAttribute) || '').split(/[-:]/).map(Number)
        if (numbers.length !== 2) { captureIndex++; continue }
        let raw = button.getAttribute(rules.sourceAttribute) || ''
        if (rules.embedPattern) raw = captured[captureIndex] || ''
        captureIndex++
        const decoded = literalSource(raw)
        if (decoded) raw = decoded
        if (raw.trim().startsWith('<')) raw = pick(safeTree(raw), 'iframe[src],video[src],source[src]')?.getAttribute('src') || ''
        addEpisode(records, source, url, numbers[0], numbers[1], raw, button)
      }
      if (!buttons.length) {
        const iframe = pick(group, rules.iframe) || pick(group, 'video[src],source[src]')
        const address = F.safeAddress(iframe?.getAttribute('src'), url, playbackHosts(source))
        if (address) addEpisode(records, source, url, 1, 1, address.href, iframe)
        else {
          const scripts = find(group, 'script:not([src])').map(script => script.textContent || '')
          for (const row of matrixSlots(scripts)) addEpisode(records, source, url, row.season, row.episode, row.url)
        }
      }
    }
    if (!records.size) throw Error('Der Katalog hat keine verfügbaren Folgen oder Videos geliefert.')
    const episodes = [...records.values()].sort((a, b) => a.season - b.season || a.episode - b.episode)
    for (const episode of episodes) {
      episode.id = await F.episodeID(id, episode.season, episode.episode)
      episode.catalogId = source.id
      episode.titleURL = id
    }
    const desc = pick(page, rules.description)?.cloneNode(true)
    for (const node of find(desc || document.createElement('div'), 'script,style,img')) node.remove()
    const result = {
      title, url: id, address: url.href, imdb: imdbID.test(imdb || '') ? imdb : undefined, year,
      poster: image(pick(page, rules.poster), url, source),
      description: value(desc).replace(/\s+/g, ' ').slice(0, 600), provider: source.name,
      isSeries: Boolean(rules.seriesPrefix && [requested, url].some(page => page.pathname.startsWith(rules.seriesPrefix))) ||
        episodes.length > 1 || episodes[0].season > 1 || episodes[0].episode > 1,
      episodes,
    }
    if (ticket !== epoch || catalogs.get(source.id) !== source) throw Error('Der Katalog hat sich geändert. Öffne den Titel erneut.')
    if (window.KinoMetadata) Object.assign(result, KinoMetadata.detail(page, result, url, resourceHosts(source), pick(page, rules.title)))
    // A late background response must not overwrite a newer explicit refresh.
    if (signal?.aborted) throw Error('Öffne den Titel erneut.')
    if (requests.get(id) !== current) {
      const recent = titleCache.get(id)
      const active = recent?.request === requests.get(id) && recent?.item
      return forSelection(item,active || {...result,identityConflict:true})
    }
    recordProof(source,result,digest,!!listing?.items)
    boundedCache(titleCache, id, {until: Date.now() + 600000, item:result, request:current}, 120)
    return forSelection(item,result)
  }

  function addVariant(result, seen, source, base, raw, height, attributes = {}) {
    const url = F.safeAddress(raw, base, source.mediaHosts)
    if (!url || seen.has(url.href) || result.length >= 10) return
    seen.add(url.href)
    result.push({...attributes, url: url.href, height: Number.isInteger(height) && height >= 0 && height <= 4320 ? height : 0})
  }

  // Read a single literal file from a Playerjs options object. Nested options
  // (including ad playlists), quoted program text and expressions are not files.
  function playerFiles(scripts) {
    const files = new Set()
    let remaining = 500000
    for (const script of scripts) {
      if (remaining <= 0 || files.size >= 10) break
      const text = script.slice(0, Math.min(100000, remaining))
      remaining -= text.length
      if (!text.includes('Playerjs')) continue
      const tokens = (text.match(/\/\*[\s\S]*?(?:\*\/|$)|\/\/[^\r\n]*|"(?:\\[\s\S]|[^"\\])*(?:"|$)|'(?:\\[\s\S]|[^'\\])*(?:'|$)|\x60(?:\\[\s\S]|[^\x60\\])*(?:\x60|$)|[\w$]+|[^\s]/g) || [])
        .filter(token => !token.startsWith('//') && !token.startsWith('/*'))
      let depth = 0
      let file
      for (let i = 0; i < tokens.length && files.size < 10; i++) {
        const token = tokens[i]
        if (!depth) {
          if (token === 'new' && tokens[i + 1] === 'Playerjs' && tokens[i + 2] === '(' && tokens[i + 3] === '{') {
            depth = 1
            file = null
            i += 3
          }
        } else if (token === '{' || token === '[' || token === '(') {
          depth++
        } else if (token === '}' || token === ']' || token === ')') {
          depth--
          if (!depth && token === '}' && tokens[i + 1] === ')' && file) files.add(file)
        } else if (depth === 1 && ['{', ','].includes(tokens[i - 1]) &&
            ['file', '"file"', "'file'"].includes(token) && tokens[i + 1] === ':') {
          const literal = tokens[i + 2] || ''
          file = null
          if ((literal[0] === '"' || literal[0] === "'") && literal.at(-1) === literal[0] &&
              [',', '}'].includes(tokens[i + 3])) {
            const value = literalSource(literal.slice(1, -1))
            if (value && !/[\s\\]/.test(value) && /^(?:https:\/\/|\/|\.{1,2}\/|[\w%~-][\w%./~-]*\.(?:mp4|m4v|webm|mov|ogv|m3u8|mkv|ts)(?:\?|$))/i.test(value)) file = value
          }
        }
      }
    }
    return files
  }

  async function playerVariants(source, input, signal) {
    const hosts = playbackHosts(source)
    const address = F.https(input, hosts)
    if (source.mediaHosts.includes(address.hostname) && mediaPath.test(address.pathname)) return [{url: address.href, height: 0}]
    const response = await readPage(address.href, hosts, textLimit, {priority:'playback', signal})
    const base = response.url
    if (source.mediaHosts.includes(base.hostname) && /^#EXTM3U(?:\r?\n|$)/.test(response.body.trimStart())) {
      return [{url: base.href, height: 0, adaptive:true}]
    }
    const page = safeTree(response.body)
    const variants = [], seen = new Set()
    const scripts = find(page, 'script:not([src])').slice(0, 100).map(script => script.textContent || '')
    if (source.player.variants) {
      for (const match of await matchPattern(source.player.variants, scripts, 2)) {
        addVariant(variants, seen, source, base, literalSource(match.url), match.height, {group:'script-'+match.script})
      }
    }
    const containers = find(page, 'video')
    for (const video of find(page, 'video[src],video source[src]').slice(0, 10)) {
      const height = Number((video.getAttribute('data-height') || video.getAttribute('height') ||
        video.getAttribute('label') || '0').replace(/[pP]$/, ''))
      const parent = video.closest('video')
      const field = name => video.getAttribute(name) || parent?.getAttribute(name)
      const tracks = window.KinoMetadata?.spokenTracks(field('data-audio-languages') ||
        field('data-audio-language') || field('data-language') || field('srclang'))
      addVariant(variants, seen, source, base, video.getAttribute('src'), height, {
        group:'video-' + containers.indexOf(parent), ...tracks,
        bitrate:Number(field('data-bitrate')) || 0, edition:window.KinoMetadata?.edition(field('data-edition')) || ''
      })
    }
    if (!variants.length) {
      for (const raw of playerFiles(scripts)) addVariant(variants, seen, source, base, raw, 0)
    }
    return variants.sort((a, b) => b.height - a.height)
  }

  async function sources(episode, {signal, onUpdate, onFailure, preferredHeight, preferredSource,
      preferredAudio, preferredEdition} = {}) {
    let entry = episodeSources.get(episode)
    if (!entry && F.isMediaID(episode?.titleURL)) {
      const item = media.get(episode.titleURL)
      if (item) entry = {direct: item.address}
    }
    if (!entry && episode?.catalogId && catalogs.has(episode.catalogId)) {
      const source = catalogs.get(episode.catalogId)
      entry = {source, links: episode.sources}
    }
    if (!entry) throw Error('Öffne den Titel erneut, um die Videoquellen zu laden.')
    if (entry.direct) return [{url: entry.direct, height: 0}]
    const {source} = entry
    const ticket = epoch
    const links = (Array.isArray(entry.links) ? entry.links : []).slice(0, 6)
    if (catalogs.get(source.id) !== source || signal?.aborted) throw Error('Öffne den Titel erneut.')
    const result = new Map()
    const unavailable = () => Error('Die Playerseiten liefern für diesen Titel keinen unterstützten Videostream.')
    if (!links.length) throw unavailable()
    // Yield a usable source as soon as possible. Later sources augment the
    // menu and fallback list without interrupting an already playing video.
    return new Promise((resolve, reject) => {
      let remaining = links.length, failures = 0, firstError, started = false, grace
      const current = () => !signal?.aborted && ticket === epoch && catalogs.get(source.id) === source
      function publish() {
        clearTimeout(grace)
        const valid = current()
        const rows = valid ? [...result.values()].sort((a,b) => b.height - a.height || a.source - b.source) : []
        if (started) {
          if (!signal?.aborted) onUpdate?.(rows, valid && remaining > 0)
        } else if (!valid) {
          reject(Error('Die Quelle hat sich geändert. Öffne den Titel erneut.'))
        } else if (rows.length) {
          started = true
          onUpdate?.(rows, remaining > 0)
          resolve(rows)
        } else if (!remaining) reject(failures === links.length ? firstError : unavailable())
      }
      const order = links.map((_, index) => index)
      const preferred = order.includes(preferredSource) ? preferredSource : null
      // Two providers may resolve to the very same media URL. While waiting
      // for a saved choice, keep its attribution if it arrives during the
      // grace period. Once published, never relabel the playing source.
      const priority = (height,index) => Number(Boolean(preferredHeight) && height === preferredHeight) * 2 +
        Number(index === preferred)
      if (preferred !== null) order.unshift(...order.splice(preferred, 1))
      const pending = new Set(order)
      order.forEach(async index => {
        try {
          const variants = await playerVariants(source, links[index], signal)
          for (const variant of variants) {
            const existing = result.get(variant.url)
            if (!existing || !started && priority(variant.height,index) > priority(existing.height,existing.source)) {
              const defaults = entry.fields?.[index] || {}
              result.set(variant.url, {...defaults,...variant,edition:variant.edition || defaults.edition || '',
                source:index, sourceName:'Quelle ' + (index + 1)})
            }
          }
        } catch (error) {
          if (current()) onFailure?.(index,[404,410,451].includes(error.status) || error.status >= 500)
          failures++
          firstError ||= error
        }
        pending.delete(index)
        remaining--
        if (!current() || !remaining || started) publish()
        else if (result.size) {
          const suitable = [...result.values()].some(row =>
            (!preferredHeight || row.height === preferredHeight) &&
            (!preferredAudio || !row.languages || row.languages.includes(preferredAudio)) &&
            (!preferredEdition || !row.edition || KinoCore.norm(row.edition) === KinoCore.norm(preferredEdition)))
          if (pending.has(preferred) || !suitable) {
            grace ??= setTimeout(publish, 180)
          } else publish()
        }
      })
    })
  }

  // Match a different configured catalog only after validating the title page.
  // Never replace a progress ID with the name or URL from a second catalog.
  function identity(item) {
    if (!item || item.identityConflict || typeof item.title !== 'string' || typeof item.isSeries !== 'boolean') return null
    const raw = item.title.trim().slice(0, 180)
    const suffix = raw.match(/(?:\s*[\[(]|\s+[-–—]\s+)((?:18|19|20)\d{2})[\])]?\s*$/u)
    let name = suffix ? raw.slice(0, suffix.index) : raw
    const year = Number(item.year) || Number(suffix?.[1]) || null
    if (year && !suffix && name.endsWith(' ' + year)) name = name.slice(0, -5)
    name = name.normalize('NFKC').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
    return name && {name, year, isSeries:item.isSeries, imdb:imdbID.test(item.imdb || '') ? item.imdb : null}
  }

  function sameTitle(wanted, actual) {
    if (!actual || actual.isSeries !== wanted.isSeries) return false
    if (wanted.year && actual.year && wanted.year !== actual.year) return false
    if (wanted.imdb && actual.imdb) return wanted.imdb === actual.imdb
    return wanted.name === actual.name && (!(wanted.year || wanted.imdb) ||
      Boolean(wanted.year && wanted.year === actual.year))
  }

  async function matchCatalog(source, wanted, active, signal) {
    const groups = await Promise.allSettled([homeOne(source, true), ...(source.index ? [readIndex(source, true)] : [])])
    if (!active()) return null
    const candidates = new Map()
    for (const group of groups) {
      if (group.status !== 'fulfilled') continue
      for (const row of group.value) {
        const name = identity(row)?.name
        if (!name || (name !== wanted.name && name.replace(/\s+(?:18|19|20)\d{2}$/u, '') !== wanted.name)) continue
        if (F.decodeTitle(row.url)?.id !== source.id) continue
        candidates.set(row.url, row)
        if (candidates.size > 8) return null
      }
    }
    const matches = []
    let incomplete = false
    for (const row of candidates.values()) {
      if (!active()) return null
      try {
        const candidate = await detail(row, {signal})
        if (!window.KinoTVGuide?.enrich(candidate).identityConflict && sameTitle(wanted, identity(candidate))) matches.push(candidate)
      } catch { incomplete = true }
    }
    if (!active() || matches.length !== 1) return null
    if (incomplete && !(wanted.imdb && matches[0].imdb === wanted.imdb)) return null
    return matches[0]
  }

  async function alternate(item, requested, excluded = [], signal) {
    if (item && window.KinoTVGuide?.enrich(item).identityConflict) return null
    const original = catalogs.get(F.decodeTitle(item?.url)?.id)
    const wanted = identity(item)
    const ticket = epoch
    const coordinate = requested && F.episodeOf(requested)
    if (!original || !wanted || (requested && !coordinate)) return null
    const seen = new Set([original.origin])
    for (const id of excluded) if (catalogs.has(id)) seen.add(catalogs.get(id).origin)
    const active = () => !signal?.aborted && ticket === epoch && catalogs.get(original.id) === original
    for (const source of catalogs.values()) {
      if (!active()) return null
      if (seen.has(source.origin)) continue
      seen.add(source.origin)
      const title = await matchCatalog(source, wanted, active, signal)
      if (!title || !active()) continue
      if (item.edition && item.edition !== title.edition || item.language && title.language &&
          ![title.language,...(title.languages || [])].includes(item.language)) continue
      if (coordinate && !title.episodes.some(e => e.season === coordinate.season && e.episode === coordinate.episode)) continue
      const episodes = await Promise.all(title.episodes.map(async e => {
        const episode = {...e, titleURL:item.url, id:await F.episodeID(item.url, e.season, e.episode)}
        episodeSources.set(episode, episodeSources.get(e))
        return episode
      }))
      if (!active()) return null
      return {...title, title:item.title, url:item.url, episodes, playbackCatalogId:source.id,
        playbackProvider:source.name, imdb:item.imdb || title.imdb, year:item.year || title.year}
    }
    return null
  }

  async function playableDetail(item, requested, signal, {refresh = false} = {}) {
    let primary, failure
    try {
      primary = await detail(item, {signal,refresh})
      if (!requested || primary.episodes.some(e => e.season === requested.season && e.episode === requested.episode)) return primary
    } catch (error) { failure = error }
    if (!signal?.aborted) {
      const substitute = await alternate(primary || item, requested, [], signal)
      if (substitute) return substitute
    }
    // A user can still choose another available episode explicitly.
    if (primary) return primary
    throw failure
  }

  function markerInterval(raw, local) {
    const start = local && Array.isArray(raw) ? raw[0] : raw?.start_sec
    const end = local && Array.isArray(raw) ? raw[1] : raw?.end_sec
    if (!Number.isFinite(start) || !Number.isFinite(end) || start < 0 || end <= start || end > 86400 ||
      Array.isArray(raw) && raw.length !== 2) return null
    return [start, end]
  }

  function safeMarkers(remote, local) {
    const result = {}
    for (const type of markerTypes) {
      const own = local?.[type] != null
      const raw = own ? local[type] : remote?.[type]
      const range = markerInterval(raw, own)
      if (!range) continue
      if (type !== 'post_credits') {
        const confidence = own && Array.isArray(raw) ? 1 : raw?.confidence
        if (!Number.isFinite(confidence) || confidence < .75 || confidence > 1 ||
          !own && remote?.['no_' + type] || type !== 'outro' && range[1] > 1200) continue
      }
      result[type] = range
    }
    // A malformed known scene must never turn into permission to skip over it.
    if ((local?.post_credits ?? remote?.post_credits) != null && !result.post_credits) delete result.outro
    return result
  }

  function boundedCache(cache, key, value, limit = 200) {
    if (!cache.has(key) && cache.size >= limit) cache.delete(cache.keys().next().value)
    cache.set(key, value)
    return value
  }

  async function markerJSON(address, host) {
    // Public metadata only, with no catalog/player host, credentials, or remote code.
    const target = F.https(address, [host])
    let timer
    try {
      const data = await Promise.race([
        window.KinoTransport.text(target.href, {allowedHosts: [host], maxBytes: 256 * 1024,
          headers: {Accept: 'application/json'}}),
        new Promise((_, reject) => { timer = setTimeout(() => reject(Error('Zeitmarken nicht verfügbar.')), 4500) }),
      ])
      if (typeof data !== 'string' || new TextEncoder().encode(data).byteLength > 256 * 1024) return null
      return JSON.parse(data)
    } finally { clearTimeout(timer) }
  }

  async function markerIdentity(title) {
    if (imdbID.test(title?.imdb || '')) return title.imdb
    if (!title?.isSeries || typeof title.title !== 'string') return null
    const name = title.title.slice(0, 180).replace(/\s*\(\d{4}\).*$/, '').trim()
    if (!name) return null
    const year = Number.isInteger(title.year) && title.year >= 1800 && title.year <= 2199 ? title.year : null
    const key = JSON.stringify([name, year])
    if (!markerIdentities.has(key)) {
      const pending = (async () => {
        const shows = await markerJSON('https://api.tvmaze.com/search/shows?q=' + encodeURIComponent(name), 'api.tvmaze.com')
        if (!Array.isArray(shows) || shows.length > 100) return null
        const comparable = text => text.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
          .replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
        const matches = shows.filter(row => typeof row?.show?.name === 'string' && row.show.name.length <= 180 &&
          comparable(row.show.name) === comparable(name) &&
          (!year || typeof row.show.premiered === 'string' && row.show.premiered.startsWith(String(year))))
        const id = matches.length === 1 ? matches[0].show.externals?.imdb : null
        return imdbID.test(id || '') ? id : null
      })().catch(() => null)
      boundedCache(markerIdentities, key, pending)
    }
    return markerIdentities.get(key)
  }

  async function markers(title, episode) {
    const local = episode?.segments
    try {
      if (title?.isSeries && (!Number.isInteger(episode?.season) || episode.season < 1 || episode.season > 999 ||
        !Number.isInteger(episode?.episode) || episode.episode < 1 || episode.episode > 9999)) return safeMarkers(null, local)
      const id = await markerIdentity(title)
      if (!id) return safeMarkers(null, local)
      const query = new URLSearchParams({imdb_id: id})
      if (title.isSeries) {
        query.set('season', episode.season)
        query.set('episode', episode.episode)
      } else query.set('is_movie', 'true')
      const key = query.toString()
      if (!markerResponses.has(key)) {
        const pending = markerJSON('https://api.introdb.app/segments?' + key, 'api.introdb.app').catch(() => null)
        boundedCache(markerResponses, key, pending)
      }
      const remote = await markerResponses.get(key)
      return safeMarkers(remote && !Array.isArray(remote) && typeof remote === 'object' ? remote : null, local)
    } catch { return safeMarkers(null, local) }
  }

  function diagnostics() {
    return [
      {label: 'Kataloge', value: String(catalogs.size)},
      {label: 'Videolinks', value: String(media.size)},
      {label: 'Letzter Abruf', value: lastRequest},
      ...(window.KinoTransport?.diagnostics?.() || []),
    ]
  }

  // Names from a sitemap are discovery hints. A preview or a room still needs
  // verified details before it can use these entries.
  async function inventory(limit = 4000, {refresh=false} = {}) {
    const ticket = epoch
    const records = await Promise.allSettled([...catalogs.values()].flatMap(source =>
      source.index ? [homeOne(source,false,refresh), readIndex(source)] : [homeOne(source,false,refresh)]))
    if (ticket !== epoch) return []
    const items = new Map([...media.values()].map(title => [title.url, title]))
    for (const row of records) {
      if (row.status !== 'fulfilled') continue
      for (const item of row.value) {
        if (items.size >= limit) break
        if (!items.has(item.url)) items.set(item.url, item)
      }
    }
    const entries = [...items.values()]
    await restoreDisputes(entries)
    return entries.map(item => {
      const cached = titleCache.get(item.url)
      return cached && cached.until > Date.now() ? forSelection(item,cached.item) : item
    })
  }

  window.KinoProvider = {setCatalogs, setMedia, home, search, inventory, categories, categoryPage, detail, playableDetail, alternate, sources, markers, diagnostics, disputed}
})()
