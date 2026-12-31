(() => {
  'use strict'

  let logic
  let metadata = []
  const references = new Map()
  let aliases
  const basic = row => row?.url && row?.title && !KinoFormats.isMediaID(row.url)
  const normal = label => String(label || '').toLowerCase().replace(/ß/g, 'ss').normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]/g, '')
  const invalidName = /(?:[a-z]{2,}:\/\/|\\|[?&](?:token|key|sig)=)/i

  function bundled(name) {
    return new Promise(resolve => {
      const request = new XMLHttpRequest()
      request.open('GET', name, true)
      request.timeout = 7000
      request.onload = () => {
        try {
          if (![0, 200].includes(request.status)) throw Error()
          resolve(JSON.parse(request.responseText))
        } catch { resolve(null) }
      }
      request.onerror = request.ontimeout = () => resolve(null)
      request.send()
    })
  }

  const ready = Promise.all([bundled('film-data.json'), bundled('film-model.json')]).then(([data, model]) => {
    metadata = Array.isArray(data) ? data : []
    if (!window.KinoCore) return null
    logic = KinoCore.create(metadata, model || {version:1, dimensions:64, vectors:{}})
    return {logic, model:Boolean(model?.vectors && Object.keys(model.vectors).length)}
  }).catch(() => null)

  function enrich(value) {
    const item = value.year ? value : {...value, year:Number(String(value.title || '').match(/(?:\s|[([])((?:18|19|20)\d{2})[)\]]?\s*$/)?.[1]) || undefined}
    const row = window.KinoMetadata?.disagree(item) || window.KinoProvider?.disputed?.(item.url)
      ? {...item,identityConflict:true} : item
    return logic?.enrich(row) || row
  }

  async function identity(row) {
    if (!basic(row) || invalidName.test(row.title) || !normal(row.title)) return null
    if (!logic && !await ready) return null
    const item = enrich(row)
    if (item.identityConflict || !KinoCore.norm(KinoCore.titleOf(item)) && !item.imdb) return null
    const key = JSON.stringify([item.title, item.year, item.imdb])
    if (!references.has(key)) {
      if (references.size >= 2500) references.delete(references.keys().next().value)
      references.set(key, KinoCore.identity(item, KinoFormats.sha256).catch(() => null))
    }
    return references.get(key)
  }

  async function media(title, episode) {
    const ref = await identity(title)
    if (!ref || title.isSeries && !KinoFormats.episodeOf(episode)) return null
    return {...ref, season:title.isSeries ? episode.season : 0, episode:title.isSeries ? episode.episode : 0}
  }

  async function available(limit = 450, options) {
    await ready
    const found = await (KinoProvider.inventory?.(limit,options) || KinoProvider.home(options))
    return (found || []).filter(basic).slice(0, limit).map(enrich).filter(row => !row.identityConflict)
  }

  async function matching() {
    const list = await available(4500)
    // Send the same public identity as the other clients. Prefer confirmed
    // references to guesses from index labels when the inventory is large.
    const rank = item => item.imdb ? 0 : item.year ? 1 : item.poster ? 2 : 3
    const films = list.filter(row => !row.isSeries).sort((a,b)=>rank(a)-rank(b)).slice(0, 300)
    const result = new Map()
    const known = new Set()
    for (const row of films) {
      const ref = await identity(row)
      if (!ref || known.has(ref.alias) || known.has(ref.id)) continue
      known.add(ref.alias)
      known.add(ref.id)
      result.set(ref.id, row)
      if (result.size === 200) break
    }
    return result
  }

  function agrees(ref, remote) {
    if (!ref) return false
    if (ref.id.startsWith('tt') && remote.id.startsWith('tt')) return ref.id === remote.id
    return ref.alias === remote.alias || ref.id === remote.id
  }

  async function contradictoryAlias(remote, local) {
    if (remote.season || !remote.id.startsWith('tt') || !remote.alias ||
        remote.alias === remote.id || remote.alias === local.alias) return false
    if (remote.alias.startsWith('tt')) return true
    if (!/^n[a-f0-9]{64}$/.test(remote.alias)) return false
    // Alternate-language titles can legitimately have different hashes.
    // Reject a disagreement only if the alias itself unambiguously maps to
    // another known movie, never by approximate spelling or title alone.
    aliases ||= (async () => {
      const known = new Map()
      await Promise.all(metadata.flatMap(item => [item.title,...(item.names || [])].map(async title => {
        const {alias} = await KinoCore.identity({title,year:item.year},KinoFormats.sha256)
        const previous = known.get(alias)
        known.set(alias,previous === undefined || previous === item.imdb ? item.imdb : null)
      })))
      return known
    })()
    const expected = (await aliases).get(remote.alias)
    return !!expected && expected !== remote.id
  }

  async function verify(candidate, remote, signal) {
    await ready
    if (signal.aborted || !basic(candidate)) return null
    // Let a fresh authoritative pair clear a previous catalog dispute.
    // A user-supplied conflict on its own is still rejected.
    const recheck = KinoProvider.disputed?.(candidate.url)
    if (!recheck && enrich(candidate).identityConflict) return null
    const wanted = {season:remote.season || 1,episode:remote.episode || 1}
    // A previous lobby visit may have cached a now unavailable source.
    const item = enrich(await KinoProvider.playableDetail(candidate, wanted, signal, {refresh:true}))
    if (signal.aborted || item.identityConflict || Boolean(item.isSeries) !== Boolean(remote.season) ||
        (!recheck || !candidate.identityConflict) && KinoMetadata.disagree(candidate,item)) return null
    const episode = item.episodes?.find(row => row.season === wanted.season && row.episode === wanted.episode)
    const ref = await identity(item)
    if (!episode || !agrees(ref, remote) || await contradictoryAlias(remote,ref) || signal.aborted) return null
    return {title:preferredTracks(item,candidate), episode}
  }

  // Resolve against one's own catalog only. A title guessed from a sitemap
  // must pass a second identity check on the real detail page.
  async function resolve(remote, prior, signal) {
    const known = metadata.find(row => row.imdb === remote.id)
    const candidates = new Map()
    const add = item => { if (basic(item)) candidates.set(item.url, item) }
    add(prior)
    if (prior && !signal.aborted) {
      const confirmed = await verify(prior, remote, signal).catch(() => null)
      if (confirmed) return confirmed
    }
    const names = known ? [known.title, ...(known.names || [])].map(normal) : []
    if (known) {
      for (const query of [known.title, ...(known.names || [])].slice(0, 3)) {
        if (signal.aborted) return null
        const matches = await KinoProvider.search(query).catch(() => [])
        for (const item of matches) if (names.includes(normal(item.title).replace(/(?:19|20)\d{2}$/, ''))) add(item)
      }
    }
    const rows = await available(6000)
    for (let index = 0; index < rows.length && !signal.aborted && candidates.size < 10; index += 32) {
      const slice = rows.slice(index, index+32)
      const refs = await Promise.all(slice.map(identity))
      for (const [offset, ref] of refs.entries()) if (agrees(ref, remote)) add(slice[offset])
    }
    const found = []
    for (const candidate of candidates.values()) {
      if (signal.aborted) return null
      const match = await verify(candidate, remote, signal).catch(() => null)
      if (match) {
        if (matchingIMDb(match.title, remote)) return match
        found.push(match)
      }
    }
    const certain = new Set(found.map(row => row.title.imdb).filter(Boolean))
    return found.length === 1 || certain.size === 1 && found.every(row => row.title.imdb) ? found[0] : null
  }

  function matchingIMDb(title, remote) { return title.imdb && title.imdb === remote.id }

  function preferredTracks(item, source) {
    if (!item || item.identityConflict) return item
    const audio = source?.preferredAudio
    const text = source?.preferredSubtitle
    if (!audio && !text) return item
    return {...item,
      ...(audio && item.languages?.includes(audio) && {preferredAudio:audio}),
      ...(text && item.subtitleLanguages?.includes(text) && {preferredSubtitle:text})}
  }

  async function related(title, signal) {
    await ready
    if (!logic || signal.aborted) return null
    const selected = enrich(title)
    if (selected.identityConflict) return null
    const data = await available(1200)
    if (signal.aborted) return null
    const actual = new Map(data.filter(item => !item.isSeries).map(row => [row.url, row]))
    const collection = metadata.filter(item => !item.isSeries && selected.collection && item.collection === selected.collection)
    const hints = new Set(collection.flatMap(item => [item.title, ...(item.names || [])]).map(normal))
    if (collection.length) {
      const query = selected.collection.replace(/\s*[-–:]?\s*(?:filmreihe|collection|reihe)\s*$/i, '')
      const matches = query.length > 1 ? await KinoProvider.search(query).catch(() => []) : []
      for (const item of matches) if (!item.isSeries) {
        const row = enrich(item)
        const known = actual.get(item.url)
        if (row.identityConflict || KinoMetadata.disagree(known,row)) actual.delete(item.url)
        else if (!known) actual.set(item.url,row)
      }
      // Only resolve a small, plausible list on the TV. This step confirms
      // IMDb or exact title and release year instead of trusting a URL label.
      const candidates = [...actual.values()].filter(row => row.url !== title.url &&
        (row.collection === selected.collection || hints.has(normal(row.title).replace(/(?:19|20)\d{2}$/, ''))))
      candidates.sort((a,b) => Number(!!b.collection) - Number(!!a.collection))
      const pending = candidates.slice(0,18)
      // Do not surface a part that could not be checked in this pass.
      for (const row of candidates) actual.delete(row.url)
      const worker = async () => {
        while (pending.length && !signal.aborted) {
          const row = pending.shift()
          try {
            const detail = enrich(await KinoProvider.detail(row, {signal}))
            if (!detail.isSeries && !KinoMetadata.disagree(row,detail)) actual.set(row.url, detail)
          } catch { actual.delete(row.url) }
        }
      }
      await Promise.all([worker(), worker()])
    }
    if (signal.aborted) return null
    return logic.related(selected, [...actual.values()].filter(row => !row.identityConflict))
  }

  function verifiedMeta(title) {
    const item = enrich(title)
    if (item.identityConflict || item.isSeries || !item.imdb) return null
    return metadata.find(record => record.imdb === item.imdb && (!item.year || Number(item.year) === record.year))
  }

  function hasTrailer(title) {
    if (enrich(title).identityConflict) return false
    const data = verifiedMeta(title)
    return Boolean(title.trailers?.length || data?.trailer || data?.trailerPage)
  }

  async function trailers(title, signal) {
    await ready
    if (signal.aborted || enrich(title).identityConflict) return []
    const list = [...(title.trailers || [])]
    const data = verifiedMeta(title)
    const add = trailer => {
      if (trailer?.url) list.push({...trailer, kind:'trailer', titleID:title.url})
    }
    if (data?.trailer) add(data.trailer)
    const page = data?.trailerPage
    if (page && !signal.aborted && !list.some(item => item.language === 'de') && window.KinoCore?.parseTrailerPage) {
      try {
        const url = KinoFormats.https(page.url,['www.videobuster.de'])
        if (url.pathname.startsWith('/trailer/') && !url.search && !url.port) {
          const html = await KinoTransport.text(url.href, {allowedHosts:[url.hostname],maxBytes:2*1024*1024,
            priority:'playback',redirect:'error',signal})
          if (!signal.aborted) {
            const trailer = KinoCore.parseTrailerPage(page,html)
            if (/^https:\/\/vod-cache-\d+\.cdnflix\.de\/clips\/[^/?#]+\/public\/[^?#]+\.mp4$/.test(trailer?.url)) add(trailer)
          }
        }
      } catch { /* Covers stay in place if the public trailer page has changed. */ }
    }
    return list.sort((a,b) => Number(b.language === 'de') - Number(a.language === 'de'))
  }

  async function search(query, signal) {
    const active = await ready
    if (!active?.model || !logic?.search) throw Error('Das lokale Modell fehlt.')
    const intent = KinoCore.intent(query)
    const requiresDetail = Boolean(intent.filterTracks || intent.min || intent.max)
    // Refresh the catalog once per search, then check selected details only.
    const availableRows = await available(4500,{refresh:requiresDetail})
    if (signal.aborted) return []
    const rows = new Map(availableRows.map(item=>[item.url,item]))
    if (requiresDetail) {
      // Cards, cached details and sitemap hints can all be stale. Only
      // reinsert results after a fresh detail response for this search.
      const candidates = availableRows.filter(item => intent.series === intent.film || Boolean(item.isSeries) === intent.series)
      rows.clear()
      // Rank plausible matches before spending time loading missing details.
      // The unmodified query is applied again only after facts are available.
      const possible = intent.q.replace(/\b(?:(?:auf|kein(?:e|en|er|es)?|ohne|nicht(?: auf)?) )?(deutsch|englisch|franzosisch|spanisch|italienisch|german|english|french|spanish|italian)\b/g,'')
        .replace(/\b(?:untertitel\w*|subtitles?|tonspur\w*)\b/g,'')
        .replace(/\b\d+(?:\.\d+)?\s*(?:(?:stunden?|std|h)(?:\s*(?:und\s+)?\d{1,2}\s*(?:minuten?|min|m)?)?|minuten?|min|m)\b/g,'')
      const preferred = logic.search(query,candidates)
      const ranked = [...preferred, ...logic.search(possible,candidates)]
      const pending = [...new Map(ranked.map(match=>[match.item.url,match.item])).values()].slice(0,12)
      const resolving = new Set(pending.map(item=>item.url))
      for (const item of candidates) {
        if (pending.length >= 12) break
        if (!resolving.has(item.url)) pending.push(item)
      }
      const worker = async () => {
        while (pending.length && !signal.aborted) {
          const row = pending.shift()
          try {
            const detail = enrich(await KinoProvider.detail(row, {signal,refresh:true,fromInventory:true}))
            const lengths = detail.episodeRuntimes
            const suitable = !(intent.min || intent.max) || !lengths || lengths.every(value =>
              value > 0 && (!intent.min || (intent.minExclusive ? value > intent.min : value >= intent.min)) &&
              (!intent.max || (intent.maxExclusive ? value < intent.max : value <= intent.max)))
            if (suitable && !KinoMetadata.disagree(row,detail)) rows.set(row.url,detail)
            else rows.delete(row.url)
          } catch { rows.delete(row.url) }
        }
      }
      await Promise.all([worker(),worker()])
    }
    if (signal.aborted) return []
    const results = logic.search(query,[...rows.values()])
    if (!intent.lang && !intent.subtitles?.length) return results
    return results.map(match => ({...match, item:preferredTracks(match.item,
      {preferredAudio:intent.lang,preferredSubtitle:intent.subtitles?.[0]})}))
  }

  window.KinoTVGuide = {ready, core:() => logic, search, hasTrailer, trailers, enrich, identity, media, available, matching, resolve, verify, related,
    preferredTracks, clear:() => references.clear()}
})()
