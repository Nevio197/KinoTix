(() => {
  'use strict'

  const ids = /^tt\d{7,12}$/
  const list = value => Array.isArray(value) ? value : value == null ? [] : [value]
  const cleanName = text => typeof text === 'string' ? text.replace(/\s*[\[(](?:18|19|20)\d{2}[\])]\s*$/, '')
    .normalize('NFKC').toLocaleLowerCase('de').replace(/[^\p{L}\p{N}]+/gu, ' ').trim() : ''
  const year = value => {
    const first = /^(\d{4})(?:-\d\d(?:-\d\d)?(?:T.*)?)?$/.exec(String(value))
    return first && Number(first[1]) >= 1888 && Number(first[1]) <= 2100 ? Number(first[1]) : undefined
  }

  function labels(input) {
    return list(input).slice(0, 12).flatMap(item => {
      const name = typeof item === 'string' ? item : item?.name
      if (typeof name !== 'string') return []
      return name.split(/[,;/]/).map(x => x.trim()).filter(x =>
        /^[\p{L}\p{N}][\p{L}\p{N} .&+–-]{0,39}$/u.test(x))
    }).slice(0, 10)
  }

  function language(raw) {
    const name = String(raw || '').trim().toLowerCase()
    const code = ({deutsch:'de',german:'de',deu:'de',ger:'de',english:'en',englisch:'en',eng:'en',
      französisch:'fr',french:'fr',fra:'fr',spanisch:'es',spanish:'es',spa:'es',italienisch:'it',italian:'it'})[name] ||
      /^([a-z]{2})(?:[-_][a-z]{2})?$/.exec(name)?.[1]
    return code || ''
  }

  function seconds(iso) {
    if (typeof iso !== 'string') return 0
    const match = /^PT(?:(\d{1,2})H)?(?:(\d{1,3})M)?(?:(\d{1,4})S)?$/i.exec(iso)
    if (!match) return 0
    const total = 3600 * Number(match[1] || 0) + 60 * Number(match[2] || 0) + Number(match[3] || 0)
    return total < 86400 ? total : 0
  }

  function edition(raw) {
    if (typeof raw !== 'string') return ''
    const text = raw.trim().replace(/\s+/g,' ')
    return /^[\p{L}\p{N}][\p{L}\p{N}\s.'’&+()/–-]{0,79}$/u.test(text) ? text : ''
  }

  function spokenTracks(raw) {
    if (raw == null || raw === '') return {}
    // An explicit but unrecognised or negative statement must override a
    // positive card. Absence of the field alone may inherit catalog audio.
    const values = list(raw).slice(0,12).map(entry => typeof entry === 'string' ? entry : entry?.name)
      .filter(value => typeof value === 'string' && value.length < 240)
    const split = window.KinoCore?.trackLanguages?.(values)
    const included = new Set(split?.audio || []), excluded = new Set()
    for (const track of labels(raw)) {
      const negative = track.match(/^(?:kein(?:e|en|er|es)?|ohne|nicht(?: auf)?|no|not(?: in)?)\s+(.+)$/i)
      const code = language(negative ? negative[1] : track)
      if (code) (negative ? excluded : included).add(code)
    }
    const languages = [...included].filter(code => !excluded.has(code))
    return {languages,language:languages.includes('de') ? 'de' : languages[0] || '',
      ...(split?.subtitles.length && {subtitleLanguages:split.subtitles})}
  }

  function combineDetails(...sources) {
    const result = Object.assign({}, ...sources)
    // Audio and subtitle declarations are independent. If the heading and
    // structured metadata disagree, keep only the corroborated tracks.
    for (const field of ['languages','subtitleLanguages']) {
      const tracks = sources.map(item => item[field]).filter(Array.isArray)
      if (tracks.length < 2) continue
      result[field] = tracks[0].filter(code => tracks.every(values => values.includes(code)))
      if (field === 'languages') Object.assign(result,spokenTracks(result[field]))
    }
    return result
  }

  function properties(raw) {
    if (raw.identityConflict) return {identityConflict:true}
    const result = {}
    if (ids.test(raw.imdb)) result.imdb = raw.imdb
    if (year(raw.year)) result.year = year(raw.year)
    const runtime = Number(raw.runtime)
    if (Number.isFinite(runtime) && runtime > 0 && runtime < 1440) result.runtime = Math.ceil(runtime)
    const genres = labels(raw.genres)
    if (genres.length) result.genres = [...new Set(genres)]
    Object.assign(result,spokenTracks(raw.languages ?? raw.audioLanguages ?? raw.language))
    const captions = spokenTracks(raw.subtitleLanguages ?? raw.subtitleLanguage)
    if (captions.languages) result.subtitleLanguages = captions.languages
    const cut = edition(raw.edition)
    if (cut) result.edition = cut
    return result
  }

  function listing(node) {
    if (!node) return {}
    const get = name => node.getAttribute('data-kt-' + name) || node.getAttribute('data-' + name)
    return properties({imdb:get('imdb'), year:get('year'), genres:get('genres'), runtime:get('runtime'),
      languages:get('audio-languages') || get('audio-language'),
      subtitleLanguages:get('subtitle-languages') || get('subtitle-language'), edition:get('edition')})
  }

  // Keep the conflict marker through caches and profile changes. A playable
  // URL and an unambiguous cross-device identity are separate requirements.
  function disagree(...sources) {
    const years = new Set(), references = new Set()
    for (const source of sources) {
      if (!source) continue
      if (source.identityConflict) return true
      const suffix = /[\[(]((?:18|19|20)\d{2})[\])]\s*$/.exec(source.title || '')
      if (year(suffix?.[1])) years.add(year(suffix[1]))
      if (year(source.year)) years.add(year(source.year))
      if (ids.test(source.imdb)) references.add(source.imdb)
    }
    if (years.size > 1 || references.size > 1) return true
    // Compare each title against the combined evidence. A card can omit its
    // own ID while the detail page identifies a different, known film.
    if (sources.length < 2 || sources.some(source => source?.isSeries)) return false
    const core = window.KinoTVGuide?.core?.()
    if (!core) return false
    const [imdb] = references, [release] = years
    const known = new Set()
    for (const source of sources) {
      if (typeof source?.title !== 'string' || !source.title.trim()) continue
      const item = core.enrich({title:source.title, year:release, imdb})
      if (item.identityConflict) return true
      if (item.imdb) known.add(item.imdb)
    }
    return known.size > 1
  }

  function schemaItems(page) {
    const items = []
    for (const block of [...page.querySelectorAll('script[type="application/ld+json"]')].slice(0, 12)) {
      if (!block.textContent || block.textContent.length > 120000) continue
      try {
        for (const root of list(JSON.parse(block.textContent)).slice(0, 50)) {
          items.push(...list(root?.['@graph'] || root).slice(0, 50))
        }
      } catch { /* An invalid metadata block must not affect playback. */ }
    }
    return items
  }

  const isType = (item, type) => list(item?.['@type']).some(name =>
    typeof name === 'string' && name.replace(/^https?:\/\/schema\.org\//, '') === type)
  function externalIDs(record) {
    const matches = list(record?.sameAs).map(url => typeof url === 'string' &&
      /^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d{7,12})(?:[/?#]|$)/.exec(url)?.[1]).filter(Boolean)
    return [...new Set(matches)]
  }

  function relevant(record, title) {
    if (!isType(record, title.isSeries ? 'TVSeries' : 'Movie')) return false
    if (title.imdb && externalIDs(record).includes(title.imdb)) return true
    const wanted = cleanName(title.title)
    return wanted && [record.name, record.alternateName].some(label => cleanName(label) === wanted)
  }

  function allowedVideo(raw, title, base, hosts) {
    // Never infer a trailer from a player, a generic video tag, a link
    // containing the word 'trailer' or from a timed extract of the feature.
    if (typeof raw !== 'string' || raw.includes('#')) return null
    const address = KinoFormats.safeAddress(raw, base, hosts)
    if (!address || !KinoFormats.accountVideoURL(address.href) ||
        !/\.(?:mp4|m4v|webm)$/i.test(address.pathname)) return null
    const path = address.origin + address.pathname
    const conflicts = [title.address, ...title.episodes.flatMap(e => e.sources || [])]
    if (conflicts.some(url => {
      try { const main = new URL(url); return path === main.origin + main.pathname }
      catch { return false }
    })) return null
    return address.href
  }

  function detail(page, title, base, hosts, heading) {
    const body = listing(page.body)
    const headline = listing(heading)
    const fields = combineDetails(body,headline)
    const records = schemaItems(page).filter(item => relevant(item, {...title,...fields}))
    if (records.length > 10 || records.some(record => list(record.sameAs).length > 20)) return {identityConflict:true}
    const claims = records.flatMap(record => [
      {title:record.name,year:year(record.datePublished)},
      ...externalIDs(record).map(imdb => ({imdb}))
    ])
    if (disagree(title, body, headline, ...claims)) return {identityConflict:true}
    if (records.length !== 1) return fields
    const info = records[0]
    // inLanguage can refer to the original film or a page translation. Only
    // an explicit audio track is evidence for a hard playback-language filter.
    const result = combineDetails(properties({imdb:externalIDs(info)[0], year:info.datePublished, genres:info.genre,
      runtime:seconds(info.duration || info.timeRequired) / 60, languages:info.audioLanguage,
      subtitleLanguages:info.subtitleLanguage ?? info.subtitleLanguages, edition:info.version}),fields)
    const trailers = []
    for (const entry of list(info.trailer).slice(0, 8)) {
      if (!isType(entry, 'VideoObject')) continue
      const address = allowedVideo(entry.contentUrl, title, base, hosts)
      if (!address) continue
      const length = seconds(entry.duration)
      if (entry.duration && (!length || length > 360 || result.runtime && length >= result.runtime * 60)) continue
      if (entry.name && /\b(?:clip|ausschnitt|scene|szene|episode|folge|ganzer film|full movie)\b/i.test(entry.name)) continue
      trailers.push({url:address, language:language(labels(entry.inLanguage)[0]), duration:length,
        titleID:title.url, kind:'trailer'})
    }
    if (trailers.length) result.trailers = trailers.sort((a,b) => Number(b.language === 'de') - Number(a.language === 'de'))
    return result
  }

  window.KinoMetadata = {listing, detail, properties, language, edition, spokenTracks, disagree}
})()
