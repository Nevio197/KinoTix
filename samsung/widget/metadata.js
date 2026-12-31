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

  function properties(raw) {
    const result = {}
    if (ids.test(raw.imdb)) result.imdb = raw.imdb
    if (year(raw.year)) result.year = year(raw.year)
    const runtime = Number(raw.runtime)
    if (Number.isFinite(runtime) && runtime > 0 && runtime < 1440) result.runtime = Math.ceil(runtime)
    const genres = labels(raw.genres)
    if (genres.length) result.genres = [...new Set(genres)]
    const languages = labels(raw.languages).map(language).filter(Boolean)
    if (languages.length) {
      result.languages = [...new Set(languages)]
      result.language = result.languages.includes('de') ? 'de' : result.languages[0]
    }
    const edition = labels(raw.edition)[0]
    if (edition) result.edition = edition
    return result
  }

  function listing(node) {
    if (!node) return {}
    const get = name => node.getAttribute('data-kt-' + name) || node.getAttribute('data-' + name)
    return properties({imdb:get('imdb'), year:get('year'), genres:get('genres'), runtime:get('runtime'),
      languages:get('audio-languages'), edition:get('edition')})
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
  function externalID(record) {
    const matches = list(record?.sameAs).map(url => typeof url === 'string' &&
      /^https?:\/\/(?:www\.)?imdb\.com\/title\/(tt\d{7,12})(?:[/?#]|$)/.exec(url)?.[1]).filter(Boolean)
    return new Set(matches).size === 1 ? matches[0] : null
  }

  function compatible(record, title) {
    if (!isType(record, title.isSeries ? 'TVSeries' : 'Movie')) return false
    const imdb = externalID(record)
    const release = year(record.datePublished)
    if (release && title.year && title.year !== release) return false
    if (imdb && title.imdb) return imdb === title.imdb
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

  function detail(page, title, base, hosts) {
    const records = schemaItems(page).filter(item => compatible(item, title))
    if (records.length !== 1) return {}
    const info = records[0]
    const result = properties({imdb:externalID(info), year:info.datePublished, genres:info.genre,
      runtime:seconds(info.duration || info.timeRequired) / 60, languages:info.audioLanguage || info.inLanguage,
      edition:info.version})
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

  window.KinoMetadata = {listing, detail, properties, language}
})()
