// Integration test for adaptive progressive playback and HLS using a controlled
// local transport. Never connects to a third-party host. See generate-streams.sh.
const {app,session,webContents}=require('electron')
const {setTimeout:pause}=require('node:timers/promises')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const streams=process.env.KT_STREAMS
assert(streams && path.isAbsolute(streams))
const root=process.env.KT_PACKAGE || path.resolve('app')
const folder=app.commandLine.getSwitchValue('user-data-dir')
assert(path.isAbsolute(folder) && path.basename(folder).startsWith('qual-test-'))
fs.mkdirSync(folder,{recursive:true})
app.setPath('userData',folder);app.setPath('sessionData',folder);app.dock?.hide()
const media=require(path.join(root,'media.cjs')).openMedia(folder)
const list=path.join(folder,'input.json')
fs.writeFileSync(list,'{}',{flag:'wx'})
fs.copyFileSync(path.join(streams,'de.vtt'),path.join(folder,'de.vtt'))
const url=v=>'https://demo.invalid/'+v
const v=(h,file=h+'.mp4')=>({url:url(file),height:h})
const row=(name,variants)=>({name,language:'de',edition:'Kino',variants})
for (const [id,sources] of Object.entries({
  auto:[row('Hauptquelle',[v(720),v(360)])],
  manual:[row('Manuell',[v(720),v(360)]),row('Wechsel',[v(360)])],
  mismatch:[row('Stabil',[v(720),v(360,'wrong.mp4')])],
  failover:[row('Defekt',[v(720,'not-found.mp4')]),row('Andere Quelle',[v(720)])],
  hls:[row('HLS',[v(0,'index.m3u8')]),row('Andere',[{...v(0,'stream'),hls:true}]),row('Fehlend',[v(0,'small.m3u8')])]
})) media.addList(list,{id,title:id,sources,subtitles:id==='hls'?[]:[{file:'de.vtt',label:'Deutsch',language:'de'}]})
let win,slow=false,lowerSince=0,errors=[]
app.on('browser-window-created',(_,w)=>{win=w;w.webContents.setBackgroundThrottling(false);win.hide()})
app.on('web-contents-created',(_,c)=>{
  c.setAudioMuted(true)
  c.on('dom-ready',()=>{
    if(!c.getURL().includes('/media.html#'))return
    c.executeJavaScript(`(()=>{
      const el=document.querySelector('#video')
      const record=()=>{
        if(getComputedStyle(el).visibility==='visible') window.firstShown??=[el.currentTime,el.readyState,el.seeking]
        else window.wasCovered=true
      }
      new MutationObserver(record).observe(el,{attributes:true,attributeFilter:['class']})
      record()
    })()`).catch(()=>{})
  })
  c.on('console-message',event=>{if(event.level==='error' && !/Failed to load resource/.test(event.message)){errors.push(event.message.slice(0,200));console.error('UI',event.message.slice(0,200))}})
})
app.whenReady().then(()=>{
 const service=session.fromPartition('kino-public-player')
 service.protocol.handle('https',async req=>{
  const u=new URL(req.url)
  assert(u.hostname==='demo.invalid')
  const name=path.basename(u.pathname)==='stream'?'index.m3u8':path.basename(u.pathname)
  const file=path.join(streams,name)
  if(!fs.existsSync(file))return new Response(null,{status:404})
  const length=fs.statSync(file).size
  const range=req.headers.get('range')?.match(/^bytes=(\d+)-(\d*)$/)
  const start=+range?.[1]||0,end=+range?.[2]||length-1
  const total=end-start+1
  const type=name.endsWith('ts')?'video/mp2t':name.endsWith('.m3u8')?'application/vnd.apple.mpegurl':'video/mp4'
  const headers={'Content-Type':type,'Access-Control-Allow-Origin':'*','Cache-Control':'no-store','Content-Length':String(total),'Accept-Ranges':'bytes'}
  if(range) headers['Content-Range']='bytes '+start+'-'+end+'/'+length
  const bytes=fs.readFileSync(file)
  let pos=start
  return new Response(new ReadableStream({
    async pull(controller) {
      if(slow && name==='720.mp4' && pos-start>=512*1024) await pause(410)
      if(slow && name==='360.mp4') {
        lowerSince ||= Date.now()
        await pause(Date.now()-lowerSince<30500 ? 150 : 28)
      }
      const stop=Math.min(end+1,pos+32768)
      if(pos>=stop)return controller.close()
      controller.enqueue(bytes.subarray(pos,stop));pos=stop
    }
  }),{status:range?206:200,headers})
 })
})
require(path.join(root,'segments.js')).markerService=()=>async()=>[]
require(path.join(root,'main.cjs'))
const ui=code=>win.webContents.executeJavaScript(code)
const player=()=>webContents.getAllWebContents().find(w=>w.getURL().includes('/media.html#'))
const run=code=>player()?.executeJavaScript(code)
const wait=async(fn,label,max=17000)=>{
 const end=Date.now()+max
 for (;;) {
  try{if(await fn())return}catch{}
  if(Date.now()>end)throw Error('timeout '+label)
  await pause(110)
 }
}
async function start(id) {
 await ui("request('home').then(list=>openTitle(list.find(item=>item.title==='"+id+"'),true))")
 await wait(()=>run("!!state.ready && video.currentTime>.25"),id)
}
const inspect=()=>run("[Math.round(video.currentTime*10)/10,video.videoHeight,video.paused,quality.value,audioTrack.value,subtitleTrack.value,source.value,Array.from(video.audioTracks||[]).map(t=>[t.language,t.enabled]),Array.from(video.textTracks).map(t=>[t.label,t.mode]),state.notice]")
const choose=(node,value)=>run("(()=>{const el=document.getElementById('"+node+"');el.value='"+value+"';el.dispatchEvent(new Event('change'))})()")
async function expectChange(fn,check) {
 const initial=player()
 await fn()
 await wait(()=>player()!==initial && run("state.ready && ("+check+")"),check)
 await pause(380)
 assert(await run("getComputedStyle(video).visibility==='visible'"))
}
async function firstShownAt(seconds) {
 const [covered,first]=await run('[window.wasCovered,window.firstShown]')
 assert(covered && first && first[1]>=2 && !first[2],JSON.stringify({covered,first}))
 assert(Math.abs(first[0]-seconds)<.3,JSON.stringify({first,seconds}))
 console.log('PASS first visible frame',first[0])
}
async function test(){
 await wait(()=>win && win.webContents.getURL().includes('/index.html') && !win.webContents.isLoadingMainFrame(),'boot')
 await ui("document.querySelector('#startup-intro button').click()")
 await wait(()=>ui("!!document.querySelector('.card')"),'home')
 for (const id of (process.env.ONLY||'manual mismatch failover hls auto').split(' ')) {
  slow=id==='auto'
  await start(id)
  console.log(id,await inspect())
  if(id==='manual') {
    await ui("runVideo('toggle').then(()=>runVideo('seek',16))")
    await pause(800)
    await choose('audio-track',1)
    assert(await run("video.textTracks.length===1"))
    if(await run("video.textTracks.length>0"))await choose('subtitle-track',0)
    await pause(240)
    console.log('before',await inspect())
    await expectChange(()=>choose('quality',1),"video.videoHeight===360")
    await firstShownAt(16)
    console.log('manual to 360',await inspect())
    assert(await run("video.paused && Math.abs(video.currentTime-16)<.3 && quality.value==='1' && audioTrack.value==='1' && video.textTracks[0].mode==='showing' && video.textTracks[0].activeCues.length===1"))
    await expectChange(()=>choose('source',1),'video.videoHeight===360')
    await firstShownAt(16)
    console.log('new source',await inspect())
    assert(await run("video.paused && Math.abs(video.currentTime-16)<.3 && quality.value==='0' && audioTrack.value==='1' && video.textTracks[0].mode==='showing' && video.textTracks[0].activeCues.length===1"))
    await choose('quality',-1)
    assert(await run("quality.value==='-1'"))
  } else if(id==='mismatch') {
    await choose('audio-track',1)
    await pause(150)
    await ui("runVideo('toggle')")
    await expectChange(()=>choose('quality',1),"state.notice?.includes('Bisherige')")
    assert(await run("video.paused && video.videoHeight===720 && audioTrack.value==='1'"))
    console.log('rollback',await inspect())
  } else if(id==='failover') {
    assert(await run("source.value==='1'"))
  } else if(id==='hls') {
    assert(await run("adaptive.heights.join(',')==='360,720'"))
    await choose('quality',0)
    await pause(400)
    assert(await run("adaptive.manual===0"))
    await choose('quality',-1)
    assert(await run("adaptive.manual===-1"))
    await choose('quality',1)
    await ui("runVideo('toggle').then(()=>runVideo('seek',16))")
    await pause(500)
    await expectChange(()=>choose('source',1),"adaptive.manual===1 && video.paused && video.videoHeight===720")
    await firstShownAt(16)
    assert(await run("Math.abs(video.currentTime-16)<.3 && !state.automatic"))
    console.log('HLS levels after source switch',await run("adaptive.heights"),await inspect())
    await expectChange(()=>choose('source',2),"adaptive.manual===1 && video.paused && state.notice?.includes('Bisherige')")
    await firstShownAt(16)
    assert(await run("Math.abs(video.currentTime-16)<.3 && video.videoHeight===720 && source.value==='1'"))
    console.log('HLS pinned level unavailable, rollback',await inspect())
  } else if(id==='auto') {
    await choose('audio-track',1)
    await choose('subtitle-track',0)
    await pause(150)
    await wait(()=>run("state.ready && video.videoHeight===360"),'auto downshift',26000)
    console.log('downshift',await inspect())
    assert(await run("video.currentTime>1 && !video.paused && quality.value==='-1' && audioTrack.value==='1' && video.textTracks[0].mode==='showing'"))
    const since=Date.now()
    const old=player()
    await wait(()=>player()!==old && run("state.ready && video.videoHeight===720"),'auto upshift',60000)
    slow=false
    assert(Date.now()-since>=32000)
    await pause(800)
    console.log('upshift',await inspect())
    assert(await run("video.currentTime>30 && !video.paused && quality.value==='-1' && audioTrack.value==='1' && video.textTracks[0].mode==='showing'"))

  }
  await ui('showHome()')
  await pause(350)
 }
 assert.deepEqual(errors,[])
 if (process.env.QA_RESULT) fs.writeFileSync(process.env.QA_RESULT,'OK '+process.platform+' '+process.versions.electron,{flag:'wx'})
 console.log('PASS quality checks')
 app.quit()
}
test().catch(async e=>{console.error(e.message);try{console.error(await inspect(),await run("document.getElementById('error').textContent"),await ui('main.innerText.slice(0,230)'))}catch{};app.exit(1)})
