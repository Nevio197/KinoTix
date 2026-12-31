// Room data and the local media player live in separate processes. A state
// update only remounts a player if the film, episode or local source changed.
let party=null
let invitation=''
let inviteEpoch=0
const roomAction=(op,payload={})=>request('community-action',{op,room:party?.s?.room,...payload})
function clearInvitation() {
  inviteEpoch++
  invitation=''
  document.querySelector('#together').classList.remove('has-invite')
}
const roomKey=media=>[media.id,media.alias,media.season,media.episode].join(':')
const ourSeat=s=>s.members.find(entry=>entry.me)
const isCurrentParty=ctx=>party===ctx && ctx.id===viewId

function stopParty() {
  if (!party) return
  party=null
  void request('community-suspend').catch(()=>{})
}
function partyButton(title,episode,small=false) {
  const button=iconAction('people','Gemeinsam ansehen',()=>joinParty({mode:'watch',item:titleRequest(title),
    season:episode.season,episode:episode.episode}),'party-cta',!small)
  if (small) button.setAttribute('aria-label','Gemeinsam ansehen · Folge '+episode.episode)
  return button
}
function partyCard(eyebrow,title,content) {
  const node=make('section','','night-panel')
  node.append(make('div',eyebrow,'overline'),make('h2',title),make('p',content))
  return node
}
function picker(pick,placeholder='Film oder Serie suchen',include=()=>true) {
  const container=make('div','','media-picker')
  const input=make('input')
  input.type='search'
  input.setAttribute('aria-label',placeholder)
  input.placeholder=placeholder
  const list=make('div','','picker-list')
  let epoch=0,timer
  async function search(rev) {
    try {
      const entries=(await request('experience-titles',{query:input.value})).filter(include)
      if (rev!==epoch || !container.isConnected) return
      list.replaceChildren()
      if (!entries.length) list.append(make('p','Keine passenden Titel in deiner Mediathek oder deinen Katalogen.'))
      for (const item of entries) {
        const row=action('',()=>pick(item),'picker-item')
        const text=make('span',item.title)
        text.append(make('small',[item.isSeries?'Serie':'Film',item.year,item.runtime&&item.runtime+' Min.'].filter(Boolean).join(' · ')))
        row.append(art(item),text,icon('chevron'))
        list.append(row)
      }
    } catch(e) { if(rev===epoch) list.replaceChildren(make('p',cleanError(e),'inline-error')) }
  }
  input.addEventListener('input',()=>{
    clearTimeout(timer)
    const rev=++epoch
    timer=setTimeout(()=>search(rev),220)
  })
  input.addEventListener('keydown',e=>{
    if (e.key==='ArrowDown') { e.preventDefault();list.querySelector('button')?.focus() }
  })
  container.append(input,list)
  list.append(make('p','Titel werden geladen …'))
  void search(++epoch)
  return container
}
async function showTogether(code=invitation) {
  const id=reset('together')
  returnTo=()=>showTogether()
  const data=await request('experience')
  if (id!==viewId) return
  const intro=make('div','','night-intro')
  intro.append(make('div','KinoTix Together','overline'),make('h1','Euer Filmabend'),
    make('p','Ein Countdown für alle. Jeder spielt seine eigene Quelle ab.'))
  if (!data.linked) {
    const login=partyCard('Privater Raum','Mit Konto teilnehmen','Melde dich mit deinem Google-Konto an und wähle das Hauptprofil. Jede Person braucht ein eigenes Konto.')
    login.append(action('Zum Konto',showAccount,'primary'),action('Profile',showProfiles))
    main.append(intro,login)
    return
  }
  const grid=make('div','','night-grid')
  const join=partyCard('Einladung','Raum beitreten','Gib den privaten Code ein oder füge den ganzen Link ein.')
  const form=namedForm('Code oder Link','Beitreten',code=>joinParty({mode:'join',code}))
  form.querySelector('input').value=code
  form.querySelector('input').maxLength=120
  form.querySelector('input').autocomplete='off'
  form.querySelector('input').spellcheck=false
  form.id='room-join'
  join.append(form)
  if (data.room) join.append(action('Letzten Raum öffnen',()=>joinParty({mode:'resume',room:data.room}),'room-resume'))
  const match=partyCard('Film-Match','Was schauen wir?','Bewertet zu zweit verfügbare Filme. Nur bei zwei Ja-Stimmen seht ihr einen Treffer.')
  match.append(action('Auswahlrunde erstellen',()=>joinParty({mode:'match'}),'primary match-start'))
  grid.append(join,match)
  const own=partyCard('Together starten','Film oder Folge auswählen','Öffne einen Titel und wähle „Gemeinsam ansehen“.')
  own.append(picker(item=>openTitle(item)))
  main.append(intro,grid,own)
  if(code) form.querySelector('input').focus()
}
async function joinParty(payload) {
  if (!(await request('experience')).linked) return showTogether()
  const id=reset('together')
  const ctx=party={id,selection:new Map(),key:null,generation:0}
  main.append(notice('KinoTix Together','Privater Raum wird geöffnet …'))
  try {
    const reply=await request('community-open',payload)
    if (!isCurrentParty(ctx)) return
    clearInvitation()
    ctx.selection=new Map(reply.items.map(x=>[x.id,x.item]))
    ctx.ready=true
    renderParty(ctx,reply.room)
  } catch(e) {
    if (isCurrentParty(ctx)) main.replaceChildren(notice('Raum konnte nicht geöffnet werden',cleanError(e),
      ()=>showTogether(payload.code || invitation)))
  }
}
async function partyCommand(ctx,op,data) {
  if (!isCurrentParty(ctx)) return
  const check=op==='watch' || op==='vote' && data?.vote==='yes'
  if(check && ctx.checkingChoice) return
  if(check) ctx.checkingChoice=true
  const checking='Quelle wird geprüft …'
  ctx.report.classList.toggle('inline-error',!check)
  ctx.report.textContent=check?checking:''
  try {
    const result=await roomAction(op,data)
    if (op==='items' && isCurrentParty(ctx)) {
      ctx.selection=new Map(result.items.map(x=>[x.id,x.item]))
      ctx.matchVersion=null
      renderParty(ctx,result.room)
    }
  } catch(e) {
    if (isCurrentParty(ctx)) {
      ctx.report.classList.add('inline-error')
      ctx.report.textContent=cleanError(e)
    }
  } finally {
    if (check) {
      ctx.checkingChoice=false
      if(isCurrentParty(ctx) && ctx.report.textContent===checking) ctx.report.textContent=''
      ctx.report.classList.add('inline-error')
    }
  }
}
function showInvite(ctx) {
  return roomAction('qr').then(result=>{
    if (!isCurrentParty(ctx) || !result) return
    const body=make('div','','invitation')
    const qr=make('img')
    qr.alt='QR-Code für den Raum'
    qr.src=result.image
    const copy=action('Einladungslink kopieren',async()=>{
      if(await request('community-copy')) copy.textContent='Link kopiert'
    },'primary')
    body.append(qr,make('strong',ctx.s.code,'invite-code'),make('p',result.link),copy,
      make('p','Nur privat weitergeben. Der Code gilt zwei Stunden ab Erstellung.'))
    if (active?.room) {
      void request('bounds',{x:0,y:0,width:0,height:0})
      settings.addEventListener('close',()=>{
        if (isCurrentParty(ctx) && active?.room) void request('bounds',bounds(ctx.stage))
      },{once:true})
    }
    dialog('Person einladen',body)
  })
}
function partyLayout(ctx,s) {
  const watching=s.mode==='watch'
  ctx.mode=s.mode
  main.className=watching?'player-page party-player':'party-choose'
  const stage=ctx.stage=make('section','','party-stage')
  if (watching) stage.id='screen'
  const side=ctx.side=make('aside','','party-side')
  const top=make('div','','shelf-header')
  ctx.live=make('div','Verbunden','room-live')
  top.append(make('span',watching?'Together':'Film-Match','overline'),ctx.live)
  const link=ctx.link=action('',()=>showInvite(ctx),'room-link')
  ctx.members=make('div','','party-members')
  ctx.heading=make('h3')
  ctx.controls=make('div','','room-controls')
  ctx.report=make('p','','inline-error')
  ctx.report.setAttribute('role','status')
  const leave=action('Raum verlassen',async()=>{
    leave.disabled=true
    try { await roomAction('leave') }
    catch { /* Expired and offline rooms can still be closed locally. */ }
    if(isCurrentParty(ctx)) await showTogether()
  },'room-leave')
  side.append(top,ctx.heading,link,ctx.members,ctx.controls,ctx.report,leave)
  main.replaceChildren(stage,side)
  ctx.memberKey=ctx.controlKey=ctx.matchVersion=null
  ctx.key=null
}
function renderParty(ctx,s) {
  if (!isCurrentParty(ctx) || !ctx.ready || !s || (ctx.s && ctx.s.room!==s.room)) return
  ctx.s=s
  if(ctx.mode!==s.mode) partyLayout(ctx,s)
  ctx.live.textContent='Verbunden'
  ctx.live.classList.remove('disconnected')
  if (ctx.lost) {ctx.report.textContent='';ctx.lost=false}
  ctx.link.hidden=!s.code
  if (s.code && ctx.link.dataset.code!==s.code) {
    ctx.link.dataset.code=s.code
    ctx.link.replaceChildren(make('strong',s.code.match(/.{1,4}/g).join(' '),'invite-code'),make('span','Link & QR-Code'))
  }
  const watching=s.mode==='watch'
  const me=ourSeat(s)
  const memberKey=JSON.stringify(s.members)
  if(ctx.memberKey!==memberKey) {
    ctx.memberKey=memberKey
    ctx.members.replaceChildren()
    for(const m of s.members) {
      const row=make('div','','party-member')
      const who=[m.me?'Du':'Gast '+m.seat,m.host?'Gastgeber':''].filter(Boolean).join(' · ')
      const msg=!m.online?'Offline':!watching?'Verbunden':m.buffering?'Lädt nach …':m.ready?'Bereit':
        m.reason==='version'?'Andere Fassung':m.reason==='missing'?'Nicht bereit':'Prüft Quelle …'
      const flag=make('small',msg)
      if (m.online && (!watching || m.ready) && !m.buffering) flag.className='ready'
      row.append(make('span',who),flag)
      ctx.members.append(row)
    }
    if (s.members.length===1) ctx.members.append(make('p','Warte auf eine weitere Person …'))
  }
  if(!watching) {
    ctx.heading.textContent='Private Auswahl zu zweit'
    return drawMatch(ctx)
  }
  const key=roomKey(s.media)
  if(key!==ctx.key) {
    ctx.key=key
    ctx.loaded=false
    ctx.heading.textContent=s.media.season?'Staffel '+s.media.season+' · Folge '+s.media.episode:'Film wird geprüft …'
    void mountParty(ctx)
  }
  const online=s.members.filter(m=>m.online)
  const allReady=online.length>=2 && online.every(m=>m.ready && !m.buffering)
  const controlKey=JSON.stringify([s.host,s.locked,s.started,allReady,me?.ready,me?.reason,ctx.loaded,ctx.sourceFailed])
  if(controlKey===ctx.controlKey) return
  ctx.controlKey=controlKey
  ctx.controls.replaceChildren()
  if (!s.started && s.host) {
    const start=action('Countdown starten',()=>partyCommand(ctx,'start'),'primary room-start')
    start.disabled=!allReady
    ctx.controls.append(start)
  }
  if (ctx.loaded && ctx.sourceFailed) {
    ctx.controls.append(action('Quelle erneut prüfen',()=>{
      ctx.report.textContent=''
      return mountParty(ctx)
    },'room-retry'))
  } else if (!s.started && ctx.loaded) {
    ctx.controls.append(action(me?.ready?'Noch nicht bereit':'Ich bin bereit',
      ()=>partyCommand(ctx,'ready',{value:!me?.ready}),'room-ready'))
  }
  if (s.host) {
    const label=make('label','','room-lock')
    const box=make('input')
    box.type='checkbox'
    box.checked=s.locked
    box.addEventListener('change',async()=>{
      box.disabled=true
      await partyCommand(ctx,'lock',{locked:box.checked})
      if(box.isConnected) {box.checked=ctx.s.locked;box.disabled=false}
    })
    label.append(box,make('span','Nur ich steuere'))
    ctx.controls.append(label)
  } else ctx.controls.append(make('p',s.locked?'Nur der Gastgeber steuert.':'Alle dürfen pausieren und springen.'))
  if(me?.reason==='version') ctx.controls.append(make('p','Die Laufzeit oder Schnittfassung weicht ab. Wähle eine passende Quelle im Player.'))
  if(s.started) ctx.controls.append(action('Vollbild',()=>runVideo('fullscreen')))
}
async function mountParty(ctx,item) {
  const key=ctx.key
  const generation=++ctx.generation
  const valid=()=>isCurrentParty(ctx) && key===ctx.key && generation===ctx.generation
  const stage=ctx.stage
  observePlayer?.disconnect()
  ctx.loaded=false
  ctx.sourceFailed=false
  if(active?.room) {active=null;await request('close')}
  if (!valid()) return
  stage.replaceChildren(make('p','Suche nach deiner Quelle …'))
  try {
    const resolved=await roomAction('prepare',{item})
    if(!valid()) return
    if (!resolved || resolved.key!==key) throw Error('Der passende Film oder die Folge fehlt in deiner Mediathek. Prüfe die Kataloge, die Filmdaten und das Erscheinungsjahr.')
    const {title,episode}=resolved
    detail=title
    ctx.heading.textContent=[title.title,title.isSeries?'S'+episode.season+' · F'+episode.episode:''].filter(Boolean).join(' · ')
    const context=active={room:true,episode,offline:title.offline===true}
    stage.replaceChildren(make('p','Deine Quelle wird geladen …'))
    observePlayer=new ResizeObserver(()=>{
      if(valid() && active===context && !settings.open) void request('bounds',bounds(stage))
    })
    observePlayer.observe(stage)
    await request('play',{...titleRequest(title),season:episode.season,episode:episode.episode,
      bounds:bounds(stage),offline:context.offline,together:key,room:ctx.s.room})
    if(valid()) {stage.replaceChildren();ctx.loaded=true;renderParty(ctx,ctx.s)}
  } catch(e) {
    if (!valid()) return
    if (active?.room) { active=null; observePlayer?.disconnect();void request('close') }
    void roomAction('missing',{key}).catch(()=>{})
    ctx.heading.textContent='Keine passende Quelle'
    const failure=notice('Deine Quelle fehlt',cleanError(e),()=>mountParty(ctx))
    failure.append(picker(item=>mountParty(ctx,titleRequest(item)),'Passenden Titel auswählen'))
    stage.replaceChildren(failure)
  }
}
function drawMatch(ctx) {
  const s=ctx.s
  const version=JSON.stringify([s.items,s.votes,s.matches,s.members.length,ctx.revisit])
  if (ctx.matchVersion===version) return
  ctx.matchVersion=version
  ctx.vote=null
  const body=make('div','','match-body')
  ctx.stage.replaceChildren(body)
  const common=s.items.filter(id=>ctx.selection.has(id))
  const later=common.filter(id=>s.votes[id]==='later')
  const remaining=common.filter(id=>!s.votes[id])
  const choice=remaining[0] || (ctx.revisit && later[0])
  const matches=s.matches.filter(id=>ctx.selection.has(id))
  if (matches.length) {
    const box=make('div','','matches')
    box.append(make('h2',matches.length===1?'Ihr habt ein Match!':'Eure Treffer'))
    for(const id of matches) box.append(iconAction('play',ctx.selection.get(id).title+' · Together',()=>partyCommand(ctx,'watch',{id}),'primary match-watch'))
    body.append(box)
  }
  if (!choice) {
    const empty=s.members.length<2?['Dein Gegenüber fehlt noch','Teile den Einladungscode, um gemeinsam auszuwählen.']:
      !common.length?['Keine gemeinsamen Filme','Fügt den gleichen Film zu euren Katalogen hinzu und aktualisiert die Auswahl.']:
      matches.length?['Runde abgeschlossen','Wählt einen Treffer für euren Filmabend.']:
        ['Noch kein Treffer','Deine Stimmen sind gespeichert. Ein Treffer erscheint automatisch, sobald ihr beide Ja sagt.']
    const card=partyCard('Film-Match',...empty)
    if(later.length) card.append(action('Zurückgestellte Filme ansehen · '+later.length,()=>{ctx.revisit=true;drawMatch(ctx)},'primary'))
    card.append(action('Auswahl aktualisieren',()=>partyCommand(ctx,'items')))
    body.append(card)
    return
  }
  const item=ctx.selection.get(choice)
  const panel=make('section','','match-panel')
  const info=make('div','','match-info')
  info.append(make('div',remaining.length?'Noch '+remaining.length+' von '+common.length:'Zurückgestellt','overline'),
    make('h2',item.title),make('p',[item.year,item.runtime&&item.runtime+' Min.',item.genres?.slice(0,3).join(' · ')].filter(Boolean).join(' · ')))
  if(item.description) info.append(make('p',item.description,'match-description'))
  const buttons=make('div','','actions')
  ctx.vote=async vote=>{
    if(!isCurrentParty(ctx) || !ctx.vote || ctx.voting || !['yes','no','later'].includes(vote) || (ctx.revisit && vote==='later')) return
    ctx.voting=true
    for (const b of buttons.children) b.disabled=true
    try { await partyCommand(ctx,'vote',{id:choice,vote}) }
    finally { ctx.voting=false;for(const b of buttons.children) b.disabled=false }
  }
  for (const [key,text] of [['no','← Nein'],['later','↓ Später'],['yes','Ja →']]) {
    if (ctx.revisit && key==='later') continue
    buttons.append(action(text,()=>ctx.vote?.(key),'match-'+key+(key==='yes'?' primary':'')))
  }
  info.append(buttons,make('p','Nur gemeinsame Ja-Stimmen werden sichtbar.','shelf-note'))
  panel.append(art(item),info)
  body.append(panel)
  let start
  panel.addEventListener('pointerdown',e=>{if(!e.target.closest('button'))start={x:e.clientX,y:e.clientY}})
  panel.addEventListener('pointerup',e=>{
    if (!start) return
    const dx=e.clientX-start.x,dy=e.clientY-start.y
    start=null
    if(Math.max(Math.abs(dx),Math.abs(dy))>60) void ctx.vote?.(Math.abs(dx)>Math.abs(dy)?dx>0?'yes':'no':'later')
  })
}
function setupParty() {
  document.querySelector('#together').addEventListener('click',()=>void showTogether())
  const receive=async()=>{
    const epoch=inviteEpoch
    const value=await request('community-code')
    if (!value || epoch!==inviteEpoch) return
    invitation=value
    if (!active && !settings.open && !linkDialog.open) await showTogether(value)
    else document.querySelector('#together').classList.add('has-invite')
  }
  status(message=>{
    if (message.type==='clear-invitation') {clearInvitation();return}
    if (message.type==='invitation') {void receive();return}
    if (!party) return
    if(message.type==='community') {
      party.sourceFailed=message.sourceFailed
      renderParty(party,message.room)
    }
    if(message.type==='community-error' && party.ready) {
      party.report.textContent=message.issue
      if(!message.online) {
        party.lost=true
        party.live.textContent='Getrennt'
        party.live.classList.add('disconnected')
      }
    }
  })
  document.addEventListener('keydown',event=>{
    if (!party?.vote || party.mode!=='match' || settings.open || linkDialog.open || event.repeat ||
        event.metaKey || event.ctrlKey || event.altKey || event.target.closest('input,select,textarea')) return
    const value={ArrowLeft:'no',ArrowRight:'yes',ArrowDown:'later',n:'no',j:'yes',s:'later'}[event.key]
    if (value) {event.preventDefault();void party.vote(value)}
  })
  void receive()
}
