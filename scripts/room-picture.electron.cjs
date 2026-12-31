// Actual renderer and decoder, isolated in-memory room replies. Generate the
// AAC-only control with ffmpeg -f lavfi -i anullsrc=r=44100:cl=mono -t 31.5
// -vn -c:a aac -b:a 32k -map_metadata -1 -movflags +faststart fixtures/silence.mp4
const {app,webContents}=require('electron')
const assert=require('node:assert/strict')
const {setTimeout:pause}=require('node:timers/promises')
const fs=require('node:fs')
const path=require('node:path')
const root=process.env.KT_PACKAGE || path.resolve('app')
const folder=app.commandLine.getSwitchValue('user-data-dir')
assert(path.isAbsolute(folder) && path.basename(folder).startsWith('room-picture-'))
fs.mkdirSync(folder,{recursive:true})
assert(!fs.existsSync(path.join(folder,'medien.json')) && !fs.existsSync(path.join(folder,'bibliothek.json')))
app.setPath('userData',folder)
app.setPath('sessionData',folder)
app.dock?.hide()
const media=require(path.join(root,'media.cjs')).openMedia(folder)
const list=path.join(folder,'test.json')
fs.writeFileSync(list,'{}',{flag:'wx'})
fs.copyFileSync(path.join(__dirname,'fixtures','silence.mp4'),path.join(folder,'silence.mp4'))
fs.copyFileSync(process.env.QA_VIDEO,path.join(folder,'picture.mp4'))
const audio={name:'Nur Ton',variants:[{file:'silence.mp4',height:720,edition:'Kino'}]}
const picture={name:'Bild',variants:[{file:'picture.mp4',height:720,edition:'Kino'}]}
for(const [id,sources] of [['ton',[audio]],['ersatz',[audio,picture]],['wechsel',[picture,audio]]]){
  media.addList(list,{id,title:id,year:2026,sources})
}
let win,room,me,writes=0
const reports=[]
require(path.join(root,'account-sync.cjs')).createAccountSync=({bind})=>({
  status:()=>({connected:true}),
  start(){bind('picture-test')},async stop(){},remoteProgress(){},record(){writes++},
  async experience(kind,p){
    if(kind==='profile') return {ok:true,home:null,events:[],cursor:0,more:false}
    assert.equal(kind,'room')
    if(p.op==='create'){
      me={me:true,seat:1,host:true,online:true,ready:false,buffering:false,reason:''}
      room={ok:true,room:'test',media:p.media,mode:'watch',locked:false,host:true,code:'ABCDEF123456',
        members:[me,{seat:2,online:true,ready:true}],rev:1,at:Date.now(),position:0,started:false,playing:false}
      reports.length=0
    }else if(p.op==='leave')return {ok:true}
    else if(p.op==='ready'){
      me.ready=p.ready
      me.reason=p.ready?'':'missing'
      reports.push(p.ready)
    }else assert.equal(p.op,'state')
    return {...room,now:Date.now()}
  }
})
require(path.join(root,'segments.js')).markerService=()=>async()=>[]
require(path.join(root,'public-updater.cjs')).createUpdater=()=>({start(){},state:()=>({phase:'idle'})})
app.on('browser-window-created',(_,w)=>{win=w;w.webContents.setBackgroundThrottling(false);win.hide()})
app.on('web-contents-created',(_,c)=>c.setAudioMuted(true))
require(path.join(root,'main.cjs'))
const ui=s=>win.webContents.executeJavaScript(s)
const video=s=>webContents.getAllWebContents().find(w=>w.getURL().includes('/media.html#'))?.executeJavaScript(s)
async function until(fn,label) {
  const stop=Date.now()+14000
  while(!await fn()) {
    if(Date.now()>stop) throw Error('timeout '+label)
    await pause(80)
  }
}
async function open(title) {
  await ui("request('home').then(list=>openTitle(list.find(item=>item.title==='"+title+"')))")
  await until(()=>ui("!!document.querySelector('.hero .party-cta')"),'title')
  await ui("document.querySelector('.hero .party-cta').click()")
  await until(()=>ui("!!document.querySelector('.room-start')"),'waiting room')
}
async function close() {
  await ui("document.querySelector('.room-leave').click()")
  await until(()=>ui("!!document.querySelector('#room-join')"),'leaving room')
  assert.equal(writes,0)
  assert.equal(await ui("request('experience-wrapped').then(r=>r.seconds)"),0)
}
async function check(){
  await until(()=>win && win.webContents.getURL().includes('index.html') && !win.webContents.isLoadingMainFrame(),'boot')
  await ui("document.querySelector('#startup-intro button')?.click()")
  await until(()=>ui("request('experience').then(r=>r.linked)"),'account')
  await open('ton')
  await until(()=>reports.length,'no picture')
  assert.deepEqual(reports,[false])
  assert(await video("video.duration>31 && !video.videoWidth && !video.videoHeight && !state.ready"))
  assert(await ui("document.querySelector('.room-start').disabled"))
  await until(()=>ui("!!document.querySelector('.room-retry')"),'available retry')
  assert(await ui("!document.querySelector('.room-ready')"))
  await ui("document.querySelector('.room-retry').click()")
  await until(()=>reports.length===2,'second rejection')
  assert.deepEqual(reports,[false,false])
  assert(await ui("document.querySelector('.room-start').disabled"))
  await close()
  await open('ersatz')
  await until(()=>reports.length,'source fallback')
  assert.deepEqual(reports,[true])
  assert(await video("state.ready && source.value==='1' && video.videoWidth>0 && video.videoHeight>0"))
  await close()
  await open('wechsel')
  await until(()=>reports.length,'original video')
  assert.deepEqual(reports,[true])
  await video("source.value='1';source.dispatchEvent(new Event('change'));true")
  await until(()=>reports.length>=2,'prior readiness revoked')
  assert.equal(reports[1],false)
  await until(()=>ui("document.querySelector('.room-start').disabled"),'start disabled')
  await until(()=>reports.length>=3,'prior source restored')
  assert.deepEqual(reports,[true,false,true])
  assert(await video("state.ready && source.value==='0' && video.videoWidth>0 && video.videoHeight>0"))
  await close()
  console.log('PASS audio-only rejected, compatible video recovered, readiness and history protected')
  fs.writeFileSync(process.env.QA_RESULT,'OK '+process.platform+' '+process.versions.electron)
}
check().then(()=>app.quit()).catch(e=>{console.error(e);app.exit(1)})
