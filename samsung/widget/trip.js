(() => {
  'use strict'

  const gb = 1000000000
  const size = bytes => Number(bytes/gb).toLocaleString('de-DE',{minimumFractionDigits:2,maximumFractionDigits:2}) + ' GB'
  const clock = seconds => {
    const minutes = Math.round(seconds/60)
    return (minutes >= 60 ? Math.floor(minutes/60) + ' Std. ' : '') + (minutes % 60) + ' Min.'
  }
  const level = q => q > 0 ? q + 'p' : 'Sparsam'
  const key = ref => [ref.id,ref.season,ref.episode].join(':')
  const name = row => KinoCore.titleOf(row) + (KinoCore.yearOf(row) ? ' ('+KinoCore.yearOf(row)+')' : '')
  const tag = row => row.season ? ' · S' + row.season + ' F' + row.episode : ''
  const choices = [0,480,720,1080,2160]

  async function render({root,features,el,button,focus,library,store,historyFor,signal}) {
    const title = el('div','trip-heading')
    const intro = el('div')
    intro.append(el('div','badge','Reisemodus'),el('h1','','Dein Reisepaket'))
    const local = !store.primary()
    const active = () => !signal.aborted && title.isConnected
    const restore = button('Gespeichertes Paket',()=>plan(true),{focus:'trip-restore'})
    title.append(intro,restore)
    const note = el('p','status trip-note',local ?
      'Du planst lokal auf diesem Fernseher. Im angemeldeten Hauptprofil kannst du das Paket an deinen Computer übergeben.' :
      'Speichere den Vorschlag im Hauptprofil. Am Mac oder Windows-PC prüfst du die Dateien und bestätigst den Download.')
    const layout = el('div','trip-layout')
    const settings = el('section','trip-settings')
    const preview = el('section','trip-preview')
    preview.setAttribute('aria-live','polite')
    layout.append(settings,preview)
    root.append(title,note,layout)
    let list = [], page = 0, revision = 0
    let saved = features.trip()
    let quality = saved?.items?.[0]?.quality ?? 720
    const selected = new Map()
    const detail = new Map()
    restore.hidden = !saved?.items?.length
    function invalidate() {
      revision++
      preview.replaceChildren(el('p','status','Stell dein Reisepaket zusammen. Ungesehene Folgen kommen zuerst.'))
    }
    function control(label,id,value,min,max,step) {
      const box = el('div','trip-setting')
      const field = el('input')
      field.type='text'
      field.inputMode='decimal'
      field.maxLength=8
      field.value=String(value).replace('.',',')
      field.dataset.focus='trip-'+id
      field.setAttribute('aria-label',label)
      const read = () => {
        const v=Number(field.value.replace(',','.'))
        return v >= min && v <= max ? v : 0
      }
      function set(next) {
        field.value=String(Math.min(max,Math.max(min,Number(next.toFixed(2))))).replace('.',',')
        invalidate()
      }
      const adjust=(n,text) => button(text,()=>set((read() || min)+n*step),
        {focus:'trip-'+id+(n<0?'-less':'-more'),aria:label+(n<0?' verringern':' erhöhen')})
      box.append(el('span','',label),adjust(-1,'−'),field,adjust(1,'+'))
      field.addEventListener('input',invalidate)
      field.addEventListener('keydown',e=>{
        if (e.key==='Enter') { e.stopPropagation();focus(build) }
      })
      settings.append(box)
      return {read,set}
    }
    const hours=control('Dauer in Stunden','hours',saved?.minutes ? +(saved.minutes/60).toFixed(2) : 6,.02,240,.5)
    const space=control('Speicher in GB','gb',saved?.bytes ? +(saved.bytes/gb).toFixed(2) : 15,.01,10000,1)
    const option=button('Wunschqualität · '+level(quality),()=>{
      quality=choices[(choices.indexOf(quality)+1)%choices.length]
      option.textContent='Wunschqualität · '+level(quality)
      invalidate()
    },{focus:'trip-quality'})
    const build=button('Paket vorschlagen',()=>plan(false),{className:'action primary',focus:'trip-build'})
    settings.append(option,build)
    const header=el('h2','','Titel bevorzugen')
    const hint=el('p','caption','Optional · Wähle Filme oder Serien. Freie Zeit füllen wir mit weiteren Vorschlägen.')
    const search=el('input')
    search.type='search'
    search.placeholder='Im Katalog suchen'
    search.dataset.focus='trip-search'
    search.maxLength=90
    search.setAttribute('aria-label',search.placeholder)
    const results=el('div','trip-options')
    const pager=el('div','action-row')
    settings.append(header,hint,search,results,pager)
    invalidate()
    focus(build)
    function filter() {
      const query=KinoCore.norm(search.value)
      const filtered=list.filter(row=>!query || KinoCore.norm(row.title).includes(query))
      const pages=Math.max(1,Math.ceil(filtered.length/6))
      page=Math.min(page,pages-1)
      results.replaceChildren()
      pager.replaceChildren()
      for (const [i,row] of filtered.slice(page*6,page*6+6).entries()) {
        const control=button('',()=>{
          if (selected.has(row.url)) selected.delete(row.url)
          else if (selected.size<10) selected.set(row.url,row)
          else { hint.textContent='Bis zu zehn bevorzugte Titel sind möglich.'; return }
          mark()
          invalidate()
          hint.textContent=selected.size+' von 10 ausgewählt · Die übrige Zeit füllen wir automatisch.'
        },{focus:'trip-title-'+i})
        function mark() {
          const chosen=selected.has(row.url)
          control.setAttribute('aria-pressed',String(chosen))
          control.textContent=(chosen?'✓ ':'+ ')+name(row)+(row.isSeries?' · Serie':'')
          control.title=control.textContent
        }
        mark()
        results.append(control)
      }
      if (!filtered.length) results.append(el('p','caption',list.length?'Keine passenden Titel.':'Keine Katalogtitel verfügbar.'))
      if (pages>1) {
        const flip=step=>{page+=step;filter();focus(results.querySelector('button'))}
        const prev=button('Zurück',()=>flip(-1),{focus:'trip-prev'})
        const next=button('Weitere',()=>flip(1),{focus:'trip-next'})
        prev.disabled=!page
        next.disabled=page+1===pages
        pager.append(prev,el('span','caption',(page+1)+' / '+pages),next)
      }
    }
    search.addEventListener('input',()=>{ page=0;filter() })
    async function inventory() {
      const source=await KinoTVGuide.available(4500).catch(()=>[])
      if (!active()) return
      const pool=new Map()
      for (const row of [...library.bookmarks,...source]) {
        if (!KinoFormats.decodeTitle(row.url) || KinoTVGuide.enrich(row).identityConflict) continue
        const id=row.imdb || KinoCore.norm(name(row))+'|'+Boolean(row.isSeries)
        if (!pool.has(id)) pool.set(id,row)
      }
      list=[...pool.values()]
      filter()
    }
    const inventoryReady=inventory()
    if (!local) void features.sync().then(()=>{
      if (!active()) return
      saved=features.trip()
      restore.hidden=!saved?.items?.length
    })
    async function rowsFor(row) {
      if (detail.has(row.url)) return detail.get(row.url)
      const item=KinoTVGuide.enrich(await KinoProvider.playableDetail(row,null,signal))
      if (KinoMetadata.disagree(row,item)) return []
      const ref=await KinoTVGuide.identity(item)
      if (!ref) return []
      const watched=historyFor(item)?.positions || {}
      const episodes=item.episodes.slice().sort((a,b)=>a.season-b.season || a.episode-b.episode)
      const rows=[]
      for (const episode of episodes) {
        const media={...ref,season:item.isSeries?episode.season:0,episode:item.isSeries?episode.episode:0}
        const seen=watched[episode.season+':'+episode.episode]
        const seconds=Number(seen?.duration) || Number(episode.runtime || item.runtime)*60 || 0
        rows.push({key:key(media),media,season:media.season,episode:media.episode,title:name(item),seconds,
          watched:Boolean(seen?.finished),seriesId:item.isSeries?ref.id:undefined})
        if (!item.isSeries) break
      }
      detail.set(row.url,rows)
      return rows
    }
    async function plan(restorePlan) {
      const n=++revision
      const valid=()=>active() && n===revision
      const limits={minutes:Math.round(hours.read()*60),bytes:Math.round(space.read()*gb)}
      if (restorePlan && saved?.items?.length) {
        limits.minutes=saved.minutes
        limits.bytes=saved.bytes
        hours.set(saved.minutes/60)
        space.set(saved.bytes/gb)
        quality=saved.items[0].quality
        option.textContent='Wunschqualität · '+level(quality)
        revision=n
      }
      if (!limits.minutes || !limits.bytes) {
        preview.replaceChildren(el('p','status','Gib 0,02 bis 240 Stunden und 0,01 bis 10.000 GB ein.'))
        return
      }
      preview.replaceChildren(el('p','status loading','Folgen und Verfügbarkeit werden geprüft …'))
      await inventoryReady
      if (!valid()) return
      const options=new Map()
      const notes=new Set()
      if (restorePlan) {
        const byID=new Map()
        for (let i=0;i<list.length && valid();i+=48) {
          const group=list.slice(i,i+48)
          const refs=await Promise.all(group.map(item=>KinoTVGuide.identity(item).catch(()=>null)))
          refs.forEach((id,index)=>{if (id) {byID.set(id.id,group[index]);byID.set(id.alias,group[index])}})
        }
        for (const item of saved.items) {
          if (!valid()) return
          const candidate=byID.get(item.id) || byID.get(item.alias)
          const available=candidate && (await rowsFor(candidate).catch(()=>[])).find(row=>row.key===key(item) ||
            !row.media.id.startsWith('tt') && row.media.alias===item.alias && row.season===item.season && row.episode===item.episode)
          if (available) options.set(available.key,{...available,quality:item.quality,watched:false})
          else notes.add('Ein gespeicherter Titel fehlt oder lässt sich gerade nicht sicher zuordnen'+tag(item)+'.')
        }
      } else {
        const wanted=new Map(selected)
        for (const row of list) if (!wanted.has(row.url) && wanted.size < selected.size+16) wanted.set(row.url,row)
        const candidates=[...wanted.values()]
        const found=[]
        const worker=async()=>{
          while (candidates.length && valid()) {
            const row=candidates.shift()
            const entries=await rowsFor(row).catch(()=>[])
            if (!entries.length) {
              if (selected.has(row.url)) notes.add(name(row)+' ist gerade nicht verfügbar.')
              continue
            }
            found.push({row,entries})
          }
        }
        await Promise.all([worker(),worker()])
        for (const {row,entries} of found.sort((a,b)=>[...wanted.keys()].indexOf(a.row.url)-[...wanted.keys()].indexOf(b.row.url))) {
          let previous
          for (const entry of entries) {
            if (entry.seriesId && (!previous && (entry.season!==1 || entry.episode!==1) ||
              previous && (entry.season===previous.season ? entry.episode!==previous.episode+1 :
                entry.season!==previous.season+1 || entry.episode!==1))) {
              notes.add(entry.title+' · Vor S'+entry.season+' F'+entry.episode+' fehlen Folgen.')
              break
            }
            previous=entry
            if (!entry.watched && !options.has(entry.key)) options.set(entry.key,{...entry,quality,preferred:selected.has(row.url)})
          }
        }
      }
      if (!valid()) return
      const exclude=[]
      function display() {
        if (!valid()) return
        const result=KinoCore.trip([...options.values()],{...limits,exclude})
        const summary=el('div','trip-overview')
        const line=el('div','action-row')
        const total=el('div','trip-total')
        total.append(el('strong','',clock(result.seconds)),el('span','','≈ '+size(result.bytes)+' · ≈ '+size(result.remaining)+' übrig'))
        const meter=el('div','progress-track')
        const bar=el('span')
        bar.style.width=Math.min(100,100*result.bytes/limits.bytes)+'%'
        meter.append(bar)
        summary.append(total,meter,el('p','caption','≈ geschätzt · Die tatsächliche Qualität hängt von der Quelle ab. Der Computer hält zusätzlich 512 MiB frei.'))
        const response=el('p','status')
        response.setAttribute('role','status')
        const save=button(local?'Auf diesem TV speichern':'Für Computer speichern',async()=>{
          if (!valid()) return
          save.disabled=true
          response.textContent='Vorschlag wird gespeichert …'
          const items=result.items.map(row=>({...row.media,quality:row.quality}))
          const ok=await features.offer({...limits,items}).catch(()=>false)
          if (!valid()) return
          saved=features.trip()
          restore.hidden=!saved?.items?.length
          response.textContent=features.warning() || (local?'Auf diesem Fernseher gespeichert.':
            ok?'Im Hauptprofil gespeichert. Am Computer im Reisemodus öffnen, prüfen und bestätigen.':
              'Auf diesem Fernseher gespeichert. Wir versuchen die Übergabe beim nächsten Abgleich.')
          save.disabled=false
          focus(save)
        },{className:'action primary',focus:'trip-save'})
        if (result.items.length) line.append(save)
        if (exclude.length) line.append(button('Tausch zurücknehmen',()=>{exclude.pop();display()},{focus:'trip-undo'}))
        preview.replaceChildren(summary,line,response)
        if (!result.items.length) preview.append(el('p','status',!list.length?'Richte einen Katalog mit Filmen oder Serien ein.' :
          'Kein ungesehener Titel passt in dieses Paket. Erhöhe die Dauer oder den Speicherrahmen.'))
        if (result.gaps.length) notes.add('Wegen einer Folgenlücke endet eine Serie früher.')
        if (notes.size) preview.append(el('p','caption',[...notes].slice(0,4).join(' ')))
        const cards=el('div','trip-items')
        for (const [index,item] of result.items.entries()) {
          const card=el('div','trip-item')
          const body=el('div')
          body.append(el('strong','',item.title+tag(item)),el('span','caption',(item.durationEstimated?'≈ ':'')+
            clock(item.seconds)+' · '+(item.sizeEstimated?'≈ ':'')+size(item.bytes)+' · '+level(item.quality)))
          const change=button(restorePlan?'Entfernen':'Tauschen',()=>{
            exclude.push(item.key)
            display()
            const next=preview.querySelectorAll('.trip-item .action')
            focus(next[Math.min(index,next.length-1)] || preview.querySelector('[data-focus="trip-undo"]'))
          },{focus:'trip-exchange-'+index,aria:item.title+tag(item)+(restorePlan?' entfernen':' tauschen')})
          card.append(body,change)
          cards.append(card)
        }
        preview.append(cards)
        if (result.items.length) focus(save)
        else focus(line.querySelector('button') || build)
      }
      display()
    }
  }

  window.KinoTrip={render}
})()
