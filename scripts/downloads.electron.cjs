// Run twice with a fresh --user-data-dir and a short local H.264 test clip.
// The second run has neither a catalog nor a network server.
const {app,BrowserWindow,webContents}=require('electron')
const {setTimeout:pause}=require('node:timers/promises')
const {createServer}=require('node:http')
const {once}=require('node:events')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path')
const folder=app.commandLine.getSwitchValue('user-data-dir')
const root=process.env.KT_PACKAGE || path.resolve('app')
const output=process.env.QA_OUT
const restart=Boolean(process.env.QA_RESTART)
const upgrade=process.env.QA_UPGRADE==='1'
let wrongDetail=!upgrade && !restart
assert(folder && path.isAbsolute(folder) && !folder.includes('Application Support') && ['darwin','win32'].includes(process.platform))
fs.mkdirSync(folder,{recursive:true})
app.setPath('userData',folder)
app.setPath('sessionData',folder)
app.dock?.hide()
const clip=process.env.QA_VIDEO
const length=fs.statSync(clip).size
const stats={requests:0,ranges:[],playing:0,peak:0}
const source={
  version:1,id:'demo',name:'KinoTix Demo',origin:'https://demo.invalid',
  mediaHosts:['demo.invalid'],playerHosts:['demo.invalid'],
  listing:{root:'body',items:'a'},detail:{title:'h1',groups:'body',controls:'button',seriesPrefix:'/serie/'},player:{},
}
const server=createServer((req,res)=>{
  stats.requests++
  res.on('error',()=>{})
  const url=new URL(req.url,source.origin)
  const html=text=>res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}).end('<html><body>'+text+'</body></html>')
  if (url.pathname==='/') return html('<a href="/film" data-imdb="tt990000000001">Die weite Reise</a><a href="/serie/1">Nordlichter</a>')
  if (url.pathname==='/film' || url.pathname==='/serie/1') {
    const film=url.pathname==='/film'
    const heading=film ? wrongDetail?'<h1 data-imdb="tt0304141">Harry Potter und der Gefangene von Askaban</h1>':
      '<h1 data-imdb="tt990000000001">Die weite Reise</h1>':'<h1>Nordlichter</h1>'
    return html(heading+
      Array.from({length:film?1:12},(_,i)=>'<button data-episode="1-'+(i+1)+'" data-source="/player/'+(film?'film':i+1)+'"></button>').join(''))
  }
  if (url.pathname.startsWith('/player/')) return html('<video>'+[1080,720,360].map(h=>'<source label="'+h+'p" src="/'+h+'.mp4?ticket=private">').join('')+'</video>')
  if (!url.pathname.endsWith('.mp4')) return res.writeHead(404).end()
  const offset=Number(req.headers.range?.match(/^bytes=(\d+)-$/)?.[1]) || 0
  if (offset) stats.ranges.push([offset,req.headers['if-range']])
  const multiple={'/360.mp4':1,'/720.mp4':2,'/1080.mp4':4}[url.pathname]
  res.writeHead(offset?206:200,{'Content-Type':'video/mp4','Content-Length':length*multiple-offset,'ETag':'"test-1"',
    ...(offset?{'Content-Range':'bytes '+offset+'-'+(length-1)+'/'+length}:{})})
  if (req.method==='HEAD') return res.end()
  assert.equal(multiple,1)
  stats.peak=Math.max(stats.peak,++stats.playing)
  res.on('close',()=>stats.playing--)
  ;(async()=>{
    for await(const chunk of fs.createReadStream(clip,{start:offset,highWaterMark:length>8000000 ? 262144 : 65536})) {
      if(res.destroyed) break
      res.write(chunk)
      await pause(40)
    }
    res.end()
  })().catch(()=>res.destroy())
})
const media=()=>webContents.getAllWebContents().find(w=>w.getURL().includes('/media.html#'))
async function test(){
  const catalogFile=path.join(folder,'catalogs.json')
  const sentinel=path.join(folder,'.kinotix-download-test')
  if (!restart) {
    assert(!['bibliothek.json','account.json','Downloads','catalogs.json'].some(file=>fs.existsSync(path.join(folder,file))),
      'Use an empty QA folder')
    fs.writeFileSync(sentinel,source.origin,{flag:'wx'})
    fs.writeFileSync(catalogFile,JSON.stringify([{id:source.id,updatedAt:Date.now(),source}]),{flag:'wx'})
    server.listen(0,'127.0.0.1')
    await once(server,'listening')
  } else {
    assert(fs.existsSync(path.join(folder,'Downloads')))
    assert.equal(fs.readFileSync(sentinel,'utf8'),source.origin)
    assert.deepEqual(JSON.parse(fs.readFileSync(catalogFile)).map(row=>row.source),[source])
    fs.renameSync(catalogFile,path.join(folder,'catalogs.offline'))
  }
  // Swap only the transport address. Use the real Electron request, parser, IPC, renderer and player.
  const network=require(path.join(root,'catalog-fetch.cjs'))
  const original=network.catalogFetch
  network.catalogFetch=(net,url,options)=>{
    assert(!restart && new URL(url).origin===source.origin)
    return original(net,url.replace(source.origin,'http://127.0.0.1:'+server.address().port),options)
  }
  require(path.join(root,'source-check.cjs')).blockedHost=async()=>false
  let win
  app.on('web-contents-created',(_,contents)=>contents.setAudioMuted(true))
  app.on('browser-window-created',(_,window)=>{
    win=window
    win.webContents.setBackgroundThrottling(false)
    win.webContents.on('console-message',event=>{
      if(event.level==='error' && !event.message.includes('Failed to load resource')) console.log('UI error:',event.message.slice(0,200))
    })
    win.hide()
  })
  require(path.join(root,'main.cjs'))
  async function wait(fn,label,timeout=14000){
    const limit=Date.now()+timeout
    while(!(await fn())){
      if (Date.now()>=limit) {
        if (win) console.log((await win.webContents.executeJavaScript('document.body.innerText')).slice(-700))
        throw Error('Zeitüberschreitung: '+label)
      }
      await pause(75)
    }
  }
  await wait(()=>win && win.webContents.getURL().includes('index.html') && !win.webContents.isLoadingMainFrame(),'window')
  win.setContentSize(1280,828)
  const ui=code=>win.webContents.executeJavaScript(code)
  const until=code=>wait(()=>ui(code),code)
  const click=selector=>ui('document.querySelector('+JSON.stringify(selector)+').click()')
  async function shot(name){
    if (!output) return
    await pause(640)
    const frame=await win.webContents.capturePage(undefined,{stayAwake:true})
    fs.writeFileSync(path.join(output,name+'.png'),frame.toPNG())
  }
  const state=()=>ui("window.kino.request('download-list')")
  await until("document.querySelector('#startup-intro[open] video')?.currentTime>0")
  await click('#startup-intro button')
  await until("!!document.querySelector('#downloads')")
  if (!restart) {
    await until("document.querySelectorAll('.card').length===2")
    if (!upgrade) {
      // The title and duration are in the front of the file. The last
      // bytes still have to be present for an offline-ready result.
      const {inspect}=require(path.join(root,'download-inspect.cjs'))
      const partial=path.join(folder,'incomplete-test-video.mp4')
      fs.copyFileSync(clip,partial,fs.constants.COPYFILE_EXCL)
      try {
        fs.truncateSync(partial,length-100)
        const url=require('node:url').pathToFileURL(partial).href
        await assert.rejects(inspect(url,new AbortController().signal),/unvollständig/)
      } finally { fs.rmSync(partial,{force:true}) }
      console.log('PASS rejected a truncated offline file with intact metadata and initial pictures')
      await click('.card')
      await until("!!document.querySelector('.identity-warning') && !!document.querySelector('.check-title')")
      assert(await ui("!!document.querySelector('.hero .primary') && !document.querySelector('.hero .party-cta,.hero .trailer-toggle,.movie-parts')"))
      assert(await ui("request('experience-titles',{query:'Die weite Reise'}).then(items=>items.length===0)"))
      await shot('catalog-warning')
      wrongDetail=false
      await click('.check-title')
      await until("document.querySelector('.hero-title')?.textContent==='Die weite Reise' && !!document.querySelector('.hero .party-cta')")
      assert(await ui("!document.querySelector('.identity-warning')"))
      assert(await ui("request('experience-titles',{query:'Die weite Reise'}).then(items=>items[0]?.imdb==='tt990000000001')"))
      console.log('PASS conflicting catalog hidden for Together and trailer, then rechecked and restored')
      await click('#home')
      await until("document.querySelectorAll('.card').length===2")
      await click('.travel-button')
      await until("!!document.querySelector('.travel-form')")
      await click('.travel-form .primary')
      await until("!!document.querySelector('.travel-start')")
      const rows=await ui("[...document.querySelectorAll('.travel-item strong')].map(e=>e.textContent)")
      assert.deepEqual(rows,Array.from({length:8},(_,i)=>'Nordlichter · S1 F'+(i+1)))
      assert.equal((await state()).jobs.length,0)
      await shot('travel')
      await click('.travel-item button')
      await until("!!document.querySelector('#settings-content .picker-item')")
      await click('#settings-content .picker-item')
      await until("document.querySelector('.travel-item strong')?.textContent==='Die weite Reise'")
      assert.equal(await ui("document.querySelectorAll('.travel-item').length"),1)
      await click('.verify-trip')
      await until("!!document.querySelector('.travel-report .travel-warning')")
      await click('.travel-start')
      await until("!!document.querySelector('.travel-report button')")
      await wait(async()=>(await state()).jobs[0]?.state==='ready','travel video verified',25000)
      await click('.verify-trip')
      await until("!!document.querySelector('.travel-report .travel-ready')")
      await shot('travel-ready')
      const trip=await ui("request('experience').then(x=>x.localTrip)")
      assert.equal(trip.items[0].quality,360)
      assert.equal(trip.bytes,length)
      assert(!JSON.stringify(trip).includes('ticket='))
      const ready=(await state()).jobs[0]
      await ui("request('download-control',{id:"+JSON.stringify(ready.id)+",command:'remove'})")
      await click('.verify-trip')
      await until("!!document.querySelector('.travel-report .travel-warning')")
      assert.equal((await state()).jobs.length,0)
      console.log('PASS 6 h/15 GB travel, S1 F1–8, exchange, explicit confirmation, transfer, decode, missing file')
      await click('#home')
      await until("document.querySelectorAll('.card').length===2")
    }
    await click('.card')
    await until("!!document.querySelector('.download-button')")
    await shot('film')
    await click('.download-button')
    await until("document.querySelectorAll('.download-choice').length===3")
    assert.equal(await ui("document.querySelector('.download-choice[aria-pressed=true] .resolution').textContent"),'360p')
    assert.match(await ui("document.querySelector('.download-info').textContent"),/75 %/)
    await shot('quality')
    await click('.download-dialog .primary')
    await click('#downloads')
    await until("document.querySelector('article[data-state=loading] progress')?.value>0")
    await click('.download-row .icon-button')
    await until("!!document.querySelector('article[data-state=paused]')")
    const paused=(await state()).jobs[0]
    assert(paused.resumable)
    await click('.download-actions button')
    await until("!!document.querySelector('article[data-state=ready]')")
    assert.deepEqual(stats.ranges,[[paused.bytes,'"test-1"']])
    console.log('PASS quality, pause, verified byte-range resume',stats.ranges,paused.bytes,length)
    await click('#home')
    await until("document.querySelectorAll('.card').length===2")
    await click('.card:nth-child(2)')
    await until("document.querySelectorAll('.episode-row').length===12")
    await shot('series')
    for(const width of [1221,1200,1001,891,791,740]) {
      win.setContentSize(width,640)
      await until("innerWidth==="+width)
      assert(await ui("document.documentElement.scrollWidth<=innerWidth && main.scrollWidth<=main.clientWidth+1"),'Layout width '+width)
    }
    win.setContentSize(740,540)
    await shot('series-small')
    await click('.season-download')
    await until("document.querySelectorAll('.download-choices.episodes button').length===12")
    await click('.download-select button:last-child')
    await click('.download-choices.episodes button:first-child')
    await click('.download-choices.episodes button:nth-child(2)')
    await shot('batch-small')
    await click('.download-dialog .primary')
    await until("document.querySelectorAll('article').length===3")
    await until("document.querySelector('article[data-state=loading] progress')?.value>0")
    await click('.download-bulk')
    await until("document.querySelectorAll('article[data-state=paused]').length===2")
    await shot('paused-small')
    await click('.download-bulk')
    await until("document.querySelectorAll('article[data-state=loading]').length===1")
    console.log('PASS header + episode layout at six widths, pause/resume entire queue')
    win.setContentSize(1280,828)
    await shot('progress')
    await until("document.querySelectorAll('article[data-state=ready]').length===3")
    await shot('downloads')
    assert.equal(stats.peak,1)
    assert.equal((await state()).jobs.length,3)
    const saved=fs.readdirSync(path.join(folder,'Downloads'),{recursive:true})
    assert.equal(saved.filter(name=>name.endsWith('.mp4')).length,3)
    assert(!saved.some(name=>name.endsWith('.part')))
    for(const name of saved.filter(f=>f.endsWith('.json')))assert(!fs.readFileSync(path.join(folder,'Downloads',name),'utf8').includes('ticket='))
    console.log('PASS two selected episodes, one active transfer, no extra video copies, no playback links saved')
  } else if (upgrade) {
    const before=JSON.parse(fs.readFileSync(path.join(folder,'.upgrade-expected'),'utf8'))
    const after=await ui("window.kino.request('library')")
    assert.deepEqual(after.profiles,before.profiles)
    assert.equal(after.profile.id,before.profile.id)
    assert.deepEqual(Object.keys(after.lists[0].items),Object.keys(before.lists[0].items))
    assert.equal(after.history[0].url,before.history[0].url)
    assert.equal(after.history[0].episodes['1:1'].time,before.history[0].episodes['1:1'].time)
    assert.equal((await state()).jobs.length,3)
    console.log('PASS upgrade with two profiles, list, playback position and three offline files')
    await click('#downloads')
  } else {
    await until("!!document.querySelector('.travel-button')")
    await click('.travel-button')
    await until("!!document.querySelector('.last-trip button')")
    await click('.last-trip button')
    await until("!!document.querySelector('.travel-report .travel-ready')")
    console.log('PASS saved travel package rechecked without a catalog after offline restart')
    await click('#downloads')
  }
  await until("document.querySelectorAll('article[data-state=ready]').length===3")
  await until("[...document.querySelectorAll('.download-art img')].filter(i=>i.naturalWidth>0).length===3")
  await click('[data-filter=movies]')
  await click('article .primary')
  await wait(()=>media() && !media().isLoadingMainFrame() && media().executeJavaScript("document.querySelector('video').currentTime>1 && !document.querySelector('video').paused"),'video advances')
  const video=media()
  assert((await video.executeJavaScript("document.querySelector('video').currentSrc")).startsWith('file:'))
  if (!restart) {
    await video.executeJavaScript("document.querySelector('video').currentTime=8")
    await pause(1400)
  } else {
    assert(await video.executeJavaScript("document.querySelector('video').currentTime>7"))
    console.log('PASS offline playback and position restored across process restart without a catalog')
  }
  await video.executeJavaScript("document.querySelector('#back').click()")
  await until("!!document.querySelector('.download-row')")
  await shot(restart?'offline':'resume')
  if (upgrade && !restart) {
    const original=await ui("window.kino.request('library')")
    assert(original.history[0].episodes['1:1'].time>7)
    const call=(op,input)=>ui("window.kino.request("+JSON.stringify(op)+","+JSON.stringify(input)+")")
    await call('list-toggle',{list:'default',url:original.history[0].url})
    await call('profile-new',{name:'KinoTix QA'})
    const restored=await call('profile-select',{id:original.profile.id})
    assert.equal(restored.profiles.length,2)
    assert.equal(Object.keys(restored.lists[0].items).length,1)
    fs.writeFileSync(path.join(folder,'.upgrade-expected'),JSON.stringify(restored),{flag:'wx'})
    console.log('PASS previous version prepared the upgrade using public UI commands')
  }
  if (restart) {
    await click('[data-filter=all]')
    await click('[data-filter=series]')
    await click('article .primary')
    await wait(()=>media() && !media().isLoadingMainFrame() && media().executeJavaScript("document.querySelector('video').currentTime>1"),'episode loaded')
    const first=media()
    await first.executeJavaScript("document.querySelector('#next').click()")
    await wait(()=>media() && first!==media() && !media().isLoadingMainFrame() && media().executeJavaScript("document.querySelector('#title')?.textContent.includes('S1 F2') && document.querySelector('video').currentTime>.25"),'next downloaded episode')
    await media().executeJavaScript("document.querySelector('#back').click()")
    await until("!!document.querySelector('.download-row')")
    await click('[data-filter=all]')
    for(let i=3;i>0;i--) {
      await click('.remove-download')
      await click('.danger')
      await until("document.querySelectorAll('article').length==="+(i-1))
      await until("!document.querySelector('dialog[open]')")
    }
    assert.equal((await state()).jobs.length,0)
    assert.equal(fs.readdirSync(path.join(folder,'Downloads'),{recursive:true}).filter(name=>name.includes('.')).length,0)
    assert.equal(stats.requests,0)
    await shot('empty')
    console.log('PASS offline next, removal, zero leftover files, zero remote media requests')
  }
  const result = ['OK',process.platform,process.versions.electron].join(' ')
  if (process.env.QA_RESULT) require('node:fs').writeFileSync(process.env.QA_RESULT,result,{flag:'wx'})
  console.log(result)
}
const deadline=setTimeout(()=>app.exit(2),85000)
test().then(()=>{clearTimeout(deadline);server.close();app.quit()}).catch(error=>{console.error(error);app.exit(1)})
