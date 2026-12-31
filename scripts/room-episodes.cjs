// An opt-in cross-network test for catalogue-independent identity, playback
// of two different episodes and the offline statistics queue. Run with the
// existing packed-app harness. Synthetic data only, no privileged credentials.
const fs=require('node:fs')
const assert=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')

module.exports=async function runSeries({auth,short,host,replay,ui,video,until,room,
  record,persist,samples,seriesName,titleRecord,drop,statsDown,counts,finish}) {
  const request=(op,data={})=>ui('request('+JSON.stringify(op)+','+JSON.stringify(data)+')')
  const sync=()=>request('experience-sync')
  const total=()=>request('experience-wrapped')
  const click=selector=>ui('document.querySelector('+JSON.stringify(selector)+').click()')
  const join=async code=>{
    assert(/^[0-9A-F]{12}$/.test(code))
    await ui("showTogether("+JSON.stringify('kinotix://join/'+code)+")")
    await ui("document.querySelector('#room-join').requestSubmit()")
  }
  const planCheck=async plan=>{
    assert.equal(plan.minutes,360)
    assert.equal(plan.budget,15000000000)
    assert.deepEqual(plan.items.map(x=>[x.title===seriesName,x.season,x.episode,x.quality,x.state]),
      [[true,1,1,360,'local'],[true,1,2,360,'local']])
    assert.equal(plan.needed,0)
    assert(plan.seconds>=1320 && plan.seconds<1322)
    const result=await request('travel-check',{token:plan.token})
    assert(result.ready && result.list.length===2 && result.list.every(x=>x.ready))
    console.log('PASS two locally decoded episodes in the travel plan, seconds',result.seconds)
  }
  const order=['taste','lists','continue','new','catalog']
  const hidden=['new','catalog']
  await sync()
  if(replay) {
    // This signed-in profile has never existed on this client.
    const loaded=await sync()
    assert.deepEqual(loaded.home.order,order)
    assert.deepEqual(loaded.home.hidden,hidden)
    const plan=await request('travel-prepare',{fromAccount:true})
    await planCheck(plan)
    const before=await total()
    assert.equal(before.seconds,auth.elapsed)
    assert.equal(before.episodes,auth.episodes)
    assert.equal(before.movies,auth.movies)
    assert.equal(counts().sentStats,0)
    await sync()
    const after=await total()
    assert.equal(after.seconds,before.seconds)
    assert.equal(after.episodes,before.episodes)
    console.log('PASS handoff with new local IDs, same home order and Wrapped totals')
    return
  }
  const initial=await total()
  console.log('PASS initial profile totals',initial.seconds,initial.episodes,initial.movies)
  if(host) {
    await ui('showTogether()')
    await until(()=>ui("!!document.querySelector('.picker-item')"),'series selector')
    await ui("[...document.querySelectorAll('.picker-item')].find(n=>n.textContent.includes("+JSON.stringify(seriesName)+")).click()")
    await until(()=>ui("!!document.querySelector('.hero .party-cta')"),'series detail')
    await click('.hero .party-cta')
    await room("party.s.code && party.s.media.episode===1 && party.s.members.some(m=>m.me && m.ready)",'first episode open')
    auth.code=await ui('party.s.code')
    fs.writeFileSync(process.env.QA_INVITE_PATH,auth.code,{flag:'wx',mode:0o600})
  } else {
    await request('experience-save',{home:{order,hidden}})
    const plan=await request('travel-prepare',{minutes:360,bytes:15000000000,height:360,chosen:[titleRecord.url]})
    await planCheck(plan)
    assert(await request('travel-share',{token:plan.token}))
    const stored=await sync()
    assert.deepEqual(stored.home.order,order)
    assert.deepEqual(stored.home.hidden,hidden)
    assert.equal(stored.trip.items.length,2)
    console.log('PASS signed-in second profile saved a trip and home order',process.platform)
    await join(auth.code)
  }
  await room("party.s.members.length===2 && party.s.members.some(m=>!m.ready && m.reason==='version')",
    'edition mismatch with equal duration',host?1200000:35000)
  if(host) {
    assert(await ui("document.querySelector('.room-start').disabled"))
    const mine=await sync()
    const foreign=require(require('node:path').join(process.env.KT_PACKAGE,'discovery.cjs')).ids(titleRecord,titleRecord.episodes[0]).id
    assert(!mine.trip?.items?.some(item=>item.id===foreign))
    console.log('PASS wrong cut blocked and the other account trip is private')
  } else {
    await pause(3200)
    await video("source.value='1';source.dispatchEvent(new Event('change'));true")
  }
  const ready="party.s.members.length===2 && party.s.members.every(m=>m.online && m.ready && !m.buffering)"
  await room(ready,'matched edition after source change')
  const ticker=record()
  async function countdown(starts,ep) {
    if(starts){
      await until(()=>ui("document.querySelector('.room-start')?.disabled===false"),'start enabled')
      await click('.room-start')
    }
    await room("party.s.started && party.s.playing && party.s.media.episode==="+ep,'playing episode '+ep)
    await until(()=>video('!!state.together?.count'),'observed countdown '+ep,3800)
    if(ep===1){
      assert.equal(counts().writes,0)
      assert.equal((await total()).seconds,initial.seconds)
      console.log('PASS protected progress and Wrapped before playback')
    }
    await until(()=>video('!video.paused && video.currentTime>1.5 && video.currentTime<5'),'decoded start '+ep)
  }
  await countdown(host,1)
  await until(()=>video('!video.paused && video.currentTime>8'),'episode one playback')
  if(host) {
    await click('.room-leave')
    await until(()=>ui("!!document.querySelector('#room-join')"),'former host left')
    await pause(5200)
    await join(auth.code)
  } else {
    await room("party.s.host && party.s.members.length===1 && party.s.playing",'second player became host during playback')
    await ui("document.querySelector('.room-lock input').click()")
    await room('party.s.locked','new host locked')
  }
  await room(ready+' && party.s.locked && party.s.started && party.s.playing','late reentry in locked first episode')
  await until(()=>video('video.currentTime>13 && !video.paused'),'late reentry caught up')
  if(host) {
    assert.equal(await ui("runVideo('seek',1)"),false)
    console.log('PASS former host cannot control locked playback')
  }
  await until(()=>video('video.currentTime>20 && !video.paused'),'first episode stable')
  if(!host) {
    await video("document.getElementById('next').click()")
  }
  await room('party.s.media.season===1 && party.s.media.episode===2 && !party.s.started','second episode returns to lobby')
  await room(ready,'both verified second episode')
  await countdown(!host,2)
  await until(()=>video('video.currentTime>7 && !video.paused'),'second episode playing')
  if(!host) {
    await ui("runVideo('toggle')")
  }
  await room('party.s.started && !party.s.playing','pause from new host')
  await until(()=>video('video.paused'),'paused locally')
  await pause(3000)
  if(!host) await ui("runVideo('seek',42)")
  await room('!party.s.playing && party.s.position===42','seek in pause')
  await until(()=>video('video.paused && Math.abs(video.currentTime-42)<.2'),'paused on assigned picture')
  await pause(3000)
  if(!host) await ui("runVideo('toggle')")
  await room('party.s.playing && party.s.position===42','play without resetting seek')
  await until(()=>video('video.currentTime>47 && !video.paused'),'position after pause')
  if(host) {
    drop(true)
    await room('party.lost','guest connection unavailable')
    await pause(3400)
    drop(false)
  } else {
    await pause(2300)
    await ui("runVideo('seek',15)")
  }
  await room('!party.lost && party.s.position===15 && party.s.playing','rejoined after a jump by new host')
  await until(()=>video('!video.paused && video.currentTime>18 && video.currentTime<30'),'recovered video')
  if(!host) statsDown(true)
  const threshold=short?28:224
  await until(()=>video('!video.paused && video.currentTime>'+threshold),'continuous second episode',260000)
  // Both independent video clocks must cross the observation threshold.
  // Leave time for the previous player poll before the host issues pause.
  if(!host) {
    await pause(1800)
    await ui("runVideo('toggle')")
  }
  await room('!party.s.playing && party.s.position>='+threshold,'final paused state')
  await until(()=>video('video.paused'),'both paused at end')
  await pause(2600)
  finish()
  await ticker
  persist()
  assert(samples.length>100)
  assert(samples.filter(s=>Number.isInteger(s.pic)).length>.95*samples.length)
  assert(samples.at(-1).frames>130)
  if(!host) {
    await request('experience-sync').then(()=>{throw Error('offline sync succeeded')},()=>{})
    assert(counts().withheld>0)
    const old=counts().sentStats
    const before=await total()
    statsDown(false)
    await sync()
    await sync()
    const after=await total()
    assert(after.seconds>initial.seconds+threshold-20)
    assert(after.seconds<initial.seconds+threshold+57)
    assert(after.episodes===initial.episodes+2)
    assert.equal(after.seconds,before.seconds)
    assert(counts().sentStats>old)
    console.log('PASS deferred and resynchronized offline events',counts().sentStats-old)
    console.log('PASS private profile totals',after.seconds,after.episodes,after.movies)
    await click('.room-leave')
  } else {
    await room('party.s.host && party.s.members.length===1','Mac received host role back')
    await click('.room-leave')
  }
  await until(()=>ui("!!document.querySelector('#room-join')"),'exit')
  console.log('PASS',process.platform,'paired samples',samples.length,'frames',samples.at(-1).frames)
}
