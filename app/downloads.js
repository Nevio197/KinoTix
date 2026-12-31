function setupDownloads() {
  const style=make('link')
  style.rel='stylesheet'
  style.href='downloads.css'
  document.head.append(style)
  const tab=iconAction('download','Downloads',()=>show())
  tab.dataset.section='downloads'
  tab.id='downloads'
  tab.title='Downloads'
  tab.setAttribute('aria-label','Downloads')
  const count=make('span','','download-count')
  count.hidden=true
  tab.replaceChildren(icon('download'),make('span','Downloads','download-label'),count)
  document.querySelector('.main-nav').append(tab)
  const jobs=new Map()
  const pending=['queued','resolving','loading','checking']
  const labels={queued:'Wartet',resolving:'Quelle wird geprüft',loading:'Wird geladen',checking:'Video wird geprüft',
    paused:'Pausiert',failed:'Unterbrochen',ready:'Offline verfügbar'}
  const isPending=job=>pending.includes(job.state)
  const total=(rows,field)=>rows.reduce((sum,row)=>sum+(row[field]||0),0)
  const bytes=value=>{
    const i=value<1000 ? 0 : value<1e6 ? 1 : value<1e9 ? 2 : 3
    return (value/1000**i).toLocaleString('de-DE',{maximumFractionDigits:i===3?2:1})+' '+['B','KB','MB','GB'][i]
  }
  const time=seconds=>seconds>=3600 ? Math.floor(seconds/3600)+' Std. '+Math.floor(seconds%3600/60)+' Min.' :
    seconds>=60 ? Math.ceil(seconds/60)+' Min.' : Math.max(1,Math.ceil(seconds))+' Sek.'
  const label=job=>job.title+(job.isSeries?' · S'+job.season+' F'+job.episode:'')
  const quality=height=>height ? height+'p' : 'Original'
  const percent=job=>job.total ? Math.min(99,Math.floor(job.bytes*100/job.total))+' %' : ''
  let pageView,free=0,revision=0,filter='all'
  let frame
  function redraw() {
    if (frame) return
    frame=requestAnimationFrame(()=>{
      frame=null
      updateButtons()
      if (pageView?.root.isConnected) pageView.render()
      else pageView=null
    })
  }
  function updateButtons() {
    const running=[...jobs.values()].filter(isPending)
    count.hidden=!running.length
    count.textContent=String(running.length)
    tab.title=running.length ? 'Downloads · '+running.length+' aktiv' : 'Downloads'
    for (const button of main.querySelectorAll('[data-download-id]')) {
      const job=jobs.get(button.dataset.downloadId)
      const ready=job?.state==='ready'
      const text=ready ? 'Offline abspielen' : job ? labels[job.state]+(job.state==='loading' && job.total?' · '+percent(job):'') : 'Herunterladen'
      const title=text+(button.dataset.episode?' · Folge '+button.dataset.episode:'')
      if (button.title===title) continue
      button.title=title
      button.setAttribute('aria-label',button.title)
      button.classList.toggle('saved',ready)
      button.replaceChildren(icon(ready?'offline':job?.state==='paused'?'pause':'download'))
      if (!button.dataset.episode) button.append(text)
    }
  }
  async function refresh() {
    const expected=++revision
    const state=await request('download-list')
    if (expected!==revision) return
    jobs.clear()
    for (const row of state.jobs) jobs.set(row.id,row)
    free=state.free
    updateButtons()
  }
  function refreshProfile() {
    jobs.clear()
    filter='all'
    if (settings.querySelector('.download-dialog')) settings.close()
    updateButtons()
    void refresh()
  }
  status(message=>{
    if (message.type!=='download') return
    const {job,removed,speed}=message
    const old=jobs.get(removed || job.id)
    if (removed) jobs.delete(removed)
    else jobs.set(job.id,{...job,speed})
    free+=(old?.bytes || 0)-(job?.bytes || 0)
    if (job?.state==='loading' && old?.state==='loading') {
      updateButtons()
      if (pageView?.root.isConnected) pageView.update(job,speed)
    } else redraw()
  })
  function playLocal(job) {
    detail={...job,offline:true}
    return play(job)
  }
  function button(title,episode,compact=false) {
    const btn=iconAction('download','Herunterladen',()=>{
      const job=jobs.get(episode.id)
      if (job) return job.state==='ready' ? playLocal(job) : show()
      return choose(title,episode)
    },'download-button',!compact)
    btn.dataset.downloadId=episode.id
    if (compact) btn.dataset.episode=String(episode.episode)
    redraw()
    return btn
  }
  function seasonButton(title,seasons) {
    return iconAction('download','Staffel laden',()=>{
      const first=title.episodes.find(ep=>ep.season===Number(seasons.value))
      return choose(title,first,true)
    },'season-download')
  }

  async function choose(title,episode,batch=false) {
    const body=make('div','','download-dialog')
    const subtitle=title.title+(title.isSeries?' · Staffel '+episode.season+(batch?'':' · Folge '+episode.episode):'')
    const loading=make('p',batch?'Folgen werden geprüft …':'Dateigrößen werden geprüft …','download-loading')
    loading.setAttribute('role','status')
    body.append(make('h3',subtitle),loading)
    dialog(batch?'Staffel laden':'Herunterladen',body)
    const dismiss=()=>void request('download-dismiss')
    settings.addEventListener('close',dismiss,{once:true})
    try {
      const result=await request('download-prepare',{...titleRequest(title),season:episode.season,episode:episode.episode,seasonOnly:batch})
      if (!body.isConnected || !settings.open) return
      loading.remove()
      const choices=make('div','','download-choices')
      const note=make('p','','download-info')
      const error=make('p','','inline-error')
      const footer=make('div','','actions')
      let selected=0,ceiling=0
      const picked=new Set()
      const start=iconAction('download','Laden',async()=>{
        start.disabled=true
        try {
          const n=await request('download-start',{token:result.token,quality:selected,ceiling,episodes:[...picked]})
          if (!body.isConnected || !settings.open) return
          settings.close()
          if (batch) {filter='all'; await show()}
          else toast(n===1?'Download gestartet':n+' Downloads gestartet')
        } catch (e) { error.textContent=cleanError(e); start.disabled=false }
      },'primary')
      if (batch) {
        const all=action('Alle auswählen',()=>toggleAll(true))
        const unseen=action('Ungesehene',()=>toggleAll(false))
        const none=action('Keine',()=>toggleAll(null))
        const controls=make('div','','download-select')
        controls.append(all,unseen,none)
        const settings=make('label','Qualität','download-quality')
        const level=selectInput('Qualität',[[0,'Sparsam · kleinste Datei'],[720,'Bis 720p · HD'],[1080,'Bis 1080p · Full HD']])
        level.onchange=()=>{ceiling=Number(level.value)}
        settings.append(level)
        body.append(settings,controls)
        choices.classList.add('episodes')
        const update=()=>{
          start.disabled=!picked.size
          start.replaceChildren(icon('download'),picked.size===1?'1 Folge laden':picked.size+' Folgen laden')
        }
        const toggleAll=mode=>{
          for (const button of choices.children) {
            const ep=Number(button.dataset.episode)
            const selected=mode===true || (mode===false && button.dataset.watched==='false')
            if (selected) picked.add(ep)
            else picked.delete(ep)
            button.setAttribute('aria-pressed',String(selected))
          }
          update()
        }
        for (const ep of result.episodes) {
          const btn=action('F'+ep.number,()=>{
            if (picked.has(ep.number)) picked.delete(ep.number)
            else picked.add(ep.number)
            btn.setAttribute('aria-pressed',String(picked.has(ep.number)))
            update()
          })
          btn.dataset.watched=String(ep.watched)
          btn.dataset.episode=String(ep.number)
          btn.title='Folge '+ep.number+(ep.watched?' · Gesehen':'')
          btn.setAttribute('aria-label',btn.title)
          if (ep.watched) btn.append(icon('offline'))
          choices.append(btn)
        }
        toggleAll(false)
        note.textContent='Bereits geladene Folgen sind ausgeblendet. '+bytes(result.free)+' frei auf diesem Gerät.'
      } else {
        const variants=result.variants
        const largest=Math.max(...variants.map(v=>v.bytes))
        const select=index=>{
          selected=index
          const v=variants[index]
          for (const [i,row] of [...choices.children].entries()) row.setAttribute('aria-pressed',String(i===index))
          const saved=largest-v.bytes
          start.disabled=v.bytes+result.reserve>result.free
          start.replaceChildren(icon('download'),v.bytes ? bytes(v.bytes)+' laden' : 'Jetzt laden')
          note.textContent=start.disabled ? 'Zu wenig Speicher frei.' : v.bytes && saved>0 ?
            'Du sparst '+bytes(saved)+' ('+Math.round(100*saved/largest)+' %) gegenüber der größten Datei.' :
            !v.bytes ? 'Die Quelle meldet die Dateigröße erst beim Laden.' : 'Auf diesem Gerät sind '+bytes(result.free)+' frei.'
        }
        for (const [i,v] of variants.entries()) {
          const btn=action('',()=>select(i),'download-choice')
          const name=v.height>=2160?'Ultra HD':v.height>=1080?'Full HD':v.height>=720?'HD':'Standard'
          btn.append(make('span',quality(v.height),'resolution'),
            make('strong',!i && variants.length>1 ? 'Sparsam' : name),
            make('span',v.bytes?bytes(v.bytes):'Größe unbekannt','choice-size'),icon('offline'))
          choices.append(btn)
        }
        select(0)
      }
      footer.append(action('Abbrechen',()=>settings.close()),start)
      body.append(choices,note,error,footer)
      start.focus({preventScroll:true})
    } catch (error) {
      loading.className='inline-error'
      loading.textContent=cleanError(error)
      body.append(action('Zu den Downloads',()=>{settings.close();return show()}))
    }
  }
  function toast(text) {
    document.querySelector('.download-toast')?.remove()
    const notice=make('aside','','download-toast')
    notice.setAttribute('role','status')
    notice.append(icon('download'),make('span',text),action('Anzeigen',()=>{notice.remove();filter='all';return show()}))
    document.body.append(notice)
    setTimeout(()=>notice.remove(),4400)
  }
  async function control(job,command) {
    await request('download-control',{id:job.id,command})
  }
  function remove(rows) {
    const size=total(rows,'bytes')
    const multiple=rows.length>1
    const ready=rows[0].state==='ready'
    const message=multiple?rows.length+' gesehene Downloads': '„'+label(rows[0])+'“'
    const controls=make('div','','actions')
    const confirm=action(ready?'Löschen':'Entfernen',async()=>{
      confirm.disabled=true
      try {
        for (const job of rows) await control(job,'remove')
        settings.close()
      } finally {confirm.disabled=false}
    },'danger')
    const cancel=action('Abbrechen',()=>settings.close())
    controls.append(cancel,confirm)
    dialog(ready?'Downloads löschen':'Download entfernen',
      make('p',message+' von diesem Gerät entfernen? '+(size?bytes(size)+' werden frei. ':'')+'Der Wiedergabestand bleibt erhalten.'),controls)
    cancel.focus()
  }
  function buildRow(job) {
    const row=make('article','','download-row')
    const art=make('div','','download-art')
    if (job.preview) {
      const image=make('img')
      image.loading='lazy'
      image.alt=''
      image.src=job.preview
      image.onerror=()=>image.remove()
      art.append(image)
    } else art.append(icon(job.state==='ready'?'offline':'download'))
    const body=make('div','','download-copy')
    const heading=make('h3',job.title)
    const meta=make('p','','download-meta')
    const status=make('p','','download-status')
    const bar=make('progress','','download-progress')
    bar.setAttribute('aria-label','Fortschritt · '+label(job))
    const qualityLabel=job.height?quality(job.height):job.ceiling?'Bis '+quality(job.ceiling):'Sparsam'
    meta.textContent=[job.isSeries ? 'Staffel '+job.season+' · Folge '+job.episode : 'Film',qualityLabel,
      job.duration && time(job.duration),job.state==='ready' && bytes(job.total)].filter(Boolean).join(' · ')
    const ready=job.state==='ready'
    const resume=ready && job.watched?.time>0 && !job.watched.finished
    const update=(item,speed)=>{
      const progress=item.state==='loading'
      const remaining=progress && item.total && speed>0 ? 'noch ca. '+time((item.total-item.bytes)/speed) : ''
      if (item.total) {
        bar.max=item.total
        bar.value=Math.min(item.bytes,item.total)
      }
      if (resume) {
        bar.max=job.duration
        bar.value=job.watched.time
      }
      bar.hidden=ready ? !resume : item.state==='queued' || item.state==='failed'
      status.textContent=ready ? job.watched?.finished?'Gesehen':resume?'Noch '+time(Math.max(0,job.duration-job.watched.time)):'Offline verfügbar' :
        [item.error || labels[item.state],progress && percent(item),item.bytes>0 && (bytes(item.bytes)+(item.total?' von '+bytes(item.total):'')),
          speed>0 && bytes(speed)+'/s',remaining].filter(Boolean).join(' · ')
      if (ready && !resume) status.prepend(icon('offline'))
    }
    update(job,job.speed)
    row.dataset.state=job.state
    body.append(heading,meta,bar,status)
    const actions=make('div','','download-actions')
    if (ready) actions.append(iconAction('play',resume?'Fortsetzen':'Abspielen',()=>playLocal(job),'primary'))
    else if (['paused','failed'].includes(job.state)) {
      actions.append(iconAction('download',job.resumable?'Fortsetzen':job.bytes?'Neu laden':job.state==='paused'?'Laden':'Erneut laden',()=>control(job,'resume')))
    } else if (job.state!=='checking') {
      actions.append(iconAction('pause','Pausieren',()=>control(job,'pause'),'icon-button',false))
    }
    actions.append(iconAction(ready?'trash':'close',ready?'Download löschen':'Download entfernen',()=>remove([job]),'icon-button remove-download',false))
    row.append(art,body,actions)
    return {row,update}
  }

  async function show() {
    const id=reset('downloads')
    returnTo=()=>show()
    document.querySelector('.download-toast')?.remove()
    await refresh()
    if (id!==viewId) return
    const root=make('section','','downloads-page')
    const heading=make('div','','download-heading')
    const intro=make('div')
    const usage=make('p')
    intro.append(make('h1','Downloads'),usage)
    const cleanup=iconAction('trash','Gesehene löschen',()=>remove([...jobs.values()].filter(watched)))
    heading.append(intro,cleanup)
    const toolbar=make('div','','download-toolbar')
    const filters=make('div','','download-filters')
    const bulk=action('',async()=>{
      bulk.disabled=true
      try { await request('download-queue',{command:bulk.dataset.command}) }
      finally {bulk.disabled=false}
    },'download-bulk')
    toolbar.append(filters,bulk)
    const list=make('div','','download-list')
    const updates=new Map()
    const watched=row=>row.state==='ready' && row.watched?.finished
    const modes={all:['Alle',()=>true],movies:['Filme',job=>!job.isSeries],series:['Serien',job=>job.isSeries],
      active:['In Arbeit',job=>job.state!=='ready']}
    for (const [key,[name]] of Object.entries(modes)) {
      const btn=action(name,()=>{filter=key;render()})
      btn.dataset.filter=key
      filters.append(btn)
    }
    function report() {
      const rows=[...jobs.values()]
      const n=rows.filter(job=>job.state==='ready').length
      const savings=rows.reduce((sum,row)=>sum+(row.state==='ready'?Math.max(0,row.largest-row.total):0),0)
      usage.textContent=(n?n+' offline verfügbar · ':'')+(rows.length?bytes(total(rows,'bytes'))+' belegt · ':'')+
        bytes(Math.max(0,free))+' frei'+(savings>0?' · '+bytes(savings)+' gespart':'')
      cleanup.hidden=!rows.some(watched)
    }
    function render() {
      report()
      const rows=[...jobs.values()]
      if (!rows.length) filter='all'
      toolbar.hidden=!rows.length
      const running=rows.some(isPending)
      bulk.hidden=!running && !rows.some(job=>job.state==='paused')
      bulk.dataset.command=running?'pause':'resume'
      bulk.replaceChildren(icon(running?'pause':'download'),running?'Alle pausieren':'Alle fortsetzen')
      for (const btn of filters.children) btn.setAttribute('aria-pressed',String(btn.dataset.filter===filter))
      updates.clear()
      list.replaceChildren()
      const visible=rows.filter(modes[filter][1])
      const rank=job=>({resolving:0,loading:0,checking:0,queued:1,paused:2,failed:2,ready:3})[job.state]
      visible.sort((a,b)=>rank(a)-rank(b) || (a.url===b.url ? a.season-b.season || a.episode-b.episode : b.created-a.created))
      if (!visible.length) {
        const empty=make('div','','download-empty')
        empty.append(icon('download'),make('h2',rows.length?'Keine passenden Downloads':'Dein Kino für unterwegs'),
          make('p',rows.length?'Wähle einen anderen Filter.':'Öffne einen Film oder eine Serie in der Mediathek. Mit dem Download-Pfeil speicherst du Filme, Folgen oder eine ganze Staffel auf diesem Gerät.'))
        if (!rows.length) empty.append(action('Zur Mediathek',()=>showHome(),'primary'))
        list.append(empty)
      }
      for (const job of visible) {
        const {row,update}=buildRow(job)
        updates.set(job.id,update)
        list.append(row)
      }
    }
    pageView={root,render,update:(job,speed)=>{updates.get(job.id)?.(job,speed);report()}}
    root.append(heading,toolbar,list)
    main.append(root)
    render()
  }
  void refresh()
  return {button,seasonButton,show,refreshProfile,
    saved:(url,ep)=>[...jobs.values()].find(job=>job.state==='ready' && job.url===url &&
      job.season===ep.season && job.episode===ep.episode),
    playLocal,
  }
}
