// Opt-in live interoperability test. Run in two separate networks, each with a
// short-lived account and its own copy of a numbered H.264 video (MP4 and HLS). No refresh tokens
// or privileged keys. Only timing and playback measurements leave the runner.
// With no QA session, the workflow covers the 0.5.4 to 0.5.5
// upgrade, data retention and player checks without opening a room.
const {app,webContents}=require('electron')
const {setTimeout:pause}=require('node:timers/promises')
const path=require('node:path')
const fs=require('node:fs')
const assert=require('node:assert/strict')
const root=process.env.KT_PACKAGE || path.resolve('app')
const folder=app.commandLine.getSwitchValue('user-data-dir')
const output=process.env.QA_RESULT
const host=!!process.env.QA_INVITE_PATH
const auth=JSON.parse(process.env.KINOTIX_QA_SESSION)
delete process.env.KINOTIX_QA_SESSION
assert(auth.access && output && path.isAbsolute(folder) && path.basename(folder).startsWith('kt-pair-'))
assert(!fs.existsSync(path.join(folder,'account.json')) && !fs.existsSync(path.join(folder,'medien.json')))
fs.mkdirSync(folder,{recursive:true})
app.setPath('userData',folder)
app.setPath('sessionData',folder)
app.dock?.hide()
const media=require(path.join(root,'media.cjs')).openMedia(folder)
const short=process.env.QA_SHORT==='1'
const series=auth.scenario==='series'
const multi=auth.scenario==='multi'
const replay=series && auth.replay===true
let titleRecord, writes=0, offlineStats=false, withheld=0, sentStats=0
// The same test account can subsequently read the handoff on a third,
// freshly started client. The two players use separate temporary accounts.
const seriesName='KinoTix Serienprobe '+String(auth.round || '')
const title='KinoTix Netzwerktest'
let release,waiting=false,reported=0
const gate=new Promise(resolve=>{release=resolve})
const primary=path.join(folder,'removable.mp4')
const drive=path.join(folder,'spare.mp4')
if(multi) {
  // Every client uses its own synthetic video. This known record exercises
  // identity lookup across five different local catalogs, not actual media.
  fs.copyFileSync(path.join(__dirname,'clock-24.mp4'),drive,fs.constants.COPYFILE_EXCL)
  titleRecord=media.addFile(drive,{imdb:'tt0304141',year:2004,title:'Harry Potter und der Gefangene von Askaban'})
} else if(series) {
  assert(/^[a-zA-Z0-9]{6}$/.test(auth.round))
  const list=path.join(folder,'input.json')
  fs.writeFileSync(list,'{}',{flag:'wx'})
  const episodes=[1,2].map(episode=>{
    const file=(host?'left-':replay?'check-':'right-')+episode+'.mp4'
    fs.copyFileSync(path.join(__dirname,'clock-24.mp4'),path.join(folder,file),fs.constants.COPYFILE_EXCL)
    const source=(name,edition)=>({name,variants:[{file,height:360,language:'de',edition}]})
    // Identical length and timecode. Only the edition differs. A comparison
    // of duration alone must not let the first Windows source pass.
    const sources=[source('Vorführung','Kino')]
    if(episode===1 && !host && !replay) sources.unshift(source('Alternative','Verlängert'))
    return {season:1,episode,sources}
  })
  titleRecord=media.addList(list,{id:'clock-'+auth.round+(host?'-left':replay?'-check':'-right'),
    title:seriesName,year:2026,episodes,genres:['Drama']})
} else if (!host) {
  const list=path.join(folder,'spare.json')
  fs.writeFileSync(list,'{}',{flag:'wx'})
  fs.copyFileSync(path.join(__dirname,'clock-24.mp4'),drive,fs.constants.COPYFILE_EXCL)
  const other=media.addList(list,{id:'spare',title,sources:[{name:'Reserve',file:'spare.mp4'}]})
  fs.renameSync(drive,drive+'.gone')
  fs.copyFileSync(path.join(__dirname,'clock-24.mp4'),primary,fs.constants.COPYFILE_EXCL)
  const original=media.addFile(primary,{title})
  assert.notEqual(other.url,original.url)
  assert.equal(media.all()[0].url,original.url)
} else {
  const list=path.join(folder,'input.json')
  fs.writeFileSync(list,'{}',{flag:'wx'})
  fs.copyFileSync(path.join(__dirname,'clock-24.mp4'),path.join(folder,'fallback.mp4'))
  media.addList(list,{id:'clock',title,sources:[
    {name:'Testrunde',variants:[{url:'https://demo.invalid/clock.m3u8',height:0}]},
    {name:'Ersatzquelle',variants:[{file:'fallback.mp4',height:0}]}
  ]})
  // HLS.js fetches real MPEG-TS segments. The host supplies its own
  // local bytes via the player transport and withholds the fifth segment.
  // Keep the entire fixture in one file and split it by playlist offsets.
  const chunks=new Map()
  const transport=fs.readFileSync(path.join(__dirname,'clock-hls.mpegts'))
  const template=fs.readFileSync(path.join(__dirname,'clock-hls.m3u8'),'utf8').replaceAll('\r\n','\n')
  const manifest=template.replace(/#EXT-X-BYTERANGE:(\d+)@(\d+)\nclock-hls[.]mpegts/g,(_,length,offset)=>{
    const segment='clock'+chunks.size+'.ts'
    const bytes=transport.subarray(+offset,(+offset)+(+length))
    assert.equal(bytes.length,+length)
    chunks.set(segment,bytes)
    return segment
  })
  assert.equal(chunks.size,330)
  chunks.set('clock.m3u8',Buffer.from(manifest))
  app.whenReady().then(()=>{
    const service=require('electron').session.fromPartition('kino-public-player')
    service.protocol.handle('https',async req=>{
      const u=new URL(req.url)
      assert.equal(u.hostname,'demo.invalid')
      const name=path.basename(u.pathname)
      if(!/^clock(?:[0-9]+[.]ts|[.]m3u8)$/.test(name))return new Response(null,{status:404})
      const data=chunks.get(name)
      if(!data)return new Response(null,{status:404})
      const type=name.endsWith('ts')?'video/mp2t':'application/vnd.apple.mpegurl'
      if(/^clock[0-9]+[.]ts$/.test(name) && +name.slice(5,-3)>=4){
        waiting=true
        await gate
      }
      return new Response(data,{status:200,headers:{'Content-Type':type,'Access-Control-Allow-Origin':'*','Cache-Control':'no-store','Content-Length':String(data.length)}})
    })
  })
}
let extended=false
const account=require(path.join(root,'account-sync.cjs')),real=account.createAccountSync
const samples=[]
let win,drop=false
let stage='startup'
account.createAccountSync=options=>{
  // The account was authenticated out-of-band. Use the normal user lookup,
  // account binding, sync, player/RPC code and regular TLS for all requests.
  const instance=real({...options,authorizeBrowser:async()=>({}),
    safeStorage:{isAsyncEncryptionAvailable:async()=>true,encryptStringAsync:async()=>Buffer.alloc(0)},
    fetcher:async(url,params)=>{
      if(url.endsWith('/auth/v1/token?grant_type=pkce')) return Response.json({access_token:auth.access,refresh_token:'',expires_in:1600})
      if(series && /kinotix_(?:profile|room)/.test(url)) {
        assert(!params.body.includes('Serienprobe') && !params.body.includes('Vorführung') &&
          !params.body.includes('Verlängert') && !params.body.includes('.mp4') && !params.body.includes('file:'))
        if(url.includes('kinotix_profile')) {
          const events=JSON.parse(params.body).p?.events
          if(offlineStats){withheld+=events?.length||0;throw Error('Profile sync currently offline')}
          sentStats+=events?.length||0
        }
      }
      if(url.includes('kinotix_room')){
        assert(!params.body.includes('spare.mp4') && !params.body.includes('Reserve') && !params.body.includes('file:'))
        assert(!params.body.includes('demo.invalid') && !params.body.includes('clock-24') && !params.body.includes('Testrunde') && !params.body.includes('fallback.mp4') && !params.body.includes('Ersatzquelle') && !params.body.includes('removable.mp4'))
        const msg=JSON.parse(params.body).p
        if(msg.op==='buffer'){reported++;console.log('PASS sent',msg.op,msg.buffering,Math.round(msg.position*10)/10)}
      }
      if(url.includes('kinotix_room') && drop) throw Error('Simulated offline')
      return fetch(url,params)
    }})
  return {...instance,record:(...args)=>{writes++;return instance.record(...args)},start:()=>instance.signIn()}
}
require(path.join(root,'segments.js')).markerService=()=>async()=>[]
app.on('web-contents-created',(_,c)=>c.setAudioMuted(true))
app.on('browser-window-created',(_,w)=>{win=w;w.webContents.setBackgroundThrottling(false);win.hide()})
require(path.join(root,'main.cjs'))
const ui=code=>win.webContents.executeJavaScript(code)
const view=()=>webContents.getAllWebContents().find(w=>w.getURL().includes('/media.html#'))
const video=code=>view()?.executeJavaScript(code)
async function until(test,description,limit=26000) {
  stage=description
  const stop=Date.now()+limit
  while(!await test()){
    if(Date.now()>stop) throw Error('timeout')
    await pause(115)
  }
  console.log('PASS',stage)
}
const room=(code,name,limit)=>until(()=>ui('!!party?.s && ('+code+')'),name,limit)
async function record() {
  let prev=0
  while(!finished) {
    try {
      const current=await ui('party?.s && [party.s.rev,party.s.at,party.s.playing,party.lost||false,window.testDelta || 0,party.s.started]')
      if(current?.[5] && view()) {
        const sample=await video(`(()=>{const v=document.querySelector('video')
          if(!v)return null
          const begin=Date.now(),pos=v.currentTime
          let pic=null
          if(v.readyState>=2 && v.videoWidth===640) {
            const canvas=window.measureCanvas ||= document.createElement('canvas')
            if(canvas.width!==640){canvas.width=640;canvas.height=1}
            const x=canvas.getContext('2d',{willReadFrequently:true})
            x.drawImage(v,0,25,640,1,0,0,640,1)
            const row=x.getImageData(0,0,640,1).data
            if(row[585*4]>200 && row[625*4]<55) {
              pic=0
              for(let i=0;i<14;i++) if(row[(25+i*40)*4]>127) pic|=1<<i
            }
          }
          return [(begin+Date.now())/2,pos,v.paused,v.seeking,v.readyState,v.getVideoPlaybackQuality().totalVideoFrames,v.playbackRate,pic]})()`)
        if(sample) {
          const [rev,at,playing,lost,delta]=current
          const [ms,pos,paused,seeking,ready,frames,rate,pic]=sample
          samples.push({rev,at,playing,lost,delta,ms,pos,paused,seeking,ready,frames,rate,pic})
          if (ms-prev>=(extended?10000:1000)){persist();prev=ms}
        }
      }
    } catch {}
    await pause(extended?255:115)
  }
}
function persist() {fs.writeFileSync(output,JSON.stringify({platform:process.platform,samples}),{mode:0o600})}
let finished=false
async function test(){
  await until(()=>win && win.webContents.getURL().includes('index.html') && !win.webContents.isLoadingMainFrame(),'window')
  await ui("document.querySelector('#startup-intro button')?.click();status(m=>{if(m.type==='community')window.testDelta=m.delta});true")
  await until(()=>ui("request('experience').then(r=>r.linked)"),'account')
  await pause(350)
  if(multi)return await require('./room-group.cjs')({
    auth,short,host,ui,video,until,room,record,persist,samples,writes:()=>writes,finish:()=>{finished=true}
  })
  if(series)return await require('./room-episodes.cjs')({
    folder,app,auth,win,short,host,replay,ui,view,video,until,room,record,persist,samples,seriesName,titleRecord,
    drop:x=>{drop=x}, statsDown:x=>{offlineStats=x}, counts:()=>({writes,withheld,sentStats}),
    finish:()=>{finished=true}
  })
  if(host) {
    await ui("showTogether().then(()=>document.querySelector('.match-start').click())")
    await room("party.s.code && party.s.mode==='match'",'private film selection')
    fs.writeFileSync(process.env.QA_INVITE_PATH,await ui('party.s.code'),{flag:'wx',mode:0o600})
  } else {
    assert(/^[0-9A-F]{12}$/.test(auth.code))
    await ui("showTogether("+JSON.stringify('kinotix://join/'+auth.code)+")")
    await ui("document.querySelector('#room-join').requestSubmit()")
  }
  await room("party.s.members.length===2 && party.s.items.length===1 && !!document.querySelector('.match-yes')",
    'one common film',host?1200000:35000)
  const key=k=>ui("document.body.dispatchEvent(new KeyboardEvent('keydown',{bubbles:true,key:"+JSON.stringify(k)+"}))")
  if(host) {
    await key('ArrowRight')
    await room("Object.values(party.s.votes).join()==='yes' && !party.s.matches.length",'one hidden yes')
  } else {
    await key('ArrowDown')
    await room("Object.values(party.s.votes).join()==='later' && !party.s.matches.length",'private later')
    await ui("document.querySelector('#home-tab').click()")
    await pause(420)
    await ui("document.querySelector('#together').click()")
    await until(()=>ui("!!document.querySelector('.room-resume')"),'selection available')
    await ui("document.querySelector('.room-resume').click()")
    await room("Object.values(party.s.votes).join()==='later' && !party.s.matches.length",'private selection retained')
    await pause(2000)
    assert(await ui("Object.values(party.s.votes).join()==='later' && !party.s.matches.length"))
    await ui("document.querySelector('.match-body .night-panel button.primary').click()")
    await until(()=>ui("!!document.querySelector('.match-yes')"),'revisit')
    // Unplug the synthetic drive twice. Neither a positive vote nor the
    // opening of a shared match should pass until the file returns.
    fs.renameSync(primary,primary+'.gone')
    await key('ArrowRight')
    await until(()=>ui("party.report.textContent.includes('Keine passende Quelle') && !party.voting"),'missing source rejected on vote')
    assert(await ui("Object.values(party.s.votes).join()==='later' && !party.s.matches.length"))
    fs.renameSync(drive+'.gone',drive)
    await key('ArrowRight')
  }
  await room("party.s.matches.length===1 && !!document.querySelector('.match-watch')",'mutual match')
  if (host) {
    // Let the guest attempt to open the hit with both copies absent.
    // The host then starts the match using a different catalog.
    await pause(5600)
    await ui("document.querySelector('.match-watch').click()")
  } else {
    await pause(2100)
    fs.renameSync(drive,drive+'.gone')
    await ui("document.querySelector('.match-watch').click()")
    await until(()=>ui("party.report.textContent.includes('Keine passende Quelle') && !party.checkingChoice"),'missing source rejected before Together')
    assert(await ui("party.s.mode==='match' && party.s.matches.length===1"))
    // The movie was replaced with a file of exactly the same duration that
    // contains no picture. The existence check alone cannot catch this.
    fs.copyFileSync(path.join(__dirname,'clock-audio.mp4'),drive,fs.constants.COPYFILE_EXCL)
    assert(!fs.existsSync(primary))
    console.log('PASS only the second library item is mounted')
  }
  await room("party.s.mode==='watch'",'selected film opened for both')
  await room("!party.s.started && party.s.members.some(m=>!m.host && !m.ready && m.reason==='missing')",
    'member without a picture is not ready')
  if(host) {
    assert(await ui("document.querySelector('.room-start').disabled"))
    console.log('PASS audio-only file blocked group start')
  } else {
    await until(()=>ui("!!document.querySelector('.room-retry')"),'retry available')
    assert(await video("video.duration>=659.99 && video.duration<660.1 && video.readyState>=2 && !video.videoWidth && !video.videoHeight"))
    assert.equal(writes,0)
    await pause(3250)
    // Simulate a repaired drive without closing the in-app player. Some
    // platforms need the decoder's OS file handle released first.
    try {fs.renameSync(drive,drive+'.audio')} catch(error) {
      if(!['EBUSY','EACCES','EPERM'].includes(error.code)) throw error
      await video("video.removeAttribute('src');video.load();true")
      await pause(500)
      fs.renameSync(drive,drive+'.audio')
    }
    fs.renameSync(drive+'.gone',drive)
    await ui("document.querySelector('.room-retry').click()")
  }
  await room('party.s.members.filter(m=>m.online && m.ready).length===2','both sources ready',host?1200000:35000)
  if(host) {
    await pause(6400)
  } else {
    assert(await video("video.currentSrc.endsWith('/spare.mp4')"))
    await ui("document.querySelector('#home-tab').click()")
    await pause(440)
    await ui("document.querySelector('#together').click()")
    await until(()=>ui("!!document.querySelector('.room-resume')"),'return to saved lobby')
    await ui("document.querySelector('.room-resume').click()")
    await room("party.s.mode==='watch' && party.s.members.some(m=>m.me && m.ready)",'second copy confirmed again')
    assert(await video("video.currentSrc.endsWith('/spare.mp4')"))
    assert(!fs.existsSync(primary))
    console.log('PASS remote match start, repair and rejoin use the available duplicate')
  }
  await room('party.s.members.filter(m=>m.online && m.ready).length===2','both ready after lobby rejoin')
  assert.equal(writes,0)
  assert(await video('video.videoWidth===640 && video.videoHeight===360'))
  const ticker=record()
  if(host) await ui("document.querySelector('.room-start').click()")
  await room('party.s.started && party.s.playing','started')
  await until(()=>video("!!state.together?.count"),'countdown',3600)
  await until(()=>video("video.currentTime>4 && !video.paused"),'first samples')
  if(host) {
    await until(()=>waiting,'held HLS segment')
    await until(()=>video('video.currentTime>7.5 && !video.paused'),'played to segment boundary')
    const before=view()
    const started=Date.now()
    await room("party.s.members.some(m=>m.me && m.buffering) && !party.s.playing",'host reported missing segment')
    await until(()=>video('video.paused'),'host paused for missing segment')
    const gap=Math.abs(await ui("party.s.position")-await video("video.currentTime"))
    console.log("PASS pause difference in milliseconds",Math.round(gap*1000))
    assert(gap<.15)
    await until(()=>view() && view()!==before,'replacement player',30000)
    await until(()=>video('video.readyState>=2 && source.value==="1" && video.currentTime>7.2'),'loaded alternate source')
    console.log("PASS fallback in milliseconds",Date.now()-started)
    await until(()=>video("state.ready && getComputedStyle(video).visibility==='visible' && video.currentTime>7.5"),'alternate source positioned before display')
    release()
  } else {
    await room("party.s.members.some(m=>m.buffering) && !party.s.playing",'guest sees host buffering',18000)
    await until(()=>video('video.paused'),'guest paused for host')
  }
  await room('party.s.playing && !party.s.members.some(m=>m.buffering)','play after source recovery',30000)
  await until(()=>video('video.currentTime>17 && !video.paused'),'position after buffer')
  if(host) assert.equal(reported,1)
  if(!host) await ui("runVideo('toggle')")
  await room('!party.s.playing','guest pause')
  await until(()=>video('video.paused'),'confirmed local pause')
  await pause(2700)
  if(host) await ui("runVideo('seek',25)")
  await room('!party.s.playing && Math.abs(party.s.position-25)<.3','host seek')
  await until(()=>video('video.paused && Math.abs(video.currentTime-25)<.3'),'sought while paused')
  await pause(2100)
  if(!host)await ui("runVideo('toggle')")
  await room('party.s.playing','guest resume')
  await until(()=>video('video.currentTime>35 && !video.paused'),'steady playback')
  if(host) {
    await ui("document.querySelector('.room-lock input').click()")
    await room('party.s.locked','locked')
    await pause(2500)
    await ui("runVideo('seek',3)")
  } else {
    await room('party.s.locked','locked')
    assert.equal(await ui("runVideo('seek',5)"),false)
    console.log('PASS denied control')
    drop=true
    await room('party.lost','detected network loss')
    await pause(3350)
    drop=false
  }
  await room('!party.lost && party.s.position===3 && party.s.playing','rejoined after seek')
  await until(()=>video('video.currentTime<16 && !video.paused'),'position recovered')
  // Keep a sufficiently long common window after the reconnect for the
  // independent clocks, even when the guest is in exponential backoff.
  if(short) await pause(host?12800:10000)
  else {
    extended=true
    await until(()=>video("video.currentTime>616 && !video.paused"),'ten minutes of playback',720000)
  }
  finished=true
  await ticker
  assert(samples.length>100 && samples.at(-1).frames>130)
  persist()
  const pictures=samples.filter(s=>Number.isInteger(s.pic))
  assert(pictures.length>samples.length*0.95)
  assert(pictures.at(-1).pic>(short?240:14700))
  console.log('PASS',pictures.length,'decoded picture labels, last label',pictures.at(-1).pic)
  if(host) {
    await pause(1300)
    await ui("document.querySelector('.room-leave').click()")
  } else {
    await room('party.s.host','host handoff')
    await ui("document.querySelector('.room-leave').click()")
  }
  await until(()=>ui("!!document.querySelector('#room-join')"),'exit')
  console.log('PASS',process.platform,'paired samples',samples.length,'frames',samples.at(-1).frames)
}
test().then(()=>app.quit()).catch(e=>{
  if(host || process.env.QA_LOCAL_LOG) console.error('Local error',e.message.replace(/[0-9a-z._-]{12,}/gi,'…').slice(0,130))
  console.error('Live check failed at',stage)
  finished=true
  persist()
  app.exit(1)
})
