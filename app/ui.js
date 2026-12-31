const { request, status, platform } = window.kino
document.documentElement.dataset.platform = platform
const main = document.querySelector('#main')
const query = document.querySelector('#query')
const linkDialog = document.querySelector('#link-dialog')
let viewId = 0
let page = 1
let history = []
let library
let updateView
let syncView
let detail
let active
let observePlayer
let returnTo = () => showHome()

function make(tag, text, classes) {
  const node = document.createElement(tag)
  if (text) node.textContent = text
  if (classes) node.className = classes
  return node
}
function action(text, handler, classes) {
  const node = make('button', text, classes)
  node.type = 'button'
  node.addEventListener('click', () => Promise.resolve(handler()).catch(error => {
    const message = make('p', cleanError(error), 'inline-error')
    message.setAttribute('role','alert')
    node.after(message)
  }))
  return node
}
function icon(name) {
  const namespace = 'http://www.w3.org/2000/svg'
  const svg = document.createElementNS(namespace,'svg')
  const use = document.createElementNS(namespace,'use')
  svg.classList.add('icon')
  svg.setAttribute('aria-hidden','true')
  use.setAttribute('href','#icon-'+name)
  svg.append(use)
  return svg
}
function iconAction(name, text, handler, classes, showLabel = true) {
  const button = action(showLabel ? text : '',handler,classes)
  if (!showLabel) {
    button.setAttribute('aria-label',text)
    button.title = text
  }
  button.prepend(icon(name))
  return button
}
function imageFor(item, className = '', loading = 'lazy') {
  const image = make('img','',className)
  image.alt = ''
  image.loading = loading
  image.referrerPolicy = 'no-referrer'
  image.src = item.poster
  return image
}
const pendingCovers=new Map()
const coverItems=new WeakMap()
let loadingCovers=0
// The preview is a sibling of the cover. Replacing the complete container
// would detach a playing video when a slow cover or an image error arrives.
function replaceCover(container,node) {
  const previous=container.querySelector(':scope > img, :scope > .icon')
  if (previous) previous.replaceWith(node)
  else container.prepend(node)
}
const visibleCovers=new IntersectionObserver(entries=>{
  for (const entry of entries) {
    if (entry.isIntersecting) pendingCovers.set(entry.target,coverItems.get(entry.target))
    else pendingCovers.delete(entry.target)
  }
  loadCovers()
},{root:main})
function loadCovers() {
  while (loadingCovers<2 && pendingCovers.size) {
    const [container,item]=pendingCovers.entries().next().value
    pendingCovers.delete(container)
    visibleCovers.unobserve(container)
    if (!container.isConnected || !item) continue
    loadingCovers++
    void request('catalog-cover',{url:item.url}).then(poster=>{
      if (!container.isConnected || !poster || poster===item.poster) return
      const image=imageFor({...item,poster})
      image.addEventListener('error',()=>image.replaceWith(icon('play')),{once:true})
      replaceCover(container,image)
    }).catch(()=>{}).finally(()=>{loadingCovers--;loadCovers()})
  }
}
function art(item) {
  const container = make('span', '', 'card-art')
  const missing=()=>{
    replaceCover(container,icon('play'))
    if (!item.skipCoverLookup && item.url?.startsWith('catalog:')) {
      coverItems.set(container,item)
      visibleCovers.observe(container)
    }
  }
  if (!item.poster) {
    missing()
    return container
  }
  const image = imageFor(item)
  image.addEventListener('error', missing, { once:true })
  container.append(image)
  return container
}
const lastEpisode = item => item?.last && item.episodes?.[item.last]
function progressFor(item) {
  const episode = lastEpisode(item)
  return episode && !episode.finished && episode.time > 0 && episode.time < episode.duration ? episode : null
}
function progressBar(episode, classes) {
  const rail = make('progress', '', classes)
  rail.max = episode.duration
  rail.value = episode.time
  rail.setAttribute('aria-label','Wiedergabefortschritt')
  return rail
}
function historyText(item) {
  const previous = lastEpisode(item)
  if (!previous) return ''
  const [season,episode] = item.last.split(':')
  if (item.isSeries) return 'Staffel ' + season + ' · Folge ' + episode
  return previous.finished ? 'Gesehen' : ''
}
function remaining(episode) {
  const minutes = Math.ceil((episode.duration - episode.time) / 60)
  if (minutes < 60) return 'Noch ' + minutes + ' Min.'
  const hours = Math.floor(minutes / 60)
  return 'Noch ' + hours + ' Std.' + (minutes % 60 ? ' ' + minutes % 60 + ' Min.' : '')
}
function heroArtwork(hero, item) {
  if (!item.poster) return
  const background = imageFor(item,'hero-media','eager')
  const poster = imageFor(item,'hero-poster','eager')
  hero.classList.add('has-art')
  background.addEventListener('error', () => {
    hero.classList.remove('has-art')
    background.remove()
    poster.remove()
  }, { once:true })
  hero.append(background,poster)
}
function feature(item, episode = null) {
  const hero = make('section','','hero hero-detail')
  heroArtwork(hero,item)
  const body = make('div','','hero-content')
  if (episode) body.append(make('p','Weiterschauen','eyebrow'))
  body.append(make('h1',item.title,'hero-title'))
  const meta = episode ? historyText(item) : (item.isSeries ? 'Serie' : 'Film')
  if (meta) body.append(make('p',meta,'hero-meta'))
  if (episode) {
    const position = make('div','','progress-block')
    position.append(progressBar(episode),make('span',remaining(episode),'remain'))
    body.append(position)
  }
  const controls = make('div','','actions')
  if (episode) controls.append(
    iconAction('play','Fortsetzen',()=>openTitle(item,true),'primary'),
    action('Details',()=>openTitle(item)),
    iconAction('close','Aus Weiterschauen entfernen',async()=>{
      await request('hide',{url:item.url})
      await showHome(page)
    },'icon-button',false)
  )
  else controls.append(action('Details öffnen',()=>openTitle(item),'primary'))
  body.append(controls)
  hero.append(body)
  previewPlayer.bind(hero,item,hero)
  return hero
}
function emptyLibrary() {
  const hero = make('section','','hero')
  const body = make('div','','hero-content')
  body.append(make('h1','Deine Mediathek'),make('p','Füge eine Quelle per Webadresse oder Datei hinzu.','lead'))
  const controls = make('div','','actions')
  controls.append(iconAction('plus','Quelle hinzufügen',()=>openImport(),'primary'))
  body.append(controls)
  hero.append(body)
  return hero
}
function importShelf() {
  const section = make('section','','import-shelf')
  const grid = make('div','','import-cards')
  const choices = [
    ['link','Webadresse einfügen','Video oder KinoTix-Katalog',openImport],
    ['file','Datei auswählen','Video, Medienliste oder Katalogdatei',()=>{openImport();return chooseSourceFile()}],
  ]
  for (const [name,title,description,open] of choices) {
    const button = action('',open,'import-card')
    const symbol = make('span','','import-icon')
    symbol.append(icon(name))
    const label = make('span',title,'import-label')
    label.append(make('span',description))
    button.append(symbol,label,icon('chevron'))
    grid.append(button)
  }
  section.append(make('h2','Quellen hinzufügen','section-title'),grid)
  return section
}
function group(title, items, callback, isHistory = false) {
  const section = make('section')
  const heading = make('h2', title, 'section-title')
  const grid = make('div', '', isHistory ? 'cards history' : 'cards')
  for (const item of items) {
    const card = action('', () => callback(item), 'card')
    const label = make('span', item.title, 'card-title')
    if (!isHistory && (item.fresh || item.year || item.language || item.isSeries != null)) {
      const info = [item.isSeries == null ? '' : item.isSeries ? 'Serie' : 'Film', item.year && !item.title.includes(String(item.year)) ? item.year : '', item.language].filter(Boolean)
      const labelText = item.fresh ? 'Neue Folge · S'+item.fresh.season+' F'+item.fresh.episode : info.join(' · ')
      if (labelText) label.append(make('span',labelText,'caption'))
    }
    if (isHistory) {
      const position = progressFor(item)
      const caption = [historyText(item), position ? remaining(position) : ''].filter(Boolean).join(' · ')
      if (caption) label.append(make('span',caption,'caption'))
      if (position) label.append(progressBar(position,'history-progress'))
    }
    if(item.reason) label.append(make('span',item.reason,'caption reason'))
    card.append(art(item), label)
    previewPlayer.bind(card,item)
    if (isHistory) {
      const shell = make('div','','history-card')
      const remove = iconAction('close','Aus Weiterschauen entfernen – '+item.title,
        async () => { await request('hide',{url:item.url}); await showHome(page) },'history-remove',false)
      shell.append(card,remove)
      grid.append(shell)
    } else grid.append(card)
  }
  section.append(heading, grid)
  return section
}
function notice(title, description, retry) {
  const block = make('div', '', 'notice')
  block.append(make('h2', title), make('p', description))
  if (retry) {
    const actions = make('div', '', 'actions')
    actions.append(action('Erneut versuchen', retry))
    block.append(actions)
  }
  return block
}
function catalogPageButtons(id,title) {
  const buttons=document.createDocumentFragment()
  const location={id,title}
  buttons.append(action('Quellseite in KinoTix ansehen',()=>request('catalog-show-site',location)))
  buttons.append(action('Im Standardbrowser öffnen',()=>request('catalog-open-browser',location)))
  if (title) {
    const more=make('details','','source-page-options')
    const links=make('div','','actions')
    links.append(buttons)
    more.append(make('summary','Quellseite öffnen'),links)
    return more
  }
  return buttons
}
function catalogNotice(source,retry,titleRef) {
  const block=notice(source.name,source.issue,retry)
  const buttons=block.querySelector('.actions')
  buttons.append(catalogPageButtons(source.id,titleRef))
  if (['dns','dns-blocked'].includes(source.issueCode)) {
    buttons.append(action('Verbindungseinstellungen',showNetworkSettings))
  }
  if (source.hasIndex && !source.items?.length && !titleRef) buttons.append(action('Titelverzeichnis ansehen',()=>showCatalog(source.id,1)))
  return block
}
async function refreshLibrary() {
  library = await request('library')
  history = library.history
  const profile = document.querySelector('#profile')
  profile.querySelector('.profile-name').textContent = library.profile.name
  profile.querySelector('.profile-avatar').textContent = [...library.profile.name.trim()][0]?.toLocaleUpperCase('de-DE') || 'M'
  profile.setAttribute('aria-label','Profile · '+library.profile.name)
  return library
}
function reset(section = main.dataset.section || 'home') {
  if(main.dataset.section==='travel') void request('travel-stop').catch(()=>{})
  previewPlayer.stop()
  stopParty()
  viewId += 1
  visibleCovers.disconnect()
  pendingCovers.clear()
  observePlayer?.disconnect()
  observePlayer = null
  if (active) {
    active = null
    void request('close')
  }
  main.className = ''
  main.dataset.section = section
  for (const button of document.querySelectorAll('.main-nav [data-section]')) {
    if (button.dataset.section === section) button.setAttribute('aria-current','page')
    else button.removeAttribute('aria-current')
  }
  main.replaceChildren()
  main.scrollTop = 0
  return viewId
}
async function showHome(newPage = 1) {
  const id = reset('home')
  returnTo = () => showHome()
  page = newPage
  const remote = request('catalog-home').then(sources=>({sources}),error=>({sources:[],error}))
  const saved = request('catalog-saved').catch(()=>[])
  const own = request('home',{page}).then(items=>({items}),error=>({items:[],error}))
  const catalogState = request('catalog-state').catch(()=>({sources:[]}))
  const [options]=await Promise.all([request('experience'),refreshLibrary()])
  if (id !== viewId) return
  userOptions=options
  const lines=homeLayout(options)
  const watched = history.filter(item => !item.hidden && lastEpisode(item))
  const resume = watched.find(item => progressFor(item))
  if (resume) lines.continue.append(feature(resume,progressFor(resume)))
  const recent = watched.filter(item=>item!==resume)
  if (recent.length) lines.continue.append(group(resume ? 'Zuletzt angesehen' : 'Wiedergabeverlauf', recent.slice(0,36),
    item => openTitle(item, Boolean(progressFor(item))), true))
  updateFresh(lines.new,library)
  if(!lines.new.hidden) void request('list-check',{auto:true}).then(next=>{
    if (id===viewId) updateFresh(lines.new,next)
  }).catch(()=>{})
  if(!lines.lists.hidden) for(const list of library.lists) {
    const entries=Object.values(list.items)
    if (entries.length) lines.lists.append(rail(list.name,entries))
  }
  const catalog=make('section','','home-catalog')
  lines.catalog.append(catalog)
  const needsHero=!resume || lines.continue.hidden
  const [local,configured,previews] = await Promise.all([own,catalogState,saved])
  if (id!==viewId) return
  if (local.error) catalog.append(notice('Mediathek vorübergehend nicht erreichbar',cleanError(local.error),()=>showHome(page)))
  if (local.items.length) {
    if (needsHero) lines.catalog.prepend(feature(local.items[0]))
    catalog.append(group('Deine Medien',local.items,item=>openTitle(item)))
  }
  if (!resume && !local.items.length && !configured.sources.length && !local.error) {
    lines.catalog.prepend(emptyLibrary())
    catalog.append(importShelf())
  }
  if (!configured.sources.length && configured.available) {
    catalog.prepend(action('Lokale Kataloge ins Konto übernehmen',copyDeviceCatalogs))
  }
  const loading = make('p','Kataloge werden geladen …','shelf-note')
  loading.setAttribute('role','status')
  if (configured.sources.length) catalog.append(loading)
  const shelves=make('div')
  for (const source of previews) if (source.items.length) shelves.append(sourceShelf(source))
  lines.catalog.append(shelves)
  void fillTaste(lines.taste,watched)
  const {sources,error} = await remote
  if (id!==viewId) return
  loading.remove()
  if (error) {
    catalog.append(notice('Kataloge konnten nicht geladen werden',cleanError(error),()=>showHome(page)))
    return
  }
  shelves.replaceChildren()
  const firstTitle = sources.find(source=>source.items.length && !source.previewKind)?.items[0]
  if (needsHero && !local.items.length && firstTitle) lines.catalog.prepend(feature(firstTitle))
  if (firstTitle) void fillTaste(lines.taste,watched)
  for (const source of sources) {
    if (source.items.length) shelves.append(sourceShelf(source))
    if (source.issue) shelves.append(catalogNotice(source,()=>showHome(page)))
  }
  catalog.hidden = !catalog.childElementCount
}
function sourceShelf(source) {
  const section=group(source.name,source.items,item=>openTitle(item))
  const heading=section.querySelector('h2')
  const header=make('div','','shelf-header')
  heading.replaceWith(header)
  header.append(heading)
  if (source.hasIndex) header.append(action('Alle Titel',()=>showCatalog(source.id,1)))
  const caption=previewCaption(source)
  if (caption) header.after(make('p',caption,'shelf-note'))
  else if (source.savedAt) header.after(make('p','Zuletzt geladen am '+new Date(source.savedAt).toLocaleString('de-DE'),'shelf-note'))
  return section
}
function previewCaption(source) {
  if (source.previewKind==='library') return 'Aus deiner Mediathek · Titel aus deinen Merklisten und deinem Verlauf.'
  if (source.previewKind==='index') return 'Titel aus dem Verzeichnis. Die aktuelle Katalogseite ist nicht erreichbar.'
  if (source.previewKind==='saved') return source.savedAt
    ? 'Gespeicherte Vorschau vom '+new Date(source.savedAt).toLocaleString('de-DE') : 'Gespeicherte Katalogvorschau.'
  return ''
}
async function showCatalog(source,page) {
  const id=reset('home')
  returnTo=()=>showCatalog(source,page)
  main.append(action('← Startseite',()=>showHome(),'detail-bar'),make('p','Titel werden geladen …','shelf-note'))
  try {
    const data=await request('catalog-browse',{id:source,page})
    if (id!==viewId) return
    const paging=make('div','','actions')
    if (data.page>1) paging.append(action('Vorherige Seite',()=>showCatalog(source,data.page-1)))
    paging.append(make('span',data.total+' Titel · Seite '+data.page+' von '+data.pages,'shelf-note'))
    if (data.page<data.pages) paging.append(action('Nächste Seite',()=>showCatalog(source,data.page+1)))
    main.replaceChildren(action('← Startseite',()=>showHome(),'detail-bar'),paging,group(data.name,data.items,item=>openTitle(item)))
    if (data.issue) {
      const preview=previewCaption(data) || (data.items.length && data.items.every(item=>item.skipCoverLookup)
        ? 'Die angezeigten Titel stammen aus dem Verzeichnis oder einer gespeicherten Vorschau.' : '')
      const issue=[preview,data.issue].filter(Boolean).join(' ')
      const message=catalogNotice({...data,id:source,issue},()=>showCatalog(source,page))
      paging.after(message)
    }
  } catch(error) {
    if (id!==viewId) return
    const failure=notice('Titelverzeichnis konnte nicht geladen werden',cleanError(error),()=>showCatalog(source,page))
    failure.querySelector('.actions').append(catalogPageButtons(source))
    main.replaceChildren(action('← Startseite',()=>showHome(),'detail-bar'),failure)
  }
}
function cleanError(error) { return (error?.message || 'Unbekannter Fehler.').replace(/^Error invoking remote method '[^']+': Error: /, '') }
function searchable(value) { return value.toLowerCase().normalize('NFD').replace(/\p{Diacritic}/gu, '') }
function selectInput(label, options) {
  const select = make('select')
  select.setAttribute('aria-label',label)
  for (const [value,text] of options) {
    const option = make('option',text)
    option.value = value
    select.append(option)
  }
  return select
}
async function showSearch(value) {
  const id = reset('search')
  returnTo = () => showSearch(value)
  const results = make('section')
  main.append(results)
  const remote=request('search',{query:value,reportIssues:true})
  const label=value ? 'Ergebnisse für „'+value+'“' : 'Suchergebnisse'
  const showMatches=items=>{
    const matches=group(label,items,item=>openTitle(item))
    if (items.some(item=>item.skipCoverLookup)) {
      const caption=items.every(item=>item.previewKind==='library')
        ? previewCaption(items[0]) : 'Die Suche enthält auch bereits gespeicherte Titel oder Treffer aus dem Titelverzeichnis.'
      matches.querySelector('h2').after(make('p',caption,'shelf-note'))
    }
    results.replaceChildren(matches)
  }
  let finished=false
  void request('search-local',{query:value}).then(items=>{
    if (!finished && id===viewId && items.length) showMatches(items)
  }).catch(()=>{})
  try {
    const {items,issues} = await remote
    finished=true
    if (id !== viewId) return
    results.replaceChildren()
    if (items.length) showMatches(items)
    for (const source of issues) results.append(catalogNotice(source,()=>showSearch(value)))
    if (!items.length && !issues.length) results.append(notice('Keine Treffer', 'Suche nach einem Titel in deiner Medienbibliothek.'))
  } catch (e) {
    finished=true
    if (id === viewId) results.append(notice('Suche fehlgeschlagen',cleanError(e),()=>showSearch(value)))
  }
}
const settings = document.querySelector('#settings-dialog')
const offline = setupDownloads()
function dialog(title, ...content) {
  if (title !== 'Einstellungen') updateView = undefined
  syncView = undefined
  const body = document.querySelector('#settings-content')
  const row = make('div','','dialog-header')
  const heading = make('h2',title)
  heading.id='settings-title'
  row.append(heading,iconAction('close','Schließen',() => settings.close(),'icon-button',false))
  body.replaceChildren(row,...content)
  if (!settings.open) settings.showModal()
}
function namedForm(label, buttonText, submit) {
  const form = make('form','','named-form')
  const field = make('input')
  field.placeholder = label
  field.setAttribute('aria-label',label)
  field.required = true
  const button = make('button',buttonText,'primary')
  button.type='submit'
  form.addEventListener('submit',event => {
    event.preventDefault()
    Promise.resolve(submit(field.value.trim())).catch(error => {
      form.querySelector('.inline-error')?.remove()
      form.append(make('p',cleanError(error),'inline-error'))
    })
  })
  form.append(field,button)
  return form
}
async function showAppSettings() {
  const report=make('p')
  report.setAttribute('role','status')
  const tools = make('section','','settings-section')
  tools.append(iconAction('cloud','Google-Konto',showAccount,'settings-row'),
    iconAction('grid','Kataloge',showCatalogs,'settings-row'),
    action('Verbindung',showNetworkSettings,'settings-row'))
  const updates = make('section','','settings-section')
  const progress = make('progress','','update-progress')
  progress.hidden = true
  progress.max = 100
  progress.setAttribute('aria-label','Downloadfortschritt')
  const controls = make('div','','actions')
  const check = action('Jetzt prüfen',async()=>updateView?.(await request('updates-check')))
  const install = action('Installieren und beenden',async()=>{
    install.disabled=true
    if (!await request('updates-install')) install.disabled=false
  },'primary')
  check.disabled = true
  install.hidden = true
  controls.append(check,install)
  updates.append(make('h3','Software-Updates'),report,progress,controls)
  updateView = state => {
    const messages={unconfigured:'Für automatische Updates installiere die GitHub-Ausgabe von KinoTix.',idle:'Sucht beim Start auf GitHub nach Updates.',
      checking:'Updates werden geprüft …',current:'KinoTix ist aktuell.',downloading:'Update '+(state.available||'')+' wird geladen · '+(state.percent??0)+' %',
      ready:'Version '+state.available+' ist bereit und wird beim Beenden installiert.',
      unpublished:'Auf GitHub wurde noch keine Mac-Version für automatische Updates veröffentlicht.',
      error:state.message || 'Das Update konnte gerade nicht geladen werden.'}
    report.textContent='Version '+state.current+' · '+(messages[state.phase] || '')
    progress.hidden = state.phase !== 'downloading'
    progress.value = state.percent ?? 0
    check.hidden = state.phase === 'ready'
    check.disabled = ['unconfigured','checking','downloading'].includes(state.phase)
    install.hidden = state.phase !== 'ready'
  }
  const prefs=make('section','','settings-section profile-prefs')
  dialog('Einstellungen',tools,prefs,updates)
  void appendPreferences(prefs)
  const state = await request('updates-state')
  if (report.isConnected) updateView?.(state)
}
async function showNetworkSettings() {
  const explanation = make('p','Im Automatikmodus verwendet KinoTix zuerst die DNS-Einstellung deines Systems. Bei einem Problem mit der Namensauflösung versucht die App es erneut mit verschlüsseltem DNS über Cloudflare.')
  const current = make('p')
  current.setAttribute('role','status')
  const label = make('label','','dns-option')
  const setting = selectInput('DNS-Modus',[
    ['automatic','Automatisch'],
    ['system','System-DNS'],
    ['secure','Immer sicheres DNS'],
  ])
  label.append(make('span','DNS-Modus'),setting)
  const restart = action('KinoTix neu starten',async()=>request('network-restart'),'primary')
  const controls=make('div','','actions')
  controls.append(action('Zurück',showAppSettings),restart)
  const card=make('section','','settings-section')
  card.append(explanation,label,current,controls)
  function render(state) {
    setting.value=state.mode
    restart.hidden=state.mode===state.activeMode
    current.textContent=restart.hidden
      ? (state.secureActive?'Sicheres DNS ist aktiv.':'KinoTix verwendet gerade das DNS deines Systems.')
      : 'Die Änderung wird beim nächsten Start wirksam.'
  }
  render(await request('network-state'))
  setting.addEventListener('change',async()=>{
    setting.disabled=true
    try { render(await request('network-set',{mode:setting.value})) }
    catch (error) {
      const state=await request('network-state').catch(()=>null)
      if (state) render(state)
      current.textContent=cleanError(error)
    }
    finally { setting.disabled=false }
  })
  dialog('Verbindung',card)
}
async function copyDeviceCatalogs() {
  await request('catalog-copy-local')
  if (settings.open) settings.close()
  await showHome()
}
async function showCatalogs() {
  const state=await request('catalog-state')
  const view=make('div','','stack')
  view.append(namedForm('Katalog-Domain, z. B. katalog.example.org','Domain hinzufügen',async domain=>{
    await request('catalog-add-domain',{domain})
    settings.close()
    await showHome()
  }))
  for (const source of state.sources) {
    const row=make('div','','catalog-row')
    const label=make('div')
    label.append(make('strong',source.name),make('span',new URL(source.origin).hostname))
    row.append(label,
      action('Entfernen',()=>{
        dialog('Katalog entfernen',make('p',source.name+' aus deiner Quellenliste entfernen?'),
          action('Entfernen',async()=>{await request('catalog-remove',{id:source.id});settings.close();await showHome()}),
          action('Zurück',showCatalogs))
      }))
    view.append(row)
  }
  if (state.available) view.append(action('Lokale Kataloge ins Konto übernehmen',copyDeviceCatalogs))
  view.append(action('Katalogdatei importieren',async()=>{
    if (await request('catalog-import')) { settings.close();await showHome() }
  },'primary'))
  dialog('Kataloge',view)
}

async function showLocalVideoLinks() {
  const items=await request('media-local-candidates')
  const choices=make('div','','stack')
  const ids=new Set()
  const copy=action('Auswahl ins Konto übernehmen',async()=>{
    copy.disabled=true
    try {
      const count=await request('media-copy-local',{ids:[...ids]})
      dialog('Videolinks übernommen',make('p',count===1?'Ein Videolink wurde ins Konto übernommen.':count+' Videolinks wurden ins Konto übernommen.'),
        action('Zur Mediathek',async()=>{settings.close(); await showHome()}))
    } finally { copy.disabled=ids.size===0 }
  },'primary')
  copy.disabled=true
  for (const item of items) {
    const check=make('input')
    check.type='checkbox'
    check.addEventListener('change',()=>{
      if (check.checked) ids.add(item.id)
      else ids.delete(item.id)
      copy.disabled=ids.size===0
    })
    const label=make('label','','dns-option')
    label.append(check,make('span',item.title+' · '+item.hostname))
    choices.append(label)
  }
  if (!items.length) choices.append(make('p','Auf diesem Gerät sind keine weiteren übertragbaren Videolinks vorhanden.'))
  dialog('Lokale Videolinks übernehmen',make('p','Wähle, welche Videolinks du auf deinen angemeldeten Geräten öffnen möchtest. Dateien, Medienlisten und der Gastverlauf bleiben lokal.'),
    choices,...(items.length?[copy]:[]),action('Zurück',showAccount))
}

async function showAccount() {
  const view=make('div','','stack')
  function render(state) {
    view.querySelector('.account-content')?.remove()
    const content=make('div','','account-content stack')
    view.prepend(content)
    if (state.connected) {
      content.append(make('p','Angemeldet als '+state.email),
        make('p',state.issue || (state.lastSync?'Kataloge, Videolinks und Fortschritt sind synchronisiert.':'Kataloge, Videolinks und Fortschritt werden synchronisiert …')),
        make('p','Der Fortschritt von „Mein Profil“ wird synchronisiert. Weitere Profile bleiben auf diesem Gerät.'),
        action('Jetzt synchronisieren',async()=>render(await request('sync-refresh'))),
        action('Lokale Videolinks ins Konto übernehmen',showLocalVideoLinks),
        action('Abmelden',async()=>{await request('sync-sign-out');settings.close();await showHome()}))
    } else {
      content.append(make('p','Ohne Konto bleiben Kataloge, Merkliste und Verlauf auf diesem Gerät. Mit Google kannst du Kataloge, Videolinks und den Wiedergabestand zwischen deinen angemeldeten Geräten synchronisieren.'))
      if (state.issue) content.append(make('p',state.issue,'inline-error'))
      if (!state.configured) content.append(make('p','Die Google-Anmeldung ist für diesen Build noch nicht eingerichtet.'))
      else if (state.restoring) content.append(make('p','Die gespeicherte Anmeldung wird geöffnet …'))
      else if (state.phone) {
        if (state.phone.email) {
          content.append(make('p',state.phone.email),action('Mit diesem Konto verbinden',()=>request('sync-phone-confirm'),'primary'))
        } else if (state.phone.image) {
          const image=make('img')
          image.src=state.phone.image
          image.alt='QR-Code für die Google-Anmeldung'
          image.className='sign-in-qr'
          content.append(image,make('p','Scanne den Code mit dem Handy und bestätige dein Konto anschließend hier.'))
        } else content.append(make('p','Anmeldecode wird angefordert …'))
        content.append(action('Abbrechen',()=>request('sync-phone-cancel')))
      }
      else if (state.signingIn) content.append(make('p','Schließe die Anmeldung im Browser ab.'))
      else content.append(action('Mit Google anmelden',async()=>{
        const next=await request('sync-sign-in')
        if (next.connected) { settings.close(); await showHome() }
      },'primary'),action('Mit Handy anmelden',async()=>{
        const next=await request('sync-sign-in',{method:'phone'})
        if (next.connected && settings.open) { settings.close(); await showHome() }
      }))
    }
  }
  dialog('Google-Konto',view)
  settings.addEventListener('close',()=>{void request('sync-phone-cancel')},{once:true})
  syncView=render
  render(await request('sync-state'))
}

async function showProfiles() {
  await refreshLibrary()
  const body = make('div','','stack')
  for (const profile of library.profiles) body.append(action(profile.name + (profile.id === library.profile.id ? ' · aktiv' : ''),async () => {
    await request('profile-select',{id:profile.id})
    offline?.refreshProfile()
    settings.close()
    await showHome()
  }))
  body.append(namedForm('Profilname','Profil anlegen',async name => {
    await request('profile-new',{name})
    offline?.refreshProfile()
    settings.close()
    await showHome()
  }))
  dialog('Profile',body)
}
async function chooseLists(title) {
  await refreshLibrary()
  const body = make('div','','stack')
  for (const list of library.lists) {
    const stored=list.items[title.url]
    if(!stored && title.identityConflict) continue
    const label=stored?'„'+stored.title+'“ aus „'+list.name+'“ entfernen':'Zu „'+list.name+'“ hinzufügen'
    body.append(action(label,async () => {
      await request('list-toggle',{list:list.id,...titleRequest(title),expected:stored?.title??null})
      await chooseLists(title)
    }))
  }
  if(title.identityConflict) body.prepend(make('p','Die Angaben zu diesem Titel sind widersprüchlich. Gespeicherte Einträge bleiben erhalten, bis du sie selbst entfernst.'))
  else body.append(namedForm('Listenname','Liste anlegen',async name => {
    const result=await request('list-add',{name})
    await request('list-toggle',{list:result.lists.at(-1).id,...titleRequest(title),expected:null})
    await chooseLists(title)
  }))
  dialog('In einer Liste merken',body)
}
async function showLists(selected = 'default') {
  const id = reset('lists')
  returnTo = () => showLists(selected)
  await refreshLibrary()
  if (id !== viewId) return
  const list = library.lists.find(entry => entry.id === selected) ?? library.lists[0]
  const switcher = selectInput('Liste',library.lists.map(({id,name})=>[id,name]))
  switcher.value = list.id
  switcher.addEventListener('change', () => void showLists(switcher.value))
  const tools=make('div','','actions filter-row')
  const items=Object.values(list.items)
  const unwatched=items.filter(item => !library.history.some(entry => entry.url===item.url && Object.values(entry.episodes).some(ep => ep.finished)))
  const random=action('Überrasch mich',() => {
    const genre = make('input')
    genre.placeholder='Genre (optional)'
    genre.setAttribute('aria-label','Genre für Zufallsauswahl')
    const maximum = make('input')
    maximum.type='number'
    maximum.min=1
    maximum.max=600
    maximum.placeholder='Max. Minuten (optional)'
    maximum.setAttribute('aria-label','Maximale Laufzeit')
    const pick=action('Titel ziehen',async () => {
      const term=genre.value.trim().toLowerCase()
      const limit=Number(maximum.value)
      const options=unwatched.filter(item => (!term || item.genres?.some(value=>value.toLowerCase().includes(term))) && (!limit || !item.isSeries && item.runtime && item.runtime<=limit))
      if (!options.length) throw Error('In dieser Liste passt kein ungesehener Titel zu den Filtern.')
      settings.close()
      await openTitle(options[Math.floor(Math.random()*options.length)])
    },'primary')
    dialog('Überrasch mich',genre,maximum,pick)
  },'primary')
  random.disabled = !unwatched.length
  const check=action('Nach neuen Folgen suchen',async () => {
    check.disabled=true
    check.textContent='Folgen werden geprüft …'
    await request('list-check')
    if (id===viewId) await showLists(list.id)
  })
  tools.append(switcher,random,check,action('Neue Liste',() => dialog('Neue Liste',namedForm('Listenname','Anlegen',async name => {
    const data=await request('list-add',{name})
    settings.close()
    await showLists(data.lists.at(-1).id)
  }))))
  main.append(tools,items.length ? group(list.name,items,item => openTitle(item)) : notice('Die Liste ist leer','Öffne einen Film oder eine Serie und wähle „Merken“.'))
}
function titleRequest(item) {
  const {url,title,isSeries,year,imdb,identityConflict}=item
  return url.startsWith('catalog:') ? {url,title,isSeries,year,imdb,identityConflict} : {url}
}
function savedEpisode(record) {
  if (!progressFor(record)) return null
  const [season,episode]=record.last.split(':').map(Number)
  return Number.isInteger(season) && season>0 && Number.isInteger(episode) && episode>0 ? {season,episode} : null
}
async function openTitle(item, resume = false, recheck = false) {
  const id = reset()
  const goBack = returnTo
  const known=history.find(entry=>entry.url===item.url)
  const identity={...known,...item}
  const saved=savedEpisode(known) || savedEpisode(item)
  if (resume && item.url.startsWith('catalog:') && saved) {
    const local=offline?.saved(item.url,saved)
    if (local) return offline.playLocal(local)
    detail=identity
    return play(saved)
  }
  main.append(action('← Zurück', goBack, 'detail-bar'), notice('Titel wird geladen', item.title || 'Verbindung zu KinoTix wird aufgebaut.'))
  try {
    const [data, records] = await Promise.all([request('title', {...titleRequest(identity),...saved,recheck,reportIssues:true}), request('history')])
    if (id !== viewId) return
    history = records
    if (data.issue) {
      main.replaceChildren(action('← Zurück',goBack,'detail-bar'))
      if (data.saved) {
        const hero=make('section','','hero hero-detail')
        heroArtwork(hero,data.saved)
        const info=make('div','','hero-content')
        info.append(make('h1',data.saved.title,'hero-title'),make('p','Gespeicherter Titel','hero-meta'))
        if (data.saved.description) info.append(make('p',data.saved.description,'lead'))
        const controls=make('div','','actions')
        const position=savedEpisode(records.find(entry=>entry.url===item.url))
        if (position) controls.append(iconAction('play','Fortsetzen',()=>{
          detail={...identity,...data.saved}
          return play(position)
        },'primary'))
        if (library?.lists.some(list=>list.items[item.url])) controls.append(action('Listen bearbeiten',()=>chooseLists(data.saved)))
        info.append(controls)
        hero.append(info)
        const failure=notice('Aktuelle Titeldaten fehlen',data.issue,()=>openTitle(item,resume))
        failure.querySelector('.actions').append(catalogPageButtons(data.id,item.url))
        main.append(hero,failure)
      } else main.append(catalogNotice({...data,name:item.title || 'Titel konnte nicht geladen werden'},()=>openTitle(item,resume),item.url))
      return
    }
    detail = data
    if(!data.identityConflict) void request('news-seen',titleRequest(data)).catch(()=>{})
    const record = data.identityConflict || data.separateHistory ? undefined : records.find(entry => entry.url === data.url)
    const previous = record && data.episodes.findIndex(ep => key(ep) === record.last)
    const index = Number.isInteger(previous) && previous >= 0 ?
      Math.min(previous + (record.episodes[record.last].finished ? 1 : 0), data.episodes.length-1) : 0
    const next = data.episodes[index]
    const hero = make('section', '', 'hero hero-detail')
    heroArtwork(hero,data)
    const info = make('div','','hero-content')
    info.append(make('h1', data.title,'hero-title'))
    const meta = [data.isSeries ? 'Serie' : 'Film',data.year && !data.title.includes(String(data.year)) ? data.year : '',
      data.playbackProvider && 'Über '+data.playbackProvider].filter(Boolean).join(' · ')
    info.append(make('p',meta,'hero-meta'))
    if (data.description) info.append(make('p', data.description,'lead'))
    const controls = make('div', '', 'actions')
    if (data.identityConflict) {
      const warning=make('p','Die Titelangaben widersprechen sich. Prüfe den Film vor dem Abspielen. Trailer, Film-Match und Together bleiben bis zur Klärung aus.','identity-warning')
      warning.setAttribute('role','status')
      info.append(warning)
    }
    if(data.separateHistory) info.append(make('p','Für diese Adresse ist ein anderer Titel im Verlauf gespeichert. Der Film startet am Anfang. Der bisherige Stand bleibt erhalten.','identity-warning'))
    if (next) {
      const label = data.isSeries ? 'Staffel ' + next.season + ' · Folge ' + next.episode : 'Abspielen'
      controls.append(iconAction('play',label,() => play(next),'primary'))
      if (offline && data.url.startsWith('catalog:') && !data.isSeries) controls.append(offline.button(data,next))
      if (!data.identityConflict) controls.append(partyButton(data,next))
      controls.append(tvButton(data,next))
    }
    if (data.identityConflict && data.url.startsWith('catalog:'))
      controls.append(action('Filmangaben erneut prüfen',()=>openTitle(item,false,true),'check-title'))
    previewPlayer.detailPreview(hero,controls,data)
    controls.append(action('Merken',() => chooseLists(data)))
    if (data.url.startsWith('media:') && !data.accountLink) controls.append(action('Aus Mediathek entfernen',()=>{
      dialog('Titel entfernen',make('p','„'+data.title+'“ aus der Mediathek auf diesem Gerät entfernen? Videodateien bleiben auf der Festplatte.'),
        action('Entfernen',async()=>{await request('media-remove-local',{id:data.url}); settings.close(); await showHome()}),
        action('Abbrechen',()=>settings.close()))
    }))
    if (data.accountLink) controls.append(action('Videolink aus Konto entfernen',()=>{
      dialog('Videolink entfernen',make('p','Diesen Videolink aus deinem Konto und den angemeldeten Geräten entfernen? Eine lokale Kopie bleibt erhalten.'),
        action('Aus Konto entfernen',async()=>{await request('media-remove-link',{id:data.url}); settings.close(); await showHome()}),
        action('Abbrechen',()=>settings.close()))
    }))
    const watchedFilm=record?.episodes[record.last]?.finished
    if (!data.isSeries && next && !data.identityConflict && !data.separateHistory) controls.append(action(watchedFilm ? 'Als ungesehen markieren' : 'Als gesehen markieren',async () => {
      await request('mark',{url:data.url,season:next.season,episode:next.episode,finished:!watchedFilm})
      await openTitle(data)
    }))
    info.append(controls)
    hero.append(info)
    main.replaceChildren(iconAction('back','Zurück',goBack,'detail-bar'), hero)
    tintDetail(hero,data)
    if (!resume) void suggestions(data,id)
    if (data.isSeries && next) main.append(episodeSection(data, record, next.season))
    if (!next) {
      main.append(notice('Keine Quelle verfügbar', 'KinoTix hat für diesen Titel gerade keinen Player geliefert.'))
      if (data.url.startsWith('catalog:')) controls.append(catalogPageButtons(data.url.split(':')[1],data.url))
    }
    if (resume && next) play(next)
  } catch (e) {
    if (id!==viewId) return
    const failure=notice('Titel konnte nicht geladen werden',cleanError(e),()=>openTitle(item,resume))
    if (item.url?.startsWith('catalog:')) failure.querySelector('.actions').append(catalogPageButtons(item.url.split(':')[1],item.url))
    main.replaceChildren(action('← Zurück',goBack,'detail-bar'),failure)
  }
}
function key(episode) { return episode.season + ':' + episode.episode }
function tvButton(title,episode) {
  const show = async () => {
    const body=make('div','','stack')
    const report=make('p','Suche nach DLNA-Fernsehern im selben Netzwerk …')
    body.append(report)
    dialog('Auf Fernseher abspielen',body)
    try {
      const devices=await request('tv-devices')
      report.textContent=devices.length ? 'Wähle den Fernseher für '+title.title+'.' : 'Kein DLNA-Fernseher gefunden. Schalte den Fernseher ein und aktiviere bei Bedarf die Medienwiedergabe im Heimnetz.'
      if (!devices.length) body.append(action('Erneut suchen',show))
      for (const device of devices) {
        body.append(action(device.name,async()=>{
          for (const button of body.querySelectorAll('button')) button.disabled=true
          report.textContent='Wiedergabe wird angefordert …'
          try {
            const result=await request('tv-play',{...titleRequest(title),season:episode.season,episode:episode.episode,target:device.id})
            report.textContent=result.name+' hat den Wiedergabebefehl angenommen.'+(result.resumed?' Die gespeicherte Position wurde übernommen.':'')
          } catch(error) { report.textContent=cleanError(error) }
          finally { for (const button of body.querySelectorAll('button')) button.disabled=false }
        }))
      }
    } catch(error) { report.textContent=cleanError(error); body.append(action('Erneut suchen',show)) }
  }
  return action('Auf Fernseher abspielen',show)
}
function episodeSection(data, record, initialSeason) {
  const section = make('section')
  const heading = make('div', '', 'episode-header')
  const seasons = make('select')
  seasons.setAttribute('aria-label', 'Staffel')
  const list = make('div', '', 'episode-list')
  for (const number of new Set(data.episodes.map(ep => ep.season))) {
    const choice = make('option', 'Staffel ' + number)
    choice.value = number
    seasons.append(choice)
  }
  const update = () => {
    list.replaceChildren()
    for (const ep of data.episodes.filter(ep => ep.season === Number(seasons.value))) {
      const watched = record?.episodes[key(ep)]
      const title = 'Folge ' + ep.episode + (watched?.finished ? ' · Gesehen' : watched ? ' · ' + formatTime(watched.time) : '')
      const row = make('div','','episode-row')
      const mark = action(watched?.finished ? '↶' : '✓',async () => {
        await request('mark',{url:data.url,season:ep.season,episode:ep.episode,finished:!watched?.finished})
        await openTitle(data)
      })
      mark.setAttribute('aria-label',(watched?.finished ? 'Als ungesehen markieren' : 'Als gesehen markieren')+' – Folge '+ep.episode)
      row.append(action(title,()=>play(ep)),mark)
      if (offline && data.url.startsWith('catalog:')) {
        row.append(offline.button(data,ep,true))
        const tv=tvButton(data,ep)
        tv.title=tv.textContent
        tv.setAttribute('aria-label',tv.title+' · Folge '+ep.episode)
        tv.replaceChildren(icon('tv'))
        row.append(tv)
      } else row.append(tvButton(data,ep))
      if (!data.identityConflict) row.append(partyButton(data,ep,true))
      list.append(row)
    }
  }
  heading.append(make('h2','Folgen'), seasons)
  if (offline && data.url.startsWith('catalog:')) {
    section.className='download-episodes'
    heading.append(offline.seasonButton(data,seasons))
  }
  section.append(heading, list)
  seasons.value = initialSeason
  seasons.addEventListener('change', update)
  update()
  return section
}
function formatTime(value) {
  const minutes = Math.floor(value / 60)
  const seconds = Math.floor(value % 60)
  return minutes + ':' + String(seconds).padStart(2,'0')
}
function bounds(node) {
  const b = node.getBoundingClientRect()
  return {x:b.x,y:b.y,width:b.width,height:b.height}
}
function runVideo(action,value) { return request('video',{action,value}) }
async function play(episode) {
  if (!active) reset()
  observePlayer?.disconnect()
  const context = active = {episode,offline:detail.offline===true}
  main.className='player-page'
  const screen=make('div')
  screen.id='screen'
  const report=make('p','Video wird geladen …')
  report.setAttribute('role','status')
  screen.append(report)
  main.replaceChildren(screen)
  observePlayer=new ResizeObserver(()=>{
    if (active===context && !settings.open) void request('bounds',bounds(screen))
  })
  observePlayer.observe(screen)
  try {
    return await request('play',{...titleRequest(detail),season:episode.season,episode:episode.episode,offline:context.offline,bounds:bounds(screen)})
  } catch (error) {
    if (active===context) {
      reset()
      const heading=detail.url.startsWith('catalog:') ? 'Keine abspielbare Quelle gefunden' : 'Video konnte nicht gestartet werden'
      const failure=notice(heading,cleanError(error),()=>play(episode))
      if (!context.offline && detail.url.startsWith('catalog:')) failure.querySelector('.actions').append(catalogPageButtons(detail.url.split(':')[1],detail.url))
      main.append(action('← Zurück',()=>context.offline ? offline.show() : openTitle(detail),'detail-bar'),failure)
    }
    return false
  }
}
status(message => {
  if (message.type === 'updater') { if (settings.open) updateView?.(message); return }
  if (message.type === 'sync') { if(settings.open) syncView?.(message); return }
  if (message.type === 'account-library') { offline?.refreshProfile(); void showHome(); return }
  if (message.type === 'library') { if (!active && document.querySelector('#main .home-catalog')) void showHome(page); return }
  if (active?.room && message.type==='player-back') { void showTogether();return }
  if (active && message.type==='player-back') void (active.offline ? offline.show() : openTitle(detail))
})
document.addEventListener('keydown', event => {
  if (!active || settings.open || linkDialog.open || event.altKey || event.metaKey || event.ctrlKey || /INPUT|SELECT|TEXTAREA|BUTTON/.test(event.target.tagName)) return
  const commands={' ':['toggle'],'ArrowLeft':['jump',-10],'ArrowRight':['jump',10],'ArrowUp':['volume',.1],'ArrowDown':['volume',-.1],'m':['mute'],'f':['fullscreen'],'p':['pip']}
  const command = commands[event.key]
  if (command) { event.preventDefault(); void runVideo(...command) }
})
document.querySelector('#app-settings').addEventListener('click',()=> {
  if (active) {
    const screen = document.querySelector('#screen')
    void request('bounds',{x:0,y:0,width:0,height:0})
    settings.addEventListener('close',()=> { if (active && screen?.isConnected) void request('bounds',bounds(screen)) },{once:true})
  }
  void showAppSettings().catch(error=>dialog('Einstellungen',make('p',cleanError(error))))
})
document.querySelector('#profile').addEventListener('click',() => { if (!active) void showProfiles() })
document.querySelector('#account').addEventListener('click',() => {
  if (active) {
    const screen=document.querySelector('#screen')
    void request('bounds',{x:0,y:0,width:0,height:0})
    settings.addEventListener('close',()=>{if(active && screen?.isConnected) void request('bounds',bounds(screen))},{once:true})
  }
  void showAccount().catch(error=>dialog('Google-Konto',make('p',cleanError(error))))
})
document.querySelector('#collections').addEventListener('click',() => void showLists())
document.querySelector('#home').addEventListener('click', () => showHome())
document.querySelector('#home-tab').addEventListener('click', () => showHome())
enableSearchSuggestions(query,term=>request('search-local',{query:term}),term=>request('search',{query:term}),item=>openTitle(item))
document.querySelector('#search').addEventListener('submit', event => {
  event.preventDefault()
  void showSearch(query.value.trim())
})
function openImport() {
  if (active) { void request('close'); active = null; void showHome() }
  linkDialog.showModal()
  sourceURL.focus()
}
document.querySelector('#from-link').addEventListener('click',openImport)
document.querySelector('#cancel-link').addEventListener('click', () => linkDialog.close())
const addForm = document.querySelector('#link-form')
const sourceURL = addForm.elements.url
const sourceCheck = document.querySelector('#source-check')
const sourceResult = document.querySelector('#source-result')
const sourceDetails = document.querySelector('#source-details')
const sourceActions = document.querySelector('#source-actions')
const sourceSave = document.querySelector('#source-save')
const sourceDomain = document.querySelector('#domain-save')
const sourceNetwork = document.querySelector('#source-network')
const sourceFile = document.querySelector('#file-open')
let sourceRevision = 0
let checkedSource

function showSourceResult(kind, title, message, code) {
  sourceResult.hidden = false
  sourceResult.dataset.kind = kind
  sourceResult.querySelector('#source-kind').textContent = title
  sourceResult.querySelector('#source-message').textContent = message || ''
  sourceNetwork.hidden = code !== 'dns-blocked'
  sourceSave.hidden = !checkedSource
  sourceActions.hidden = sourceSave.hidden && sourceNetwork.hidden
  sourceDetails.hidden = checkedSource?.kind !== 'video'
}
function resetSourcePreview() {
  sourceRevision++
  checkedSource = undefined
  sourceResult.hidden = true
  sourceCheck.disabled = false
}
function sourceFailure(error) {
  checkedSource = undefined
  showSourceResult('invalid','Quelle konnte nicht hinzugefügt werden',cleanError(error))
}
async function checkSource() {
  const revision = ++sourceRevision
  checkedSource = undefined
  sourceCheck.disabled = true
  showSourceResult('checking','Adresse wird geprüft')
  try {
    const result = await request('source-preview',{url:sourceURL.value.trim()})
    if (revision !== sourceRevision || !linkDialog.open) return
    if (['video','catalog','domain'].includes(result.kind)) checkedSource = result
    const titles = {
      video:'Video erkannt',catalog:result.name || 'KinoTix-Katalog erkannt',domain:result.name,
      website:'Webseite erkannt',unreachable:'Quelle nicht erreichbar',invalid:'Adresse prüfen',
    }
    showSourceResult(result.kind,titles[result.kind],result.message,result.code)
    if (checkedSource) sourceSave.focus()
  } catch (error) {
    if (revision === sourceRevision) sourceFailure(error)
  } finally {
    if (revision === sourceRevision) sourceCheck.disabled = false
  }
}
async function addSource(method, value) {
  if (sourceFile.disabled) return
  sourceDomain.disabled = sourceFile.disabled = sourceCheck.disabled = sourceSave.disabled = sourceURL.disabled = true
  try {
    const result = await request(method,value)
    if (!result) return
    linkDialog.close()
    addForm.reset()
    if (result.kind === 'video') await openTitle(result.item)
    else await showHome()
  } catch (error) {
    if (linkDialog.open) sourceFailure(error)
  } finally {
    sourceDomain.disabled = sourceFile.disabled = sourceCheck.disabled = sourceSave.disabled = sourceURL.disabled = false
  }
}
function chooseSourceFile() { return addSource('source-file',{}) }
addForm.addEventListener('submit',event=>{event.preventDefault(); void checkSource()})
sourceURL.addEventListener('input',resetSourcePreview)
sourceFile.addEventListener('click',()=>void chooseSourceFile())
sourceDomain.addEventListener('click',()=>{
  if (sourceURL.reportValidity()) void addSource('catalog-add-domain',{domain:sourceURL.value.trim()})
})
sourceSave.addEventListener('click',()=>{
  if (checkedSource?.kind==='domain') void addSource('catalog-add-domain',{domain:sourceURL.value.trim()})
  else if (checkedSource) void addSource('source-add',{url:sourceURL.value.trim(),title:addForm.elements.title.value,imdb:addForm.elements.imdb.value})
})
sourceNetwork.addEventListener('click',()=>{
  linkDialog.close()
  void showNetworkSettings().catch(error=>dialog('Verbindung',make('p',cleanError(error))))
})
linkDialog.addEventListener('close',resetSourcePreview)
document.querySelector('#catalog-open').addEventListener('click',()=>{
  linkDialog.close()
  void showCatalogs().catch(error=>dialog('Kataloge',make('p',cleanError(error))))
})

function playStartupIntro() {
  const address = new URL(location.href)
  if (!address.searchParams.has('intro')) return
  address.searchParams.delete('intro')
  window.history.replaceState(null, '', address.href)

  const intro = document.querySelector('#startup-intro')
  const video = intro.querySelector('video')
  let deadline
  const finish = () => { if (intro.open) intro.close() }
  const watchProgress = () => {
    clearTimeout(deadline)
    deadline = setTimeout(finish, 8000)
  }
  intro.addEventListener('close', () => {
    video.removeEventListener('timeupdate', watchProgress)
    clearTimeout(deadline)
    video.pause()
    video.removeAttribute('src')
    video.load()
    intro.remove()
    document.querySelector('#home-tab').focus({preventScroll:true})
  }, {once:true})
  intro.querySelector('button').addEventListener('click', finish)
  video.addEventListener('timeupdate', watchProgress)
  video.addEventListener('ended', finish, {once:true})
  video.addEventListener('error', finish, {once:true})
  intro.showModal()
  watchProgress()
  video.src = '../assets/startup-intro.mp4'
  void video.play().catch(finish)
}
playStartupIntro()
void showHome()
setupParty()
setupExperience()
