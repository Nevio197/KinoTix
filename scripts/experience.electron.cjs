// Exercise the real renderer and media view with a disposable media library.
// No private catalog, cookies or network credentials. Live trailers are opt-in.
const {app,session,webContents,nativeImage}=require('electron')
const {setTimeout:pause}=require('node:timers/promises')
const assert=require('node:assert/strict')
const path=require('node:path')
const fs=require('node:fs')
const root=process.env.KT_PACKAGE || path.resolve('app')
const folder=app.commandLine.getSwitchValue('user-data-dir')
assert(path.isAbsolute(folder) && !folder.includes('Application Support') && ['win32','darwin'].includes(process.platform))
assert(!fs.existsSync(path.join(folder,'bibliothek.json')) && !fs.existsSync(path.join(folder,'medien.json')))
fs.mkdirSync(folder,{recursive:true})
app.setPath('userData',folder)
app.setPath('sessionData',folder)
app.dock?.hide()
const live=process.env.KT_LIVE_TRAILER==='1'
const output=process.env.QA_OUT
const data=require(path.join(root,'film-data.json'))
const media=require(path.join(root,'media.cjs')).openMedia(folder)
const video=process.env.QA_VIDEO
const list=path.join(folder,'input.json')
fs.writeFileSync(list,'{}',{flag:'wx'})
for(const file of ['one.mp4','two.mp4']) fs.copyFileSync(video,path.join(folder,file))
const sources=[{name:'Nord',language:'de',edition:'Kino',variants:[{file:'one.mp4',height:1080},{file:'two.mp4',height:480}]},
  {name:'Süd',language:'de',edition:'Kino',variants:[{file:'two.mp4',height:480}]}]
const add=(id,fields)=>media.addList(list,{id,sources:sources.map(s=>({...s,language:fields.language})),...fields})
const german={language:'Deutsch'}
const potter=data.filter(x=>x.collection==='Harry Potter')
assert.equal(potter.length,8)
for (const item of [...potter].reverse()) add('part'+item.part,{title:item.title,imdb:item.imdb,year:item.year,poster:'https://demo.invalid/art.png'})
const askaban=potter.find(r=>r.part===3)
add('dupe',{title:'Zweiter Katalog',imdb:potter[0].imdb})
add('space',{title:'Gravity',imdb:'tt1454468',...german})
add('inter',{title:'Interstellar',imdb:'tt0816692',...german})
add('space-missing',{title:'Im All',genres:['Science-Fiction'],runtime:85})
add('runtime-missing',{title:'Außenstation',genres:['Science-Fiction'],...german})
add('english',{title:'Die Reise',genres:['Science-Fiction'],runtime:93,language:'Englisch'})
add('mislabel',{title:'Das Weltall',genres:['Science-Fiction'],runtime:93,language:'Deutsch',
  sources:[{name:'Ton',language:'Deutsch',variants:[{file:'one.mp4',height:720,language:'English (Deutsch Untertitel)'}]}]})
add('ser',{title:'Weltall',episodes:[1,2,3].map(episode=>({season:1,episode,runtime:43,sources}))})
add('conflict',{title:'Shrek 2',year:2004,imdb:askaban.imdb})
let win
const errors=[]
app.on('browser-window-created',(_,window)=>{
  win=window
  win.webContents.setBackgroundThrottling(false)
  win.webContents.on('console-message',event=>{
    if(event.level==='error' && !/Failed to load resource/.test(event.message)) errors.push(event.message.slice(0,120))
  })
  win.hide()
})
app.on('web-contents-created',(_,c)=>c.setAudioMuted(true))
app.whenReady().then(()=>{
  const pixel=Buffer.alloc(64*96*4)
  for(let i=0;i<pixel.length;i+=4) {pixel[i]=64;pixel[i+1]=65;pixel[i+2]=204;pixel[i+3]=255}
  const png=nativeImage.createFromBitmap(pixel,{width:64,height:96}).toPNG()
  session.defaultSession.protocol.handle('https',req=>req.url==='https://demo.invalid/art.png'?
    new Response(png,{headers:{'Content-Type':'image/png'}}):new Response(null,{status:404}))
})
require(path.join(root,'segments.js')).markerService=()=>async()=>[]
require(path.join(root,'main.cjs'))
const ui=code=>win.webContents.executeJavaScript(code)
const player=()=>webContents.getAllWebContents().find(w=>w.getURL().includes('/media.html#'))
const click=selector=>ui('document.querySelector('+JSON.stringify(selector)+').click()')
async function wait(condition,timeout=14000){
  const limit=Date.now()+timeout
  while(!await (typeof condition==='function'?condition():ui(condition))){
    if(Date.now()>limit) throw Error('Zeitüberschreitung '+String(condition))
    await pause(80)
  }
}
async function shot(name) {
  if(!output)return
  await pause(430)
  fs.writeFileSync(path.join(output,name+'.png'),(await win.webContents.capturePage(undefined,{stayAwake:true})).toPNG())
}
async function check(){
  await wait(()=>win && win.webContents.getURL().includes('index.html') && !win.webContents.isLoadingMainFrame())
  await wait("!!document.querySelector('#startup-intro[open] button')")
  await click('#startup-intro button')
  await wait("!!document.querySelector('.home-customize') && !!document.querySelector('.card')")
  const reader=fs.readFileSync(path.join(root,'catalog-reader.js'),'utf8')
  const readDetail=html=>ui(reader+'({detail:{title:"h1",imdb:".imdb"}},'+JSON.stringify(html)+',"https://catalog.example.org/film")')
  const html='<h1 data-year="2004" data-imdb="tt0298148">Shrek 2</h1>'
  const link='<a class="imdb" href="https://www.imdb.com/title/tt0304141/">IMDb</a>'
  for(const input of [html+link,'<body data-imdb="tt0304141">'+html+'</body>',
    '<script type="application/ld+json">{"@type":"Movie","name":"Shrek 2","sameAs":["https://imdb.com/title/tt0304141","https://imdb.com/title/tt0298148"]}</script>'+html]){
    const info=await readDetail(input)
    assert(info.identityConflict && !info.imdb)
  }
  assert.equal((await readDetail(html+link.replace('tt0304141','tt0298148'))).imdb,'tt0298148')
  assert.equal((await readDetail('<h1>Blade Runner 2049</h1>')).year,null)
  assert.equal((await readDetail('<h1>1917</h1>')).year,null)
  assert.equal((await readDetail('<h1>Shrek 2 2004</h1>')).year,2004)
  assert.equal((await readDetail('<h1>Blade Runner 2049 [2017]</h1>')).year,2017)
  console.log('PASS contradictory catalog IDs rejected across HTML, JSON-LD and links')
  win.setContentSize(1280,828)
  await shot('home')
  await click('.home-customize')
  await wait("!!document.querySelector('.home-edit')")
  await click('.home-edit-row:first-child button:last-child')
  await click('input[name=lists]')
  await click('#settings-content .primary')
  await wait("document.querySelector('.home-line')?.dataset.row==='new' && document.querySelector('[data-row=lists]').hidden")
  const original=await ui("library.profile.id")
  await ui('settings.showModal()')
  app.emit('open-url',{preventDefault(){}},'kinotix://join/ABCDEF123456')
  await wait("invitation==='ABCDEF123456' && document.querySelector('#together').classList.contains('has-invite')")
  await ui('settings.close()')
  await ui("request('profile-new',{name:'Kinder'}).then(()=>showHome())")
  assert.equal(await ui("document.querySelector('.home-line').dataset.row"),'continue')
  assert.equal(await ui("invitation==='' && !document.querySelector('#together').classList.contains('has-invite')"),true)
  assert.equal(await ui("request('community-code')"),'')
  console.log('PASS profile switch clears a pending invitation from both processes')
  await ui('request("profile-select",{id:'+JSON.stringify(original)+'}).then(()=>showHome())')
  assert.equal(await ui("document.querySelector('.home-line').dataset.row"),'new')
  console.log('PASS home ordering, hidden rows and profile separation')
  await ui("request('home').then(rows=>openTitle(rows.find(r=>r.title==='Shrek 2')))")
  await wait("!!document.querySelector('.identity-warning')")
  assert(await ui("!!document.querySelector('.hero .primary') && !document.querySelector('.hero .party-cta,.hero .trailer-toggle,.movie-parts')"))
  await shot('conflict')
  await ui('showHome()')
  await wait("!!document.querySelector('.smart-button')")
  console.log('PASS ambiguous details keep individual playback and hide unsafe trailer and Together actions')
  await click('.smart-button')
  await wait("!!document.querySelector('.smart-examples button')")
  await click('.smart-examples button')
  await wait("!!document.querySelector('.smart-results .reason')")
  const names=await ui("[...document.querySelectorAll('.smart-results .card-title')].map(e=>e.firstChild.nodeValue)")
  assert.deepEqual(names,['Gravity'])
  assert.match(await ui("document.querySelector('.smart-results .reason').textContent"),/Deutsch.*91 Min/)
  await shot('smart')
  await click('.smart-results .card')
  await wait("!!document.querySelector('.movie-recommendations')")
  assert.equal(await ui("!!document.querySelector('.movie-parts')"),false)
  console.log('PASS local model, hard filters, reasons and independent-film suggestions')
  await ui("request('home').then(rows=>openTitle(rows.find(r=>r.imdb==="+JSON.stringify(askaban.imdb)+" && r.title==="+JSON.stringify(askaban.title)+")))")
  await wait("!!document.querySelector('.movie-recommendations')")
  assert.deepEqual(await ui("[...document.querySelectorAll('.part-info')].map(el=>+el.textContent.match(/Teil (\\d+)/)[1])"),[1,2,4,5,6,7,8])
  assert.equal(await ui("document.querySelector('.movie-recommendations').textContent.includes('Harry Potter')"),false)
  await wait("document.querySelector('.hero').classList.contains('tinted')")
  await shot('parts')
  for(const width of [740,800,875,920,1000,1150,1440,1680]){
    win.setContentSize(width,width===740?540:860)
    await pause(110)
    const valid=await ui(`(()=>{const h=document.querySelector('header'), last=document.querySelector('#profile').getBoundingClientRect()
      return h.scrollWidth<=h.clientWidth+1 && last.right<=innerWidth && main.scrollWidth<=main.clientWidth+1 &&
       [...document.querySelectorAll('.hero button')].every(b=>b.getBoundingClientRect().right<=innerWidth)})()`)
    assert(valid,'Layout '+width)
    if (width===740) await shot('small')
  }
  console.log('PASS Potter order 1 2 4 5 6 7 8, no duplicated parts, tint, eight window sizes')
  if (live) {
    const start=Date.now()
    await ui("document.querySelector('.hero').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))")
    await pause(1400)
    assert.equal(await ui("!!document.querySelector('.inline-preview')"),false)
    await wait("document.querySelector('.inline-preview')?.currentTime>.25",45000)
    const v=await ui("(()=>{const v=document.querySelector('.inline-preview');return [v.muted,v.videoWidth,v.videoHeight,v.duration,v.getVideoPlaybackQuality().totalVideoFrames]})()")
    assert(v[0] && v[1]>0 && v[4]>0 && v[3]<=360)
    console.log('PASS muted live trailer',v,'ms',Date.now()-start)
    await shot('trailer')
    await ui("document.querySelector('.hero').dispatchEvent(new PointerEvent('pointerleave'))")
    await wait("!document.querySelector('.inline-preview')")
    assert.equal(await ui("request('history').then(rows=>rows.length)"),0)
    assert.equal(await ui("request('experience-wrapped',{}).then(d=>d.seconds)"),0)
  }
  await click('#app-settings')
  await wait("!!document.querySelector('input[name=previews]')")
  await click('input[name=previews]')
  await wait("userOptions.previews===false")
  await ui("settings.close()")
  await ui("document.querySelector('.hero').dispatchEvent(new PointerEvent('pointerenter',{pointerType:'mouse'}))")
  await pause(2100)
  assert.equal(await ui("!!document.querySelector('.inline-preview')"),false)
  await click('.hero .primary')
  await wait(()=>player()?.executeJavaScript("document.querySelector('video')?.currentTime>1.8"))
  await ui("runVideo('toggle')")
  await pause(650)
  await ui('showHome()')
  await wait("!!document.querySelector('.wrapped-button')")
  await click('.wrapped-button')
  await wait("!!document.querySelector('.recap-card')")
  assert(await ui("request('experience-wrapped',{}).then(d=>d.seconds>=1 && d.seconds<7)"))
  await shot('recap')
  await ui("for(let i=0;i<6;i++) document.querySelector('.recap-nav button:nth-child(3)').click()")
  assert.equal(await ui("document.querySelector('.recap-nav button:last-child').hidden"),false)
  console.log('PASS preview opt-out, verified playback time and recap navigation')
  assert.deepEqual(errors,[])
  const result='Erlebnis OK '+process.platform+' '+process.versions.electron
  console.log(result)
  fs.writeFileSync(process.env.QA_RESULT,result)
  app.quit()
}
check().catch(async e=>{
  console.error(e.message,errors)
  try {await shot('failed'); console.error((await ui('main.innerText')).slice(0,260))} catch {}
  app.exit(1)
})
