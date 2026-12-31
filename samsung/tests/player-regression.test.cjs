'use strict'

// Re-run the 0.3.0 player scenarios using the selected widget and isolated browser profiles.
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {tmpdir}=require('node:os')
const {execFileSync}=require('node:child_process')
const {launch}=require('./harness.cjs')
const root=path.resolve(process.env.WIDGET_DIR || path.join(__dirname,'../widget'))
const samples=new Map()
let browser

before(async()=>{
 const dir=fs.mkdtempSync(path.join(tmpdir(),'kinotix-player-'))
 try{
  for(const [width,height] of [[1920,1080],[640,360]]){
   const file=path.join(dir,height+'.webm')
   execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i',
    'color=c=midnightblue:size='+width+'x'+height+':rate=5:duration=40',
    '-vf','drawbox=x=40:y=40:w=120:h=40:color=white:t=4','-c:v','libvpx',
    '-threads','2','-g','4','-crf','35','-deadline','realtime','-b:v','128k',file])
   samples.set(height,fs.readFileSync(file))
  }
 }finally{fs.rmSync(dir,{recursive:true,force:true})}
 browser=await launch()
})
after(async()=>browser?.close())

function fixture(){
 const titleURL=KinoFormats.titleID('fixture','/series/tv')
 const episodes=[{season:1,episode:1},{season:1,episode:2},{season:2,episode:1}].map(e=>({...e,titleURL}))
 const title={title:'Lokalserie',url:titleURL,isSeries:true,poster:'',description:'',episodes}
 window.KinoProvider={home:async()=>[title],detail:async()=>title,search:async()=>[title],markers:async()=>({intro:[2,5],recap:[10,14],outro:[25,40],post_credits:[30,35]}),sources:async(e)=>[1080,360].map(h=>({url:location.origin+'/vid-'+e.season+'-'+e.episode+'-'+h+'.webm',height:h})),setCatalogs(){},async setMedia(){}}
}
const tests={
 async playback({page,key,waitVideo,remote,open}) {
  await open()
  const frame=await page.locator('video').evaluate(v=>[v.videoWidth,v.videoHeight,v.readyState,v.duration])
  assert.deepEqual(frame.slice(0,2),[1920,1080]);assert(frame[2]>=2 && frame[3]===40)
  await page.waitForFunction(()=>document.querySelector('video').currentTime>5)
  assert.equal(await key('skip').textContent(),'Sprung rückgängig')
  await key('skip').click()
  assert(await page.locator('video').evaluate(v=>v.currentTime<5))
  await remote(19,'MediaPause')
  await waitVideo(v=>v.paused)
  const t=await page.locator('video').evaluate(v=>v.currentTime)
  await remote(417,'MediaFastForward')
  assert(Math.abs(await page.locator('video').evaluate(v=>v.currentTime)-t-10)<.3)
  await page.keyboard.press('Escape')
  await key('play').waitFor()
  assert.match(await key('play').textContent(),/Fortsetzen bei 0:1/)
  await key('play').click()
  await waitVideo(v=>v.currentTime>10 && !v.paused)
  await key('next-episode').click()
  await waitVideo(v=>v.currentSrc.includes('1-2'))
  assert.match(await page.locator('.player-title').innerText(),/Staffel 1 Folge 2/)
  await page.locator('video').evaluate(v=>{v.currentTime=39.9})
  await page.locator('.countdown').waitFor()
  await key('play-next').click()
  await waitVideo(v=>v.currentSrc.includes('2-1') && !v.paused)
  assert.equal(await key('next-episode').count(),0)
 },
 async qualityModes({page,key,waitVideo,remote,open}){
  await page.evaluate(()=>Object.defineProperty(navigator,'connection',{configurable:true,value:{downlink:0.2,saveData:true}}))
  await open()
  await waitVideo(v=>v.currentSrc.endsWith('1080.webm') && !v.paused)
  assert.equal(await key('quality').textContent(),'Beste Qualität')
  await remote(19,'MediaPause');await waitVideo(v=>v.paused)
  await remote(417,'MediaFastForward')
  const before=await page.locator('video').evaluate(v=>v.currentTime)
  async function choose(label,expected){
    await key('quality').click()
    const menu=page.locator('.quality-menu:not([hidden])')
    const marked=await menu.locator('[aria-pressed="true"]').first().textContent()
    assert.equal(marked,expected)
    await menu.getByRole('button',{name:label,exact:true}).click()
  }
  await choose('Automatisch','Beste Qualität')
  await waitVideo(v=>v.currentSrc.endsWith('360.webm') && v.videoHeight===360 && v.readyState>=2 && v.paused)
  assert(Math.abs(await page.locator('video').evaluate(v=>v.currentTime)-before)<.3)
  await choose('Beste Qualität','Automatisch')
  await waitVideo(v=>v.currentSrc.endsWith('1080.webm') && v.videoHeight===1080 && v.readyState>=2 && v.paused)
  assert(Math.abs(await page.locator('video').evaluate(v=>v.currentTime)-before)<.3)
  await choose('360p','Beste Qualität')
  await waitVideo(v=>v.currentSrc.endsWith('360.webm') && v.videoHeight===360 && v.readyState>=2 && v.paused)
  await key('next-episode').click()
  await waitVideo(v=>v.currentSrc.endsWith('1-2-360.webm') && v.videoHeight===360 && !v.paused)
  assert.equal(await key('quality').textContent(),'Qualität: 360p')
 },
 async pausedQuality({page,key,waitVideo,remote,open}) {
  await open();await remote(19,'MediaPause');await waitVideo(v=>v.paused)
  const target=await page.locator('video').evaluate(v=>v.currentSrc.endsWith('1080.webm')?360:1080)
  await key('quality').click()
  await page.getByRole('button',{name:target+'p',exact:true}).click()
  await page.waitForFunction(height=>{
   const v=document.querySelector('video')
   return v.currentSrc.endsWith(height+'.webm') && v.readyState>=2
  },target)
  assert(await page.locator('video').evaluate(v=>v.paused))
  assert.equal(await page.locator('.overlay').isVisible(),false,'Changing paused video leaves loading overlay')
  await key('pause').click();await waitVideo(v=>!v.paused)
 },
 async allFailed({page,key,waitVideo,open,flags}){
  flags.denyAll=true;await open(false)
  await key('retry').waitFor()
  assert.match(await page.locator('.overlay').innerText(),/Quellen konnten nicht abgespielt/)
  flags.denyAll=false;await key('retry').click()
  await waitVideo(v=>v.currentTime>.2 && !v.paused)
 },
 async variantFailure({page,key,waitVideo,open,flags}){
  flags.denyFirst=true;await open()
  await waitVideo(v=>v.currentTime>.25)
  assert(flags.rejected)
  assert.notEqual(await page.locator('video').evaluate(v=>v.currentSrc),flags.rejected)
 },
 async stalled({page,key,waitVideo,open}){
  await page.evaluate(()=>{
   const original=KinoProvider.sources;KinoProvider.sources=async(e)=>(await original(e)).slice(0,1)
  })
  await open()
  // Deterministic HTMLMediaElement waiting signal. The media clock is pinned in this fault-injection case.
  await page.clock.install()
  await page.locator('video').evaluate(v=>{
   v.playbackRate=0;v.dispatchEvent(new Event('waiting'))
  })
  await page.clock.fastForward(24000)
  assert(await key('retry').isVisible(),'A single stalled source has no retry after timeout')
 },
 async stalledManual({page,key,open,flags}){
  await open()
  const height=await page.locator('video').evaluate(v=>v.currentSrc.endsWith('1080.webm')?360:1080)
  const waitForSelection=()=>page.waitForFunction(height=>{
   const v=document.querySelector('video')
   return v?.currentSrc.endsWith(height+'.webm') && !v.paused && v.readyState>=2 && v.currentTime>.1
  },height)
  await key('quality').click()
  await page.getByRole('button',{name:height+'p',exact:true}).click()
  await waitForSelection()
  await page.waitForFunction(()=>document.querySelector('.player .overlay').hidden)
  await page.clock.install()
  const requestIndex=flags.mediaRequests.length
  await page.locator('video').evaluate(v=>{v.playbackRate=0;v.dispatchEvent(new Event('waiting'))})
  await page.clock.fastForward(22000)
  await key('retry').waitFor()
  assert.match(await page.locator('.player .overlay').textContent(),/manuelle Qualität/)
  assert.equal(await key('quality').textContent(),'Qualität: '+height+'p')
  assert.equal(await page.locator('video').evaluate(v=>v.paused),true)
  await key('retry').click()
  await waitForSelection()
  assert.equal(await key('quality').textContent(),'Qualität: '+height+'p')
  assert(flags.mediaRequests.slice(requestIndex).every(file=>file.endsWith(height+'.webm')),
   'An explicit resolution must survive waiting and retry')
  await key('quality').click()
  await page.getByRole('button',{name:'Automatisch',exact:true}).click()
  assert.equal(await key('quality').textContent(),'Qualität: Auto')
 },
 async terminalQualityRetry({page,key,waitVideo,open,flags}){
  flags.denyAll=true;await open(false);await key('retry').waitFor();flags.denyAll=false
  await key('quality').click();await page.getByRole('button',{name:'360p',exact:true}).click()
  await waitVideo(v=>v.currentSrc.endsWith('360.webm')&&v.readyState>=2)
  assert(await key('pause').isEnabled())
  await key('pause').click();await waitVideo(v=>!v.paused && v.currentTime>0)
 },
 async rejectedPlay({page,key,waitVideo,open,remote}){
  await open();await remote(19,'MediaPause');await waitVideo(v=>v.paused)
  await page.locator('video').evaluate(v=>{v.play=()=>Promise.reject(new DOMException('Permission','NotAllowedError'))})
  await key('pause').click()
  await page.waitForTimeout(50)
  assert(await page.locator('.overlay').isVisible(),'Rejected play() on manual resume is silently ignored')
  assert.match(await page.locator('.overlay').textContent(),/Abspielen|gestartet/i)
 },
 async timer({page,key,waitVideo,open}){
  await open();await key('sleep').click();await key('sleep:15').click();await key('next-episode').click()
  await waitVideo(v=>v.currentSrc.includes('1-2') && !v.paused)
  assert.match(await key('sleep').textContent(),/15 Min/,'Active sleep timer disappears from next episode')
  await page.clock.install()
  await key('sleep').click();await key('sleep:15').click()
  await page.clock.fastForward(15*60*1000)
  await waitVideo(v=>v.paused)
  assert.equal(await key('sleep').textContent(),'Schlaftimer')
 },
}

for(const [name,scenario] of Object.entries(tests)) test('0.3.0 player · '+name,async(t)=>{
 const context=await browser.newContext({viewport:{width:1920,height:1080}})
 t.after(()=>context.close())
 const page=await context.newPage(),errors=[]
 const flags={mediaRequests:[]}
 page.setDefaultTimeout(7500)
 const key=k=>page.locator('[data-focus='+JSON.stringify(k)+']')
 const waitVideo=predicate=>page.waitForFunction('(()=>{const v=document.querySelector("video");return !!v && ('+predicate.toString()+')(v)})()',undefined,{timeout:7000})
 const remote=(keyCode,key)=>page.evaluate(({key,keyCode})=>{
   for(const type of ['keydown','keyup']) document.activeElement.dispatchEvent(new KeyboardEvent(type,{keyCode,key,bubbles:true,cancelable:true}))
 },{keyCode,key})
 const open=async(wait=true)=>{await page.getByRole('button',{name:'Lokalserie',exact:true}).last().click();await key('episode:1:1').click();if(wait)await waitVideo(v=>v.currentTime>.05&&!v.paused)}
 page.on('pageerror',e=>errors.push(e.message))
 await page.route('**/*',async route=>{
  const url=new URL(route.request().url()),file=url.pathname.slice(1)||'index.html'
  if(url.host!=='widget.example.test') return route.abort()
  if(file==='startup-intro.mp4'||file.startsWith('$WEBAPIS/')) return route.fulfill({status:404,body:''})
  if(file==='provider.js')return route.fulfill({contentType:'text/javascript',body:'('+fixture.toString()+')()'})
  if(file==='transport.js')return route.fulfill({contentType:'text/javascript',body:'window.KinoTransport={}'})
  if(file==='supabase.json')return route.fulfill({contentType:'application/json',body:'{}'})
  if(file.endsWith('.webm')){
   flags.mediaRequests.push(file)
   if(flags.denyAll || flags.denyFirst && (!flags.rejected || flags.rejected===url.href)){
    flags.rejected=url.href;return route.fulfill({status:404,body:'missing'})
   }
   const bytes=samples.get(Number(file.match(/(1080|360)\.webm$/)[1]))
   const range=/^bytes=(\d+)-(\d*)/.exec(route.request().headers().range||'')
   const a=range?Number(range[1]):0,b=range&&range[2]?Math.min(Number(range[2]),bytes.length-1):bytes.length-1
   const headers={'Accept-Ranges':'bytes','Content-Type':'video/webm'}
   if(range)headers['Content-Range']='bytes '+a+'-'+b+'/'+bytes.length
   return route.fulfill({status:range?206:200,headers,body:bytes.subarray(a,b+1)})
  }
  return route.fulfill({path:path.join(root,file)})
 })
 await page.goto('https://widget.example.test/')
 await page.getByRole('button',{name:'Lokalserie',exact:true}).last().waitFor()
 await scenario({page,flags,key,waitVideo,remote,open})
 assert.deepEqual(errors,[])
})
