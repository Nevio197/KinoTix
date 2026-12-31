'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {launch,setup,movie}=require('./harness.cjs')
let browser
before(async()=>{movie(45,0);movie(56,90);browser=await launch()})
after(async()=>browser?.close())

const url=name=>'https://media.example.org/'+name+'.webm'
const initial=[
  {height:1080,url:url('1080'),source:0,group:'main',language:'de',edition:'Kino'},
  {height:720,url:url('720'),source:0,group:'main',language:'de',edition:'Kino'},
  {height:480,url:url('480'),source:0,group:'main',language:'de',edition:'Kino'}]
async function start(rows=initial) {
  const env=await setup(browser,{settings:{autoTrailer:false}})
  await env.page.evaluate(table=>{
    const now=performance.now.bind(performance)
    window.userClock=0
    window.speed=30
    Object.defineProperty(performance,'now',{value:()=>now()+window.userClock})
    Object.defineProperty(performance,'getEntriesByName',{value:()=>[]})
    Object.defineProperty(navigator,'connection',{get:()=>({downlink:window.speed})})
    KinoProvider.sources=async()=>table
  },rows)
  await env.card(0).click()
  await env.tap('play')
  await played(env.page,rows[0].url)
  return env
}
const played=(page,target)=>page.waitForFunction(src=>{
  const video=document.querySelector('.player video')
  return video && (!src || video.currentSrc===src) && video.currentTime>.08 && !video.paused && video.readyState>=2
},target)
const time=page=>page.locator('.player video').evaluate(video=>video.currentTime)
async function wait(page, speed=1){
  await page.evaluate(speed=>{
    window.userClock+=9200
    window.speed=speed
    document.querySelector('.player video').dispatchEvent(new Event('waiting'))
    window.userClock+=1400
  },speed)
}

test('Equivalent URLs have one stable source and honor a preferred alias within the initial grace period',async t=>{
  const {page,close}=await setup(browser,{settings:{autoTrailer:false}})
  t.after(close)
  const results=await page.evaluate(async()=>{
    const base='https://media.example.org/stream/'
    const episode={catalogId:'neutral',sources:[base+'0',base+'1']}
    const logs=[]
    for (const slow of [0,1]) for (const saved of [false,true]) {
      const trace=[]
      KinoTransport.request=async address=>{
        if(address.endsWith('/'+slow))await new Promise(resolve=>setTimeout(resolve,30))
        return {url:address,status:200,body:'<video src="https://media.example.org/feature.mp4" height="720"></video>'}
      }
      let finish
      const done=new Promise(resolve=>{finish=resolve})
      const rows=await KinoProvider.sources(episode,{preferredSource:saved?slow:undefined,preferredHeight:720,
        onUpdate:(list,more)=>{
          trace.push(list.map(r=>r.source))
          if(!more)finish()
        }})
      await done
      logs.push({slow,saved,trace,rows:rows.map(r=>[r.url,r.height,r.source])})
    }
    return logs
  })
  for (const {slow,saved,trace,rows} of results) {
    const selected=saved?slow:1-slow
    assert.deepEqual(rows,[['https://media.example.org/feature.mp4',720,selected]])
    assert.deepEqual(trace,saved?[[selected]]:[[selected],[selected]])
  }
})

test('The real player switches down after a stall and up one step after stable playback',async()=>{
  const {page,tap,key,requests,close}=await start()
  await tap('quality')
  await tap('quality:auto')
  assert.match(await key('quality').textContent(),/Auto/)
  const before=await time(page)
  await wait(page)
  await played(page,url('480'))
  assert.ok((await time(page))>=before-.1)
  await page.evaluate(()=>{window.speed=30;window.userClock+=15000})
  await page.waitForTimeout(900)
  assert.ok(!requests.includes('720.webm'))
  await page.evaluate(()=>{window.userClock+=40000})
  await played(page,url('720'))
  assert.equal(requests.filter(file=>file==='1080.webm').length,1)
  assert.equal(await page.locator('.player video').evaluate(v=>v.paused),false)
  await close()
})

test('An incompatible duration reverts without a switch loop',async()=>{
  const {page,tap,requests,close}=await start([initial[0],{...initial[2],url:url('other-duration')}])
  await tap('quality')
  await tap('quality:auto')
  await wait(page)
  await page.waitForRequest(url('other-duration'))
  await played(page,url('1080'))
  await wait(page)
  await page.waitForTimeout(1000)
  assert.equal(requests.filter(file=>file==='other-duration.webm').length,1)
  assert.equal(requests.filter(file=>file==='1080.webm').length,2)
  await close()
})

test('A real quality change rolls back if the track adapter reports a missing chosen audio or caption language',async t=>{
  for(const kind of ['audio','text']) {
    const {page,tap,requests,close}=await start([initial[0],initial[2]])
    t.after(close)
    await page.evaluate(kind=>{
      // The listing supplied identical language data. Simulate a decoder
      // discovering a different embedded track only after opening the file.
      KinoTracks.tracks=(video,field)=>field!==kind ? [] : [{
        index:0,lang:video.currentSrc.endsWith('/480.webm')?'de':'en',active:true
      }]
    },kind)
    await tap('quality')
    await tap('quality:auto')
    const lower=page.waitForRequest(url('480'))
    await wait(page)
    await lower
    await played(page,url('1080'))
    assert.equal(requests.filter(file=>file==='480.webm').length,1)
    assert.equal(requests.filter(file=>file==='1080.webm').length,2)
  }
})

test('The player retains manual quality and pause, even across the stall deadline',async()=>{
  const {page,tap,key,requests,close}=await start()
  await tap('pause')
  const position=await time(page)
  await tap('quality')
  await tap('quality:0:720:0')
  await page.waitForFunction(()=>document.querySelector('.player video').currentSrc.includes('720.webm') &&
    document.querySelector('.player video').readyState>=2)
  assert.equal(await page.locator('.player video').evaluate(video=>video.paused),true)
  assert.ok(Math.abs(await time(page)-position)<.25)
  await tap('pause')
  await played(page,url('720'))
  await page.waitForFunction(()=>document.querySelector('.player .overlay').hidden)
  await page.waitForTimeout(300)
  await page.clock.install()
  await page.locator('.player video').evaluate(v=>{v.playbackRate=0;v.dispatchEvent(new Event('waiting'))})
  await page.clock.fastForward(22000)
  await key('retry').waitFor()
  assert.match(await key('quality').textContent(),/720p/)
  assert.doesNotMatch(await key('quality').textContent(),/Auto/)
  assert.ok(!requests.includes('480.webm'))
  assert.equal(requests.filter(name=>name==='1080.webm').length,1)
  await close()
})

test('The automatic mode does not cross an edition, language, source or variant group',async()=>{
  const {page,tap,requests,close}=await start([
    initial[0],{...initial[1],edition:'Regie'}, {...initial[1],url:url('en'),language:'en'},
    {...initial[1],url:url('other-source'),source:1},{...initial[1],url:url('other-group'),group:'other'}])
  await tap('quality')
  await tap('quality:auto')
  await wait(page)
  await page.waitForTimeout(1500)
  assert.deepEqual(requests,['1080.webm'])
  await close()
})

test('The profile ranks working sources but never records private URLs, direct links or a local outage',async()=>{
  const {page,close}=await setup(browser)
  const result=await page.evaluate(async()=>{
    const title={language:'de',edition:'Kino'}
    const episode={catalogId:'neutral',sources:['https://a.example.org/first?token=test','https://b.example.org/second?auth=test']}
    const rows=episode.sources.map((url,source)=>({source,url,height:720,language:'de',edition:'Kino',group:'x'}))
    const saved={}
    const features={score(key,val){if(val)saved[key]=val;return {...saved[key]}}}
    const controller=new AbortController()
    const video=Object.assign(new EventTarget(),{paused:false,currentTime:0,videoHeight:720})
    const session={video,title,episode,requests:controller,playing:true,ready:true,qualityMode:'manual',
      seeking:()=>false,variants:rows}
    Math.random=()=>1
    let online=true
    Object.defineProperty(navigator,'onLine',{get:()=>online})
    let tick,stamp=1000
    const original=window.setInterval
    Object.defineProperty(performance,'now',{value:()=>stamp})
    window.setInterval=fn=>{tick=fn;return 0}
    const stat=KinoAdaptive.create({session,features,swap:()=>{throw Error('unexpected')}})
    window.setInterval=original
    await stat.prepare()
    stat.use(rows[0])
    online=false
    stat.failure()
    const outage=Object.keys(saved).length
    online=true
    stat.use(rows[0])
    stat.failure()
    const deferred=Object.keys(saved).length
    stat.use(rows[1])
    stamp+=350
    video.dispatchEvent(new Event('playing'))
    for(let i=0;i<15;i++){stamp+=1000;video.currentTime++;tick()}
    video.dispatchEvent(new Event('waiting'))
    stamp+=1400
    video.dispatchEvent(new Event('playing'))
    const preferred=await stat.prepare()
    const named=stat.first(rows,0).source
    const now=Date.now()
    const decayed=KinoCore.sourceScore({updated:now-60*86400000,failures:1},now)
    const fresh=KinoCore.sourceScore({updated:now,failures:1},now)
    controller.abort()
    return {saved,outage,deferred,preferred,named,decayed,fresh}
  })
  assert.equal(result.outage,0)
  assert.equal(result.deferred,0)
  assert.equal(result.preferred,1)
  assert.equal(result.named,0)
  assert.ok(result.decayed>result.fresh)
  assert.equal(Object.keys(result.saved).length,2)
  assert.ok(Object.keys(result.saved).every(id=>/^[a-f0-9]{64}$/.test(id)))
  assert.doesNotMatch(JSON.stringify(result.saved),/https?|token|auth|example|neutral/)
  const good=Object.values(result.saved).find(stat=>stat.success>0)
  assert.ok(good.wait>1 && good.startMs>100 && good.height===720 && good.stalls>0)
  await close()
})

test('A remembered manual resolution waits for a slow source and offers an explicit alternative when absent',async()=>{
  for (const late of [false,true]) {
    const {page,key,tap,card,requests,close}=await setup(browser,{settings:{autoTrailer:false}})
    await card(3).click()
    await key('episode:1:1').waitFor()
    await page.evaluate(()=>{
      const store=KinoLibrary.create()
      store.rememberPlayback(KinoFormats.titleID('neutral','/series/3'),{mode:'manual',height:720,source:0})
    })
    await page.reload()
    await card(3).click()
    await key('episode:1:1').waitFor()
    await page.evaluate(({late,rows})=>{
      KinoProvider.sources=async(_,options)=>{
        const fast=[rows[0]]
        options.onUpdate(fast,late)
        if (late) setTimeout(()=>options.onUpdate(rows,false),320)
        return fast
      }
    },{late,rows:initial})
    await tap('episode:1:1')
    if (late) {
      await played(page,url('720'))
      assert.ok(!requests.includes('1080.webm'))
    } else {
      await key('retry').waitFor()
      assert.equal(requests.length,0)
      assert.equal(await key('quality').isVisible(),true)
      await tap('quality')
      await tap('quality:0:1080:0')
      await key('pause').waitFor()
      assert.ok(await key('pause').isEnabled())
    }
    await close()
  }
})

test('AVPlay requests its adaptive policy and emits buffering and seek events through the adapter',async()=>{
  const {page,close}=await setup(browser)
  const observed=await page.evaluate(async()=>{
    let listener, state='NONE', settings
    window.webapis={avplay:{
      getState:()=>state,
      open:()=>{state='IDLE'},
      setStreamingProperty:(key,value)=>{settings=[key,value]},
      getStreamingProperty:name=>name==='CURRENT_BANDWIDTH'?'6500000':null,
      setDisplayRect(){},setDisplayMethod(){},setSilentSubtitle(){},
      setListener:v=>{listener=v},
      prepareAsync:success=>{state='READY';success()},
      getDuration:()=>60000,
      getTotalTrackInfo:()=>[],
      seekTo:(_,success)=>success(),play:()=>{state='PLAYING'},pause:()=>{state='PAUSED'},
      close:()=>{state='NONE'},stop:()=>{state='IDLE'}
    }}
    const video=KinoTracks.create()
    const seen=[]
    for(const event of ['loadedmetadata','canplay','waiting','playing','seeking','seeked'])video.addEventListener(event,()=>seen.push(event))
    video.adaptive=true
    video.src='https://media.example.org/stream.m3u8'
    video.load()
    await video.play()
    listener.onbufferingstart()
    listener.onbufferingcomplete()
    video.currentTime=20
    const result={settings,seen,bandwidth:video.bandwidth(),position:video.currentTime}
    video.close()
    return result
  })
  assert.equal(observed.settings[0],'ADAPTIVE_INFO')
  assert.match(observed.settings[1],/^STARTBITRATE=(LOWEST|AVERAGE)$/)
  assert.equal(observed.bandwidth,6500000)
  assert.equal(observed.position,20)
  assert.deepEqual(observed.seen,['loadedmetadata','playing','waiting','canplay','playing','seeking','seeked'])
  await close()
})
