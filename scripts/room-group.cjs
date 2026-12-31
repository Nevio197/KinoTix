// Same private room, four simultaneous decoders. Host and one guest run
// Electron in two networks, two further seats run native or widget players.
// The optional short run exercises the driver on two desktop clients only.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
module.exports=async function group({auth,short,host,ui,video,until,room,record,persist,samples,writes,finish}){
  const expected=short?2:4
  const playing='party.s.started && party.s.playing'
  const ready='party.s.members.length==='+expected+' && party.s.members.every(m=>m.ready && m.online && !m.buffering)'
  const click=name=>ui('document.querySelector('+JSON.stringify(name)+').click()')
  const action=(name,value)=>ui('runVideo('+JSON.stringify(name)+','+JSON.stringify(value)+')')
  const time=(n,label,timeout=32000)=>until(()=>video('!video.paused && video.currentTime>='+n),label,timeout)
  const marker=key=>{
    if(!host||short)return
    const root=path.dirname(process.env.QA_INVITE_PATH)
    if(!['finish-samsung','finish-ios','finish-firetv','ready-ios'].includes(key))throw Error('unknown stage')
    fs.writeFileSync(path.join(root,key),'1',{flag:'wx',mode:0o600})
  }
  if(host){
    await ui('showTogether()')
    await until(()=>ui("!!document.querySelector('.picker-item')"),'host catalog')
    await ui("[...document.querySelectorAll('.picker-item')].find(n=>n.textContent.includes('Askaban')).click()")
    await until(()=>ui("!!document.querySelector('.hero .party-cta')"),'host title')
    await click('.hero .party-cta')
    await room("party.s.code && party.s.media.id==='tt0304141' && party.s.members.some(m=>m.me && m.ready)",'host movie')
    const code=await ui('party.s.code')
    assert(/^[0-9A-F]{12}$/.test(code))
    fs.writeFileSync(process.env.QA_INVITE_PATH,JSON.stringify({code}),{flag:'wx',mode:0o600})
  } else {
    assert(/^[0-9A-F]{12}$/.test(auth.code))
    await ui('showTogether('+JSON.stringify('kinotix://join/'+auth.code)+')')
    await ui("document.querySelector('#room-join').requestSubmit()")
    await room("party.s.members.some(m=>m.me && m.ready)",'signed-in guest ready')
  }
  await room(ready,'all players ready',short?35000:380000)
  assert.equal(writes(),0)
  assert(await video('video.videoWidth===640 && video.videoHeight===360 && video.duration===660'))
  const ticker=record()
  if(host) {
    await pause(2200)
    await until(()=>ui("document.querySelector('.room-start')?.disabled===false"),'all decoders accepted')
    await click('.room-start')
  }
  await room(playing,'playing')
  await until(()=>video('!!state.together?.count'),'countdown',4000)
  await time(6,'decoded video')
  const hold=async (pos,byHost=true)=>{
    if(host===byHost) await action('toggle')
    await room('!party.s.playing','paused group')
    await until(()=>video('video.paused'),'local pause')
    await pause(short?1700:4200)
    if(pos!=null){
      if(host)await action('seek',pos)
      await room('!party.s.playing && Math.abs(party.s.position-'+pos+')<.2','jumped in pause')
      await until(()=>video('video.paused && Math.abs(video.currentTime-'+pos+')<.2'),'all at jump')
      await pause(short?1850:3700)
    }
    if(host===byHost) await action('toggle')
    await room(playing,'resumed')
    await until(()=>video('!video.paused'),'playing again')
  }
  if(host) await time(10,'first pause target')
  await hold(32)
  if(host){
    await time(short?38:48,'first stable segment')
    await action('seek',80)
  }
  await room('party.s.playing && Math.abs(party.s.position-80)<.2','jumped while playing')
  await time(83,'all after jump')
  if(host) await click('.room-lock input')
  await room('party.s.locked','locked')
  if(!host){
    assert.equal(await action('seek',5),false)
    console.log('PASS guest blocked while locked')
  }
  if(!short){
    await time(109,'end of first group',46000)
    marker('finish-firetv')
    await room('party.s.members.length===3 && party.s.locked','departing guest left',65000)
    marker('ready-ios')
    await room(ready+' && party.s.locked','late fourth client ready',330000)
    await room(playing,'new guest in running film')
    await pause(19500)
  }
  await hold(225)
  await time(short?230:255,'after second pause',65000)
  if(host) await click('.room-lock input')
  await room('!party.s.locked','unlocked')
  if(!host) await pause(2600)
  await hold(null,false)
  await pause(short?3800:19100)
  assert(samples.length>120 && samples.at(-1).frames>180)
  assert(samples.filter(s=>Number.isInteger(s.pic)).length>.95*samples.length)
  finish()
  await ticker
  persist()
  marker('finish-samsung')
  marker('finish-ios')
  if(host) await room('party.s.members.length===2','other guests left',80000)
  else await room('party.s.host','remote guest now host',90000)
  await click('.room-leave')
  await until(()=>ui("!!document.querySelector('#room-join')"),'final departure')
  console.log('PASS',process.platform,'group samples',samples.length,'frames',samples.at(-1).frames)
}
