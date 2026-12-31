let userOptions={previews:true}
const homeNames={continue:'Weiterschauen & Verlauf',new:'Neue Folgen',lists:'Meine Listen',taste:'Für dich',catalog:'Mediathek & Kataloge'}
const dateLabel=time=>new Date(time).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'})
const durationText=s=>s>=3600?Math.floor(s/3600)+' Std. '+Math.floor(s%3600/60)+' Min.':s>=60?Math.floor(s/60)+' Min.':Math.floor(s)+' Sek.'
const previewPlayer=(()=>{
  let current,serial=0
  // IntersectionObserver notifications arrive asynchronously. Recheck the
  // current bounds before opening or showing a trailer, including inside
  // horizontally scrolling shelves.
  function visible(holder) {
    if (!holder.isConnected) return false
    const box=holder.getBoundingClientRect()
    if (!box.width || !box.height) return false
    const shelf=holder.closest('.cards')?.getBoundingClientRect()
    const view=main.getBoundingClientRect()
    const width=Math.min(box.right,view.right,shelf?.right??Infinity,innerWidth)-Math.max(box.left,view.left,shelf?.left??0,0)
    const height=Math.min(box.bottom,view.bottom,shelf?.bottom??Infinity,innerHeight)-Math.max(box.top,view.top,shelf?.top??0,0)
    return width>0 && height>0 && width*height>=box.width*box.height*.2
  }
  function blocked() {
    return active || settings.open || linkDialog.open || document.querySelector('#startup-intro[open]')
  }
  function stop(ctx=current) {
    if (!ctx || ctx!==current) return
    current=null
    clearTimeout(ctx.timer)
    clearTimeout(ctx.watch)
    ctx.observer.disconnect()
    ctx.cancellation.abort()
    if(ctx.started) void request('preview-stop',{token:ctx.token}).catch(()=>{})
    if(ctx.video) {
      ctx.video.pause()
      ctx.video.removeAttribute('src')
      ctx.video.load()
      ctx.video.remove()
    }
    ctx.holder.classList.remove('trailer-on')
    if (ctx.toggle) {
      ctx.toggle.textContent='Trailer ansehen'
      ctx.toggle.setAttribute('aria-pressed','false')
    }
  }
  function schedule(owner,holder,item,manual=false,toggle) {
    if (blocked() || !manual && !userOptions.previews) return
    if(current?.holder===holder) {
      if(!manual) return
      if(current.manual || holder.classList.contains('trailer-on')) {stop();return}
    }
    stop()
    if (item.isSeries || !holder.isConnected) return
    const ctx=current={owner,holder,item,manual,toggle,token:++serial,cancellation:new AbortController()}
    if(manual && toggle) {
      toggle.textContent='Vorschau stoppen'
      toggle.setAttribute('aria-pressed','true')
    }
    // An old observer may still have queued entries for a reused card.
    ctx.observer=new IntersectionObserver(entries=>{
      if (current!==ctx) return
      const last=entries.at(-1)
      if (last && (!last.isIntersecting || last.intersectionRatio<.2) && !visible(holder)) stop(ctx)
    },{threshold:[0,.2]})
    ctx.observer.observe(holder)
    ctx.timer=setTimeout(()=>void begin(ctx),manual?0:1950)
  }
  async function begin(ctx) {
    const {holder,item,token}=ctx
    const valid=()=>current===ctx && (ctx.manual || userOptions.previews) && !blocked() && visible(holder)
    if(!valid()) return stop(ctx)
    ctx.started=true
    try {
      const trailer=await request('preview-open',{item:{url:item.url,title:item.title,year:item.year,imdb:item.imdb,isSeries:item.isSeries,identityConflict:item.identityConflict},token})
      if(!trailer || !valid()) return stop(ctx)
      const video=ctx.video=make('video','','inline-preview')
      video.muted=true
      video.defaultMuted=true
      video.playsInline=true
      video.disablePictureInPicture=true
      video.setAttribute('aria-label','Stummer Trailer · '+item.title)
      video.addEventListener('playing',()=>{
        if (!valid() || video.parentNode!==holder) return stop(ctx)
        clearTimeout(ctx.watch)
        holder.classList.add('trailer-on')
        if(ctx.toggle) {
          ctx.toggle.textContent='Vorschau stoppen'
          ctx.toggle.setAttribute('aria-pressed','true')
        }
      })
      for (const event of ['ended','error']) video.addEventListener(event,()=>stop(ctx))
      const signal=ctx.cancellation.signal
      const read=async(_,first,last,signal)=>{
        if(signal.aborted) return null
        const data=await request('preview-read',{token,first,last})
        return !signal.aborted && data ? new Uint8Array(data) : null
      }
      holder.append(video)
      if(trailer.source==='VIDEOBUSTER') {
        // All range requests for this provider use the allowlisted main-
        // process reader. A failed decoder leaves the original cover intact.
        const stream=window.KinoTrailerStream?.start({video,url:trailer.url,signal,read,fail:()=>stop(ctx)})
        if(!stream) return stop(ctx)
      } else video.src=trailer.url
      ctx.watch=setTimeout(()=>stop(ctx),30000)
      await video.play()
    } catch {stop(ctx)}
  }
  function bind(card,item,holder=card.querySelector('.card-art'),toggle) {
    if (!holder) return
    const automatic=()=>schedule(card,holder,item,false,toggle)
    card.addEventListener('pointerenter',event=>{if(event.pointerType==='mouse')automatic()})
    card.addEventListener('pointerleave',()=>{if(current?.owner===card && !current.manual)stop()})
    card.addEventListener('focusin',event=>{if(event.target.matches(':focus-visible')) automatic()})
    card.addEventListener('focusout',event=>{
      if(current?.owner===card && !card.contains(event.relatedTarget)) stop()
    })
  }
  function detailPreview(hero,controls,item) {
    if (item.isSeries || !item.trailer && !item.trailerPage) return
    const toggle=action('Trailer ansehen',()=>schedule(hero,hero,item,true,toggle),'trailer-toggle')
    toggle.setAttribute('aria-pressed','false')
    controls.append(toggle)
    bind(hero,item,hero,toggle)
  }
  document.addEventListener('focusin',event=>{
    if (current && !current.owner.contains(event.target)) stop()
  },true)
  document.addEventListener('scroll',()=>{if(current && !visible(current.holder)) stop()},{capture:true,passive:true})
  document.addEventListener('visibilitychange',()=>{if(document.hidden)stop()})
  window.addEventListener('pagehide',()=>stop())
  window.addEventListener('blur',()=>stop())
  document.addEventListener('keydown',event=>{if(event.key==='Escape')stop()})
  return {bind,detailPreview,stop:()=>stop()}
})()

const tints=new Map()
function tintDetail(hero,item) {
  const poster=hero.querySelector('.hero-poster')
  if(!poster) return
  function use(colors) {
    if (!colors || !hero.isConnected || !hero.classList.contains('has-art')) return
    hero.style.setProperty('--wash',colors.surface)
    hero.style.setProperty('--poster-color',colors.accent)
    hero.classList.add('tinted')
  }
  const active=async()=>{
    if(!poster.naturalWidth) return
    if(tints.has(item.poster)) return use(tints.get(item.poster))
    await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)))
    if(!hero.isConnected) return
    const colors=await request('experience-colors').catch(()=>null)
    if (!colors || !hero.isConnected) return
    if(tints.size>=192) tints.delete(tints.keys().next().value)
    tints.set(item.poster,colors)
    use(colors)
  }
  if(poster.complete) void active()
  else poster.addEventListener('load',active,{once:true})
}
function rail(title,entries,parts=false) {
  const section=group(title,entries,item=>openTitle(item))
  section.classList.add('horizontal')
  const carousel=section.querySelector('.cards')
  const row=make('div','','shelf-header')
  const heading=section.querySelector('h2')
  heading.replaceWith(row)
  const scroll=make('div','','slide-buttons')
  for (const dir of [-1,1]) {
    const button=iconAction('chevron',dir===1?'Weitere Titel':'Vorherige Titel',()=>{
      carousel.scrollBy({left:dir*carousel.clientWidth*.8,behavior:matchMedia('(prefers-reduced-motion:reduce)').matches?'instant':'smooth'})
    },'icon-button',false)
    scroll.append(button)
  }
  row.append(heading,scroll)
  const measure=()=>{scroll.hidden=carousel.scrollWidth<=carousel.clientWidth+2}
  requestAnimationFrame(measure)
  const observer=new ResizeObserver(()=>{if(!carousel.isConnected) observer.disconnect();else measure()})
  observer.observe(carousel)
  carousel.addEventListener('keydown',e=>{
    if(!['ArrowLeft','ArrowRight'].includes(e.key)) return
    const card=e.target.closest('.card')
    if(!card) return
    const next=e.key==='ArrowRight'?card.nextElementSibling:card.previousElementSibling
    if(next){e.preventDefault();next.focus()}
  })
  ;[...carousel.children].forEach((button,index)=>{
    const item=entries[index]
    const itemHistory=history.find(r=>r.url===item.url || r.imdb && r.imdb===item.imdb)
    const position=lastEpisode(itemHistory)
    if(parts) {
      const row=button.querySelector('.card-title')
      row.querySelector('.caption')?.remove()
      const meta=[item.part && 'Teil '+item.part,item.year,position?.finished?'Gesehen':position?.time?remaining(position):null].filter(Boolean)
      row.prepend(make('span',meta.join(' · '),'part-info'))
      if(position?.duration && !position.finished) row.append(progressBar(position,'history-progress'))
    }
  })
  return section
}
async function suggestions(data,id) {
  if(data.isSeries) return
  const result=await request('experience-suggestions',data).catch(()=>null)
  if(id!==viewId || !result) return
  if(result.parts.length) {
    const parts=rail(data.collection || 'Weitere Teile',result.parts,true)
    parts.classList.add('movie-parts')
    main.append(parts)
  }
  if(result.suggestions.length) {
    const others=rail('Das könnte dir auch gefallen',result.suggestions)
    others.classList.add('movie-recommendations')
    main.append(others)
  }
}
function preference(label,checked,change,name) {
  const row=make('label','','pref-toggle')
  const box=make('input')
  box.type='checkbox'
  box.name=name
  box.checked=checked
  box.addEventListener('change',async()=>{
    box.disabled=true
    try { await change(box.checked) }
    catch(e){box.checked=!box.checked;row.after(make('p',cleanError(e),'inline-error'))}
    finally {box.disabled=false}
  })
  row.append(box,make('span',label))
  return row
}
async function customizeHome() {
  const {home,linked}=await request('experience')
  const body=make('div','','home-edit')
  let order=[...home.order],hidden=new Set(home.hidden)
  function draw(focus) {
    body.replaceChildren()
    order.forEach((k,i)=>{
      const row=make('div','','home-edit-row')
      const check=preference(homeNames[k],!hidden.has(k),yes=>yes?hidden.delete(k):hidden.add(k),k)
      row.append(check)
      ;[-1,1].forEach(direction=>{
        const arrow=action(direction<0?'↑':'↓',()=>{
          const next=i+direction
          order.splice(i,1)
          order.splice(next,0,k)
          draw(k)
        })
        arrow.setAttribute('aria-label',homeNames[k]+(direction<0?' nach oben':' nach unten'))
        arrow.disabled=!(i+direction in order)
        row.append(arrow)
      })
      body.append(row)
    })
    if (focus) body.querySelector('input[name="'+focus+'"]').focus()
  }
  draw()
  const actions=make('div','','actions')
  actions.append(action('Standard wiederherstellen',()=>{order=Object.keys(homeNames);hidden.clear();draw()}),
    action('Speichern',async()=>{
      userOptions=await request('experience-save',{home:{order,hidden:[...hidden]}})
      settings.close()
      await showHome()
    },'primary'))
  dialog('Startseite anpassen',make('p',linked?'Die Anordnung wird über dein Konto synchronisiert.':'Diese Anordnung gilt für dein Profil auf diesem Gerät.'),body,actions)
}
async function appendPreferences(section) {
  const options=userOptions=await request('experience')
  if(!section.isConnected) return
  section.append(make('h3','Für dieses Profil'),
    preference('Stumme Trailer automatisch abspielen',options.previews,async value=>{
      if(!value)previewPlayer.stop()
      userOptions=await request('experience-save',{previews:value})
    },'previews'),
    preference('Wiedergabezeit für Wrapped erfassen',options.stats,async value=>{
      userOptions=await request('experience-save',{stats:value})
    },'stats'),
    make('p',options.linked?'Sehzeit und Startseite werden mit deinem Hauptprofil synchronisiert. Die Schalter gelten auf diesem Gerät.':'Deine Statistik und Startseite bleiben bei diesem Profil auf dem Gerät.'),
    action('Startseite anpassen',customizeHome,'settings-row'))
}
function homeLayout(options) {
  const {home}=options
  const nav=make('div','','home-tools')
  nav.append(action('KI-Filmsuche',()=>smartSearch(),'smart-button'),action('Reisemodus',()=>showTravel(),'travel-button'),
    action('Wrapped',()=>showWrapped(),'wrapped-button'),iconAction('settings','Startseite anpassen',customizeHome,'home-customize'))
  main.append(nav)
  const shelves={}
  for (const key of home.order) {
    const wrapper=make('div','','home-line')
    wrapper.dataset.row=key
    wrapper.hidden=home.hidden.includes(key)
    main.append(wrapper)
    shelves[key]=wrapper
  }
  return shelves
}
function updateFresh(wrapper,snapshot) {
  if(wrapper.hidden || !wrapper.isConnected) return
  const fresh=[...new Map(snapshot.lists.flatMap(list=>Object.values(list.items).filter(item=>item.fresh).map(item=>[item.url,item]))).values()]
  if (fresh.length) wrapper.replaceChildren(rail('Neue Folgen',fresh))
  else wrapper.replaceChildren()
}
async function fillTaste(wrapper,watched) {
  if(wrapper.hidden || !wrapper.isConnected) return
  const suggested=await request('experience-taste').catch(()=>[])
  if (wrapper.isConnected && suggested.length && (watched.length || suggested.length>3)) {
    wrapper.replaceChildren(rail(watched.length?'Für dich':'Zum Entdecken',suggested))
  }
}
function setupExperience() {
  let pendingHome
  function refreshHome() {
    if(settings.open || !pendingHome) return
    const previous=pendingHome
    pendingHome=null
    // A profile switch or navigation while the dialog was open may have
    // replaced this page already. Never reopen it over the new view.
    if(!active && previous===main.querySelector('.home-tools')) void showHome()
  }
  settings.addEventListener('close',refreshHome)
  status(message=>{
    if(message.type!=='preferences') return
    const changed=JSON.stringify(userOptions.home)!==JSON.stringify(message.value.home)
    userOptions=message.value
    if(changed) {
      pendingHome=!active && main.querySelector('.home-tools')
      refreshHome()
    }
  })
  document.addEventListener('focusin',event=>{if(event.target.closest('dialog'))previewPlayer.stop()})
}

const sampleSearch='Sowas wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden'
async function smartSearch(initial='') {
  const id=reset('search')
  const intro=make('div','','night-intro')
  intro.append(make('div','Lokal auf diesem Gerät','overline'),make('h1','KI-Filmsuche'),
    make('p','Beschreibe die Stimmung oder nenne einen ähnlichen Film. Sprache und Laufzeit zählen nur bei bestätigten Angaben.'))
  const results=make('section')
  let revision=0
  const form=namedForm('Wie soll dein Film sein?','Suchen',async q=>{
    if(!q) return
    const rev=++revision
    returnTo=()=>smartSearch(q)
    results.replaceChildren(make('p','Suche in deinen Titeln und prüfe die Angaben …'))
    try {
      const data=await request('experience-search',{query:q})
      if(id!==viewId || rev!==revision) return
      const rows=data.results.map(r=>({...r.item,reason:r.reason}))
      if(rows.length) {
        const section=group('Passt zu deiner Suche',rows,item=>openTitle(item))
        section.classList.add('smart-results')
        results.replaceChildren(section)
      } else results.replaceChildren(notice('Keine bestätigten Treffer','Kein geprüfter Titel erfüllt deine Vorgaben. Versuche es mit einer anderen Beschreibung.'))
      const n=Math.max(data.uncheckedAudio||0,data.uncheckedRuntime||0,data.uncheckedSubtitles||0)
      if(n) {
        results.append(make('p','Bei '+(n===1?'einem weiteren Katalogtitel':n.toLocaleString('de-DE')+' weiteren Katalogtiteln')+
          ' ließen sich die Angaben nicht prüfen. Mit einem Filmtitel kannst du die Suche eingrenzen.','smart-limit'))
      }
    } catch(e) {
      if(id!==viewId || rev!==revision)return
      results.replaceChildren(notice('KI-Suche nicht verfügbar',cleanError(e)))
    }
    results.append(action('In der klassischen Suche öffnen',()=>{query.value=q;return showSearch(q)},'classic-search'))
  })
  const field=form.querySelector('input')
  field.value=initial
  field.maxLength=240
  form.classList.add('smart-form')
  const examples=make('div','','smart-examples')
  for(const q of [sampleSearch,'Ein warmer, lustiger Film für die ganze Familie','Spannende Science-Fiction ohne Horror']) {
    examples.append(action(q,()=>{field.value=q;form.requestSubmit()}))
  }
  main.append(intro,form,examples,results)
  field.focus()
  if(initial) form.requestSubmit()
}
function recapValues(stats) {
  const elapsed=durationText(stats.seconds)
  const topDays=stats.days.map(value=>dateLabel(value+'T12:00:00'))
  const rows=[['Deine Kinozeit',elapsed,'Wirklich abgespielt seit '+dateLabel(stats.start)+'.'],
    ['Auf deinem Bildschirm',stats.movies+' Filme',stats.episodes+' Serienfolgen · Jeder Titel und jede Folge zählen einmal.']]
  if(stats.genres.length) rows.push(['Deine Lieblingsgenres',stats.genres[0],stats.genres.slice(1).join('  ·  ') || 'Nach geschauter Zeit gewichtet.'])
  if(topDays.length) rows.push(['Dein aktivster Tag',topDays[0],topDays.slice(1).join('  ·  ') || 'Nach geschauter Zeit gewichtet.'])
  if(stats.marathon) rows.push(['Längster Serienmarathon',stats.marathon+(stats.marathon===1?' Folge':' Folgen'),'In Reihenfolge, mit höchstens 30 Minuten Pause.'])
  rows.push(['Mein Kinojahr '+stats.year,elapsed,stats.movies+' Filme  ·  '+stats.episodes+' Folgen'+(stats.genres[0]?'  ·  '+stats.genres[0]:'')])
  return rows
}
async function exportRecap(stats) {
  const canvas=make('canvas')
  canvas.width=1080;canvas.height=1350
  const ctx=canvas.getContext('2d')
  const background=ctx.createLinearGradient(100,0,980,1300)
  background.addColorStop(0,'#1a3f61');background.addColorStop(.48,'#141b38');background.addColorStop(1,'#412157')
  ctx.fillStyle=background;ctx.fillRect(0,0,1080,1350)
  ctx.lineWidth=2
  for(let i=0;i<14;i++){
    ctx.strokeStyle='rgba(182,213,255,'+(.32-i*.016)+')'
    ctx.beginPath();ctx.ellipse(880,190,240+i*31,390+i*18,.8,0,Math.PI*2);ctx.stroke()
  }
  const line=(text,y,size,color='#fff',weight=670)=>{
    ctx.font=weight+' '+size+'px Inter, sans-serif'
    ctx.fillStyle=color
    ctx.fillText(text,86,y,908)
  }
  line('KinoTix   /   Wrapped',128,41,'#def0ff')
  line('Mein Kinojahr',420,54,'#dce7ff',540)
  line(String(stats.year),580,158)
  line(durationText(stats.seconds),780,98)
  line(stats.movies+' Filme   ·   '+stats.episodes+' Folgen',902,56,'#dfdafa')
  if(stats.genres.length) line(stats.genres.join('   ·   '),1020,44,'#e5c9ff',540)
  line('Erfasst ab '+dateLabel(stats.start),1240,30,'#cfcbde',460)
  const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))
  if(!blob) throw Error('Teilen ist gerade nicht möglich.')
  const link=make('a')
  link.href=URL.createObjectURL(blob)
  link.download='KinoTix-Wrapped-'+stats.year+'.png'
  link.click()
  setTimeout(()=>URL.revokeObjectURL(link.href),20000)
}
async function showWrapped(year) {
  const id=reset('wrapped')
  const data=await request('experience-wrapped',{year})
  if(id!==viewId) return
  const top=make('div','','shelf-header')
  const years=make('select')
  years.setAttribute('aria-label','Jahr')
  for(const n of data.years) years.append(make('option',String(n)))
  years.value=String(data.year)
  years.addEventListener('change',()=>showWrapped(Number(years.value)))
  top.append(iconAction('back','Startseite',()=>showHome(),'detail-bar'),make('h2','KinoTix Wrapped'),years)
  main.append(top)
  if(!data.enabled || !data.seconds) {
    const help=data.enabled?'Nach deiner ersten Wiedergabe erscheinen hier deine Karten. Alte Zeitmarken enthalten keine verlässliche Sehzeit.':
      'Die Statistik ist für dieses Profil auf diesem Gerät ausgeschaltet. In den Einstellungen kannst du die Erfassung wieder aktivieren.'
    const empty=notice(data.enabled?'Dein Kinojahr beginnt hier':'Statistik pausiert',help)
    empty.append(action('Einstellungen',showAppSettings))
    main.append(empty)
    return
  }
  const rows=recapValues(data)
  let index=0,x
  const frame=make('section','','wrapped-view')
  const slides=make('div','','wrapped-slides')
  slides.setAttribute('aria-live','polite')
  const controls=make('div','','recap-nav')
  const progress=make('span')
  const prev=action('← Zurück',()=>go(-1))
  const next=action('Weiter →',()=>go(1),'primary')
  const save=action('Abschlusskarte speichern',()=>exportRecap(data),'primary')
  function go(step) {
    index=Math.max(0,Math.min(rows.length-1,index+step))
    const [header,big,sub]=rows[index]
    const card=make('article','','recap-card')
    card.dataset.style=String(index%3)
    card.append(make('div','KinoTix   /   Wrapped '+data.year,'overline'),make('h3',header),make('h1',big),make('p',sub))
    slides.replaceChildren(card)
    progress.textContent=(index+1)+' / '+rows.length
    prev.disabled=!index
    next.hidden=index===rows.length-1
    save.hidden=!next.hidden
  }
  controls.append(prev,progress,next,save)
  frame.append(slides,controls,make('p','Erfasst ab '+dateLabel(data.start)+'. Die Abschlusskarte enthält keine Profilnamen oder Filmtitel.','shelf-note'))
  main.append(frame)
  frame.addEventListener('keydown',e=>{
    if(['ArrowLeft','ArrowRight'].includes(e.key)) {e.preventDefault();go(e.key==='ArrowLeft'?-1:1)}
  })
  slides.addEventListener('pointerdown',e=>{x=e.clientX})
  slides.addEventListener('pointerup',e=>{if(x!=null && Math.abs(e.clientX-x)>60)go(x>e.clientX?1:-1);x=null})
  go(0)
  next.focus({preventScroll:true})
}
