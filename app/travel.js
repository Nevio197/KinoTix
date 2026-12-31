const spaceText=n=>(Math.max(0,n)/1e9).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2})+' GB'
const tripTitle=row=>row.title+(row.isSeries?' · S'+row.season+' F'+row.episode:'')
function travelField(name,label,value,min,max,step) {
  const box=make('label',label)
  const input=make('input')
  Object.assign(input,{type:'number',name,min,max,step,value,required:true})
  box.append(input)
  return box
}
function tripInfo(data) {
  const part=make('div','','travel-summary')
  const estimate=data.items.some(r=>r.durationEstimated)
  const uncertain=data.items.some(r=>r.sizeEstimated)
  const stats=[[estimate?'Laufzeit geschätzt':'Laufzeit',durationText(data.seconds)],
    [uncertain?'Größe geschätzt':'Paketgröße',spaceText(data.bytes)],
    [uncertain?'Voraussichtlich frei':'Im Budget frei',spaceText(data.remaining)]]
  for(const [name,value] of stats) {
    const group=make('div')
    group.append(make('p',name),make('strong',value))
    part.append(group)
  }
  return part
}
async function showTravel() {
  const id=reset('travel')
  const data=await request('experience')
  if(id!==viewId) return
  const chosen=new Map(),skip=new Set()
  const top=make('div','','night-intro')
  top.append(make('div','Für unterwegs','overline'),make('h1','Reisemodus'),
    make('p','Stelle dein Paket zusammen und prüfe vor der Abfahrt, ob die Videos offline laufen.'))
  const form=make('form','','night-panel travel-form')
  const values=make('div','','travel-fields')
  values.append(travelField('hours','Reisedauer in Stunden',6,1/60,240,'any'),travelField('gb','Speicher in GB',15,1e-9,10000,'any'))
  const resolution=make('label','Qualität')
  const quality=make('select')
  for(const [value,name] of [[0,'Sparsam'],[720,'Bis 720p'],[1080,'Bis 1080p'],[2160,'Bis 4K']]) {
    const option=make('option',name)
    option.value=value
    quality.append(option)
  }
  resolution.append(quality)
  values.append(resolution)
  const selected=make('div','','travel-picked')
  const optional=make('details','','travel-picker')
  const text=make('summary','Filme oder Serien auswählen')
  text.append(make('small','Optional'))
  optional.append(text)
  const redraw=()=>{
    selected.replaceChildren()
    for(const [key,item] of chosen) {
      selected.append(iconAction('close',item.title,()=>{chosen.delete(key);skip.clear();redraw()}))
    }
    selected.hidden=!chosen.size
  }
  optional.addEventListener('toggle',()=>{
    if(!optional.open || optional.querySelector('input'))return
    optional.append(picker(item=>{
      if(chosen.size>=24)throw Error('Du kannst bis zu 24 Titel auswählen.')
      chosen.set(item.url,item);skip.clear();redraw()
    }))
  })
  const include=preference('Bereits gesehene Folgen und Filme erlauben',false,()=>{},'seen')
  const actions=make('div','','actions')
  const submit=make('button','Paket vorschlagen','primary')
  submit.type='submit'
  actions.append(submit)
  const result=make('section','','travel-plan')
  const check=async(token,container,button)=>{
    button.disabled=true
    container.replaceChildren(make('p','Öffne jede Datei im Offline-Player …'))
    try {
      const {list,ready,seconds,bytes,warnings}=await request('travel-check',{token})
      const ok=list.filter(x=>x.ready).length
      container.replaceChildren(make('h3',ready?'Offline bereit':ok+' von '+list.length+' Dateien abspielbar',ready?'travel-ready':'travel-warning'),
        make('p','Geprüfte Laufzeit · '+durationText(seconds)+' · '+spaceText(bytes)))
      for (const warning of warnings) container.append(make('p',warning,'travel-warning'))
      for(const row of list.filter(x=>!x.ready)) container.append(make('p',row.label+' · '+row.issue,'travel-warning'))
      if(ready) container.append(make('p','Alle '+ok+' Dateien ließen sich lokal öffnen und dekodieren.'))
    } catch(e) {container.replaceChildren(make('p',cleanError(e),'inline-error'))}
    finally {button.disabled=false}
  }
  let revision=0
  async function prepare(fromAccount=false,replacement=false) {
    if(!fromAccount && !form.reportValidity())return
    const rev=++revision
    if(!replacement)skip.clear()
    const minutes=Math.round(form.elements.hours.valueAsNumber*60)
    const bytes=Math.round(form.elements.gb.valueAsNumber*1e9)
    const cancel=action('Abbrechen',()=>{
      revision++;void request('travel-stop');submit.disabled=false;result.replaceChildren()
    })
    result.replaceChildren(make('p','Prüfe Verfügbarkeit, Folgen und Dateigrößen …','download-loading'),cancel)
    submit.disabled=true
    try {
      const plan=await request('travel-prepare',{minutes,bytes,chosen:[...chosen.keys()],exclude:[...skip],
        includeWatched:form.elements.seen.checked,height:Number(quality.value),fromAccount})
      if(id!==viewId || rev!==revision) return
      if(fromAccount) {
        form.elements.hours.value=plan.minutes/60
        form.elements.gb.value=plan.budget/1e9
        chosen.clear()
        for (const item of plan.items) chosen.set(item.url,item)
        redraw()
      }
      result.replaceChildren()
      result.append(make('h2','Dein Reisepaket'),tripInfo(plan))
      for(const note of plan.notes) result.append(make('p',note,'travel-warning'))
      if (!plan.items.length) {
        result.append(make('p','Kein passendes Video im gewählten Rahmen. Wähle andere Titel, mehr Platz oder eine längere Reisedauer.'))
        if(skip.size) result.append(action('Alle wieder berücksichtigen',()=>prepare()))
        return
      }
      const jobs=plan.items.filter(r=>r.state==='new')
      const list=make('div','','travel-list')
      for(const row of plan.items) {
        const card=make('div','','travel-item')
        card.pick=row
        const info=make('div')
        const detail=[(row.durationEstimated?'ca. ':'')+durationText(row.seconds),
          (row.sizeEstimated?'Größe unbekannt, ca. ':'')+spaceText(row.bytes),row.quality?row.quality+'p':'Original',
          {local:'Eigene Datei',ready:'Heruntergeladen',paused:'Pausiert',failed:'Fehler',new:'Zum Laden'}[row.state]||'In der Warteschlange']
        info.append(make('strong',tripTitle(row)),make('p',detail.join(' · ')))
        const swap=action('Tauschen',()=>swapTitle(row))
        swap.setAttribute('aria-label',tripTitle(row)+' tauschen')
        const remove=iconAction('close','Aus Paket nehmen',()=>{skip.add(row.key);return prepare(false,true)},'icon-button',false)
        card.append(info,swap,remove)
        list.append(card)
      }
      const bottom=make('div','','actions')
      const report=make('div','','travel-report')
      report.setAttribute('role','status')
      result.append(list,make('p','Zusätzlich zu laden · '+spaceText(plan.needed)+' · Verfügbar nach Reserve und anderen Downloads · '+spaceText(plan.free)),bottom,report)
      if(plan.items.some(r=>r.sizeEstimated))result.append(make('p','Größen mit „ca.“ sind Schätzungen. Ein Download stoppt, bevor er seinen Anteil am Speicherbudget übersteigt.'))
      const start=action(jobs.length?'Download bestätigen · '+jobs.length:'Paket speichern',async()=>{
        start.disabled=true
        try {
          const count=await request('travel-start',{token:plan.token})
          report.replaceChildren(make('p',count?count+' Videos stehen in der Warteschlange.':'Paket auf diesem Gerät gespeichert.'))
          if(count) report.append(action('Zu den Downloads',()=>offline.show()))
          start.textContent='Paket gespeichert'
        } catch(e) {report.replaceChildren(make('p',cleanError(e),'inline-error'));start.disabled=false}
      },'primary travel-start')
      start.disabled=plan.needed>plan.free
      if(start.disabled)report.append(make('p','Der freie Speicher reicht nach Abzug der Reserve nicht aus.','inline-error'))
      const validate=action('Offline prüfen',()=>check(plan.token,report,validate),'verify-trip')
      bottom.append(start,validate)
      if(plan.linked) bottom.append(action('Plan ins Konto speichern',async()=>{
        await request('travel-share',{token:plan.token})
        report.replaceChildren(make('p','Plan übergeben. Auf dem Zielgerät prüfst du die Dateien und bestätigst den Download.'))
      }))
      if(skip.size) bottom.append(action('Auswahl zurücksetzen',()=>prepare()))
    } catch(e) {
      if(id===viewId && revision===rev)result.replaceChildren(make('p',cleanError(e),'inline-error'))
    } finally {
      if(revision===rev) {
        submit.disabled=false
        if(result.isConnected) result.scrollIntoView({block:'start'})
      }
    }
  }
  function swapTitle(row) {
    dialog('Titel tauschen',make('p','Statt „'+tripTitle(row)+'“. Spätere Folgen derselben Serie werden bei einer Lücke zurückgestellt.'),
      picker(item=>{
        skip.add(row.key)
        if (!chosen.size) {
          for (const entry of result.querySelectorAll('.travel-item')) {
            if(entry.pick) chosen.set(entry.pick.url,entry.pick)
          }
        }
        const previous=[...chosen]
        chosen.clear()
        chosen.set(item.url,item)
        for(const [key,value] of previous) if(key!==row.url || row.isSeries) chosen.set(key,value)
        redraw()
        settings.close()
        return prepare(false,true)
      },'Ersatztitel suchen',item=>item.url!==row.url))
  }
  if(data.trip?.items?.length && data.linked) actions.append(action('Plan aus dem Konto · '+data.trip.items.length+' Titel',()=>prepare(true)))
  form.append(values,optional,selected,include,actions)
  form.addEventListener('submit',e=>{e.preventDefault();optional.open=false;void prepare()})
  redraw()
  main.append(top,form,result)
  if (data.localTrip?.items?.length) {
    const saved=make('section','','night-panel last-trip')
    const report=make('div','','travel-report')
    const verify=action('Gespeichertes Paket offline prüfen',()=>check(null,report,verify))
    saved.append(make('h2','Dein gespeichertes Paket'),make('p',data.localTrip.items.map(tripTitle).join(' · ')),
      verify,report,action('Downloads öffnen',()=>offline.show()))
    main.append(saved)
  }
}
