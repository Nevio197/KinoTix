// Opt-in live interoperability test. Run in two separate networks, each with a
// short-lived account and its own copy of a numbered H.264 file. No refresh tokens
// or privileged keys. Only timing and playback measurements leave the runner.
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
const item=media.addFile(path.join(__dirname,'clock-24.mp4'),{title:'KinoTix Netzwerktest'})
const short=process.env.QA_SHORT==='1'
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
      if(url.includes('kinotix_room') && drop) throw Error('Simulated offline')
      return fetch(url,params)
    }})
  return {...instance,start:()=>instance.signIn()}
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
    await key('ArrowRight')
  }
  await room("party.s.matches.length===1 && !!document.querySelector('.match-watch')",'mutual match')
  if (!host) {
    await pause(2100)
    await ui("document.querySelector('.match-watch').click()")
  }
  await room("party.s.mode==='watch'",'selected film opened for both')
  await room('party.s.members.filter(m=>m.online && m.ready).length===2','both sources ready',host?1200000:35000)
  const ticker=record()
  if(host) await ui("document.querySelector('.room-start').click()")
  await room('party.s.started && party.s.playing','started')
  await until(()=>video("!!state.together?.count"),'countdown',3600)
  await until(()=>video("video.currentTime>4 && !video.paused"),'first samples')
  if(!host) await ui("runVideo('toggle')")
  await room('!party.s.playing','guest pause')
  await until(()=>video('video.paused'),'confirmed local pause')
  await pause(2000)
  if(host) await ui("runVideo('seek',16)")
  await room('!party.s.playing && Math.abs(party.s.position-16)<.3','host seek')
  await until(()=>video('video.paused && Math.abs(video.currentTime-16)<.3'),'sought while paused')
  await pause(1700)
  if(!host)await ui("runVideo('toggle')")
  await room('party.s.playing','guest resume')
  await until(()=>video("video.currentTime>19.5 && !video.paused"),'steady playback')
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
  await until(()=>video('video.currentTime<15 && !video.paused'),'position recovered')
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
  if(host) console.error('Local error',e.message.replace(/[0-9a-z._-]{12,}/gi,'…').slice(0,130))
  console.error('Live check failed at',stage)
  finished=true
  persist()
  app.exit(1)
})
