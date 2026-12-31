(() => {
  'use strict'

  const date = value => new Date(value).toLocaleDateString('de-DE',{day:'numeric',month:'long',year:'numeric'})
  const time = seconds => {
    const rounded = Math.floor(seconds)
    if (rounded < 60) return rounded + ' Sek.'
    const hours = Math.floor(rounded / 3600)
    const minutes = Math.floor(rounded / 60) % 60
    return (hours ? hours + ' Std. ' : '') + minutes + ' Min.'
  }

  async function render({root, features, el, button, focus, navigate, current}) {
    const heading = el('div','review-header')
    heading.append(el('span','badge','KinoTix Wrapped'),el('h1','','Dein Jahresrückblick'))
    root.append(heading)
    const hint = el('p','status loading','Deine Wiedergabezeiten werden gelesen …')
    root.append(hint)
    const events = await features.history()
    if (!current()) return
    hint.classList.remove('loading')
    if (!features.stats() || !events.length || !window.KinoCore?.wrapped) {
      const settings = button('Statistik einstellen',() => navigate({name:'settings', focus:'collect'}),
        {className:'action primary',focus:'review-settings'})
      hint.textContent = !features.stats() ? 'Die Statistik für dieses Profil ist ausgeschaltet.' :
        !events.length ? 'Sobald du etwas ansiehst, erscheinen hier deine echten Sehzeiten. Bisherige Abspielpositionen zählen nicht.' :
          'Der Rückblick ist in dieser Ausgabe gerade nicht verfügbar.'
      root.append(settings)
      focus(settings)
      return
    }
    const years = [...new Set(events.map(event=>new Date(event.start).getFullYear()))].sort((a,b)=>b-a)
    const choices = el('div','action-row review-years')
    const deck = el('section','review')
    deck.setAttribute('aria-live','polite')
    root.append(choices, deck)
    if (features.warning()) root.append(el('p','status',features.warning()))
    let index = 0
    let year = years[0]
    let cards = [], summary, first, sharing = false
    function choose(next) {
      year = next
      index = 0
      sharing = false
      choices.querySelectorAll('button').forEach(node => {
        node.setAttribute('aria-pressed',String(Number(node.textContent) === year))
      })
      const result = KinoCore.wrapped(events, year)
      first = date(result.start)
      const total = time(result.seconds)
      const movies = result.movies + (result.movies === 1 ? ' Film' : ' Filme')
      const episodes = result.episodes + (result.episodes === 1 ? ' Folge' : ' Folgen')
      cards = [
        ['Deine Zeit vor dem Bildschirm', total, 'Gezählt wird nur die tatsächliche Wiedergabe.'],
        ['Dein Kinojahr', movies, episodes + ' aus Serien.']
      ]
      if (result.genres?.length) cards.push(['Dein meistgesehenes Genre',result.genres[0],result.genres.slice(1,4).join(' · ')])
      if (result.days?.length) {
        const active = result.days.slice(0,3).map(value =>
          /^\d{4}-\d\d-\d\d$/.test(value) ? date(value + 'T12:00:00') : String(value))
        cards.push(['Dein aktivster Tag', active[0], active.slice(1).join(' · ')])
      }
      if (result.marathon > 1) cards.push(['Dein längster Serienmarathon',result.marathon+' Folgen','Hintereinander gesehen.'])
      cards.push(['KinoTix Wrapped ' + year, total, movies + ' · ' + episodes])
      summary = ['KinoTix Wrapped ' + year, total, movies, episodes, 'Erfasst ab ' + first].join('\n')
      display()
    }
    function advance(step) {
      index = Math.min(cards.length - 1,Math.max(0,index+step))
      sharing = false
      display()
    }
    function display() {
      const [label,value,caption] = cards[index]
      const last = index === cards.length-1
      const controls = el('div','action-row review-controls')
      const before = button('← Zurück',()=>advance(-1),{focus:'review-previous'})
      before.disabled = !index
      const after = button(last?'Von vorne':'Weiter →',()=>advance(last ? -cards.length : 1),
        {className:'action primary',focus:'review-next'})
      const slide = button('',()=>advance(last ? -cards.length : 1),
        {className:'review-slide shade-' + index % 4,focus:'review-slide'})
      const meter = el('span','review-meter')
      for (let n = 0; n < cards.length; n++) meter.append(el('i', n <= index ? 'filled' : ''))
      const content = el('span','review-body')
      content.append(el('span','review-title',label),el('strong','',value),el('span','review-summary',caption),
        el('span','review-since','Daten ab ' + first + ' · ' + (index+1) + ' / ' + cards.length))
      slide.append(meter, content)
      if (sharing) {
        const qr = qrcode(0,'M')
        qr.addData(summary)
        qr.make()
        const badge = el('span','qr-code')
        badge.innerHTML = qr.createSvgTag({cellSize:6,margin:4,scalable:true})
        slide.append(badge)
      }
      controls.append(before,after)
      const share = button(sharing ? 'QR-Code ausblenden' : 'Abschlusskarte teilen',()=>{
        sharing = !sharing
        display()
      },{focus:'review-share'})
      if (last) controls.append(share,el('p','caption','Der QR-Code enthält nur die Zusammenfassung.'))
      deck.replaceChildren(slide,controls)
      focus(sharing ? share : slide)
      slide.addEventListener('keydown',event=>{
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        event.stopPropagation()
        advance(event.key === 'ArrowLeft' ? -1 : 1)
      })
    }
    for (const item of years) choices.append(button(String(item),()=>choose(item),{focus:'review-year-'+item}))
    hint.remove()
    choose(year)
  }
  window.KinoTVWrapped = {render}
})()
