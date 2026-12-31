const {Client,code}=require('./kino-room.js')
const {ids,sha,matchesMedia}=require('./discovery.cjs')
const {norm,correction,target}=require('./kino-core.js')
const {track}=require('./playback-plan.cjs')
const qrCode=require('./vendor/qr.cjs')

const mediaKey=ref=>ref && [ref.id,ref.alias,ref.season,ref.episode].join(':')
const me=s=>s?.members.find(row=>row.me)
const inviteText=value=>code(value)?'kinotix://join/'+code(value):''
function invitation(value) {
  const link=inviteText(value)
  if (!link) return null
  const qr=qrCode(0,'M')
  qr.addData(link)
  qr.make()
  return {link,image:qr.createDataURL(5,20)}
}
function desktopRoom({cloud,discover,notify,remember,player,control,update,command}) {
  let selection=new Map(), preferred, live=true, lastStatus='', clock=0, preparing, generation=0
  const requireAccount=()=>{ if (!live || !cloud()) throw Error('Für Together brauchst du dein angemeldetes Hauptprofil.') }
  const session=()=>generation
  function verify(epoch,room) {
    requireAccount()
    if (generation!==epoch || room && state()?.room!==room) throw Error('Der Raum ist nicht mehr geöffnet.')
  }
  const client=new Client({
    rpc:p=>{requireAccount();return cloud().experience('room',p)},
    onState(s) {
      if (!live) return
      remember(s.room)
      clock=Date.now()
      const current=player?.()
      notify({type:'community',room:s,online:true,delta:client.offset,
        sourceFailed:Boolean(current?.failed && isCurrent(current))})
    },
    onError(e) {
      if (!live) return
      if (e.code==='denied'||e.code==='expired') remember(null)
      notify({type:'community-error',issue:e.message,code:e.code,online:client.online})
    },
  })
  const state=()=>client.state
  const isCurrent=info=>live && state()?.mode==='watch' && info?.request?.together &&
    info.request.room===state().room && info.request.together===mediaKey(state().media)
  // Neither decoding the first frame nor opening an already started room
  // may overwrite personal progress. Wait for the acknowledged position.
  const readyMember=info=>isCurrent(info) && info.roomChecked && !info.declined &&
    me(state())?.ready && client.online && Date.now()-clock<5000
  function canRecord(info,v) {
    if (!info?.request?.together) return true
    if (!readyMember(info) || !state().started || !v || v.seeking || v.error || v.readyState<2) return false
    const c=correction(state(),client.now(),v.time)
    if (c.countdown || c.seek && !(v.ended && c.position>=v.duration-.5)) return false
    if (!info.inSync && (v.time<1 || c.play && v.paused && !v.ended)) return false
    info.inSync=true
    return true
  }
  const rejected=info=>isCurrent(info) && !me(state())?.ready && me(state())?.reason==='version'
  function preparingSource(details) {
    // Retire the last source's readiness before a replacement in the lobby.
    // An in-flight positive reply is serialized before this update. A running
    // room keeps its own buffering protocol and clock during failover.
    if (!isCurrent({request:details}) || state().started || !(me(state())?.ready || preparing)) return
    void client.send('ready',{ready:false,media:state().media}).catch(()=>{})
  }
  function initialPosition(details) {
    if (!isCurrent({request:details}) || !state().started || !client.online || Date.now()-clock>=5000) return null
    // On a replacement source start directly at the room clock. This is a
    // local decoder hint only. The new source still needs a successful ready.
    return target(state(),client.now())
  }
  const report=message=>{if(live) update({notice:message})}
  async function members(epoch,room) {
    const items=await discover.candidates()
    verify(epoch,room)
    selection=items
    return [...selection.keys()]
  }
  function roomItems() {
    return [...selection].map(([id,item])=>({id,item}))
  }
  async function open(payload) {
    requireAccount()
    suspend()
    const epoch=generation
    let reply
    if (payload.mode==='watch') {
      const title=await discover.hints(payload.item)
      verify(epoch)
      const episode=title.episodes?.find(ep=>ep.season===payload.season && ep.episode===payload.episode)
      if (!episode || !ids(title,episode).id) throw Error('Wähle einen abspielbaren Film oder eine Folge mit eindeutiger Kennung.')
      preferred=title
      reply=await client.open({op:'create',mode:'watch',media:ids(title,episode)})
    } else if(payload.mode==='match') {
      const items=await members(epoch)
      verify(epoch)
      if (!items.length) throw Error('Füge deiner Mediathek einen Film oder einen Katalog hinzu.')
      reply=await client.open({op:'create',mode:'match',items})
    } else {
      reply=await client.open(payload.mode==='resume'?{op:'state',room:payload.room,rejoin:true}:{op:'join',code:payload.code})
      verify(epoch,reply.room)
      if (reply.mode==='match') {
        const items=await members(epoch,reply.room)
        verify(epoch,reply.room)
        reply=await client.send('items',{items})
      }
    }
    verify(epoch,reply.room)
    return {room:reply,items:roomItems(),delta:client.offset}
  }
  async function resolve(request) {
    const s=state()
    const epoch=generation
    if (s?.mode!=='watch') throw Error('Der Raum wurde beendet.')
    const key=mediaKey(s.media)
    const resolved=await discover.select(s.media,request?.item || preferred || selection.get(s.media.id))
    verify(epoch,s.room)
    if (key!==mediaKey(state()?.media)) return null
    if (!resolved) {
      await client.send('ready',{ready:false,media:s.media}).catch(()=>{})
      return null
    }
    preferred=resolved.title
    return {...resolved,key}
  }
  async function ready(info,value=true) {
    if (!isCurrent(info) || preparing===info) return
    const epoch=generation
    const media=state().media
    const source=info.episode.sources[info.selection.source]
    const {edition}=track(info.title,source,source.variants[info.selection.quality])
    preparing=info
    try {
      const reply=await client.send('ready',{media,ready:value,
        ...(value && {duration:info.duration,...edition && {edition:sha(norm(edition))}})})
      if (generation===epoch && isCurrent(info) && info===player()) {
        info.roomChecked=true
        if (me(reply).reason==='version') report('Andere Fassung. Bitte eine zeitlich passende Quelle wählen.')
      }
    } catch (e) {
      info.retryAt=Date.now()+1500
      if(generation===epoch && info===player() && e.code!=='waiting') report(e.message)
    } finally { if (preparing===info) preparing=null }
  }
  async function act(op,payload={}) {
    const epoch=generation,room=state()?.room
    verify(epoch,payload.room)
    if (op==='watch' || op==='vote' && ['yes','no','later'].includes(payload.vote)) {
      const item=selection.get(payload.id)
      const current=()=>item && selection.get(payload.id)===item && state()?.mode==='match' &&
        state()?.items?.includes(payload.id) && (op!=='watch' || state().matches.includes(payload.id))
      if (!current()) throw Error('Der Film ist nicht mehr in der gemeinsamen Auswahl.')
      if (op==='watch' || payload.vote==='yes') {
        const available=await discover.confirmChoice(payload.id,item)
        verify(epoch,room)
        if (!current()) throw Error('Die Auswahl wurde inzwischen geändert. Wähle den Film erneut.')
        if (!available) throw Error('Keine passende Quelle für diesen Film. Prüfe deine Dateien oder aktualisiere die Auswahl.')
        if (op==='watch') preferred=available.title
      }
      return client.send(op,{id:payload.id,...(op==='vote' && {vote:payload.vote})})
    }
    if (op==='lock') return client.send(op,{locked:Boolean(payload.locked)})
    if (op==='start') {
      const info=player()
      if(!readyMember(info) || !info.resumed || info.failed || info.switching)
        throw Error('Warte, bis dein Player die Fassung geprüft hat.')
      return client.send(op,{position:0})
    }
    if (op==='prepare') return resolve(payload)
    if (op==='missing' && mediaKey(state()?.media)===payload.key) return client.send('ready',{media:state().media,ready:false})
    if (op==='items') {
      const items=await members(epoch,room)
      verify(epoch,room)
      const reply=await client.send('items',{items})
      verify(epoch,room)
      return {room:reply,items:roomItems()}
    }
    if (op==='qr') return invitation(state()?.code)
    if (op==='leave') {
      const leaving=++generation
      try { return await client.leave() }
      finally { if(generation===leaving) {remember(null);suspend()} }
    }
    if (op==='ready' && isCurrent(player()) && player().resumed && !player().failed) {
      const info=player()
      info.declined=payload.value===false
      return ready(info,!info.declined)
    }
    throw Error('Die Raumaktion ist noch nicht verfügbar.')
  }
  async function drive(info,action,value) {
    const s=state()
    if (!readyMember(info) || !s.started || (s.locked && !s.host)) {
      report(s?.locked && !s.host?'Nur der Gastgeber steuert.':'Warte auf den gemeinsamen Start.')
      return false
    }
    const current=info.lastObserved?.time || 0
    let position=action==='jump'?current+value:action==='seek'?value:current
    position=Math.max(0,Math.min(info.duration-.1,position))
    const op=action==='toggle'?(s.playing?'pause':'play'):action==='jump'?'seek':action
    if(!['play','pause','seek'].includes(op) || !Number.isFinite(position)) return false
    try {
      await client.send(op,{position})
      return true
    } catch(error) { report(error.message);return false }
  }
  async function next(info,ep) {
    if (!isCurrent(info) || !ep) return false
    try {
      const media={...state().media,season:ep.season,episode:ep.episode}
      await client.send('change',{media})
      return true
    } catch(e) { report(e.message);return false }
  }
  async function tick(info,v,now) {
    if(!info.request.together) return
    if(!isCurrent(info)) {
      if (!v.paused) await control(info.frame,'pause')
      return
    }
    const s=state(),own=me(s)
    if (own?.reason==='recheck') info.roomChecked=false
    if (!info.roomChecked && !info.declined && now>=(info.retryAt||0)) void ready(info)
    const c=correction(s,client.now(),v.time)
    const stale=!client.online || now-clock>5000
    const allow=info.roomChecked && own?.ready && !stale && !info.declined && s.started
    // A seek into a missing segment can keep readyState at HAVE_METADATA
    // indefinitely. Keep the stall timer through that seek and through the
    // group pause. Only data at the current position may clear the report.
    const starved=allow && !v.ended && v.duration-v.time>2 && (v.readyState<3 || v.seeking)
    if(!starved) info.waitingAt=null
    else if(c.play || own.buffering) info.waitingAt??=now
    const waiting=starved && (own.buffering || (info.waitingAt!=null && now-info.waitingAt>=450))
    if (own?.ready && info.roomChecked && !info.bufferPending && !stale && waiting!==own.buffering) {
      info.bufferPending=true
      // Only a valid frame in the currently observed revision can mark
      // where the video ran out. A seek target is not such a frame.
      const report={buffering:waiting,position:v.time}
      if (waiting && !v.seeking && v.readyState>=2 && Number.isFinite(v.time)) report.rev=s.rev
      void client.send('buffer',report)
        .catch(()=>{}).finally(()=>{info.bufferPending=false})
    }
    const status={count:allow?c.countdown:0,locked:s.locked && !s.host,
      text:stale?'Verbindung wird wiederhergestellt …':own?.reason==='version'?'Fassung weicht ab':
        !allow?(own?.ready?'Bereit · Warte auf den Start':'Quelle wird geprüft …'):
        s.members.some(m=>m.buffering && m.online)?'Pufferpause':'Together · '+s.members.filter(m=>m.online).length+' verbunden'}
    const key=JSON.stringify(status)
    if (key!==lastStatus || !info.roomStatus) {
      lastStatus=key; info.roomStatus=true
      update({together:status})
    }
    if (!allow || !c.play) {
      if (!v.paused) await control(info.frame,'pause')
    }
    if (!allow || player()!==info) return
    // While an HLS segment is outstanding, repeatedly seeking forward
    // cancels buffering and hides the stall from the other participants.
    // A new explicit jump to a different part must remain usable.
    const jump=info.observedPosition!=null && s.position!==info.observedPosition && Math.abs(s.position-v.time)>2
    info.observedPosition=s.position
    if(v.seeking && !jump)return
    if ((!starved || jump) && ((c.seek && now-(info.lastCorrection||0)>550 && !v.ended) ||
        (v.ended && c.position<info.duration-.5))) {
      info.lastCorrection=now
      await control(info.frame,'seek',Math.min(info.duration-.05,c.position))
    }
    if (info.rate!==c.rate) {
      info.rate=c.rate
      await control(info.frame,'rate',c.rate)
    }
    if (player()===info && c.play && v.paused && c.position<info.duration-.1 && !v.ended && !info.playPending) {
      // HTMLMediaElement.play() resolves only once frames can be shown.
      // Polling must keep observing the player while that promise is pending.
      info.playPending=true
      void Promise.resolve(control(info.frame,'play')).catch(()=>{}).finally(()=>{info.playPending=false})
    }
  }
  function check(details,title,episode) {
    if (!details.together) return
    if (details.room!==state()?.room || details.together!==mediaKey(state()?.media) || !matchesMedia(title,state()?.media,episode))
      throw Error('Dieser Titel oder diese Folge passt nicht zum Raum.')
  }
  function suspend() {
    generation++
    client.stop()
    preferred=preparing=undefined
    selection=new Map()
  }
  return {state,session,open,act,drive,tick,check,next,ready,suspend,isCurrent,canRecord,rejected,initialPosition,preparingSource,stop(){live=false;suspend()}}
}
module.exports={desktopRoom,invitation,inviteText,mediaKey}
