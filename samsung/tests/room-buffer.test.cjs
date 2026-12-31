'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {launch,setup,randomUUID}=require('./harness.cjs')
const {interruptMovie,starved,assertStationary,resumeMovie}=require('./buffer-harness.cjs')
let browser
before(async()=>{browser=await launch()})
after(async()=>browser?.close())

async function click(env,key){
  await env.page.waitForFunction(name=>{
    const button=document.querySelector('[data-focus="'+name+'"]')
    return button && button.getClientRects().length && !button.disabled
  },key)
  await env.tap(key)
}

// Start from the regular Together UI, then make this participant a guest.
// Only an unlocked room with a current revision can use the sampled position.
async function room(t,options={}){
  const actor=randomUUID(),id=randomUUID(),ops=[]
  let media,started=false,ready=false,playing=false,at=0,position=0,rev=1,buffering=false
  const env=await setup(browser,{actor,settings:{autoTrailer:false},transport:async(type,p)=>{
    if(type==='profile')return {ok:true,events:[],more:false,cursor:0}
    const now=Date.now()
    const call={op:p.op,stamp:now,buffer:p.buffering,supplied:Object.hasOwn(p,'position'),ready:p.ready,
      revision:p.rev,sample:p.position,serverRevision:rev}
    ops.push(call)
    if(p.op==='create')media=p.media
    if(p.op==='ready'){
      ready=p.ready
      if(buffering){buffering=false;playing=true;at=now+700}
      rev++
    }
    if(p.op==='start'){started=playing=true;at=now+150;rev++}
    if(p.op==='state'&&options.holdPoll&&started&&now-at>1250){
      options.holdPoll=false
      await new Promise(done=>setTimeout(done,2400))
      rev++
    }
    if(p.op==='state' && buffering && Number.isFinite(options.hostSeek)) {
      position=options.hostSeek
      at=now
      rev++
      delete options.hostSeek
    }
    if(p.op==='buffer'){
      if(p.buffering && playing){
        position+=Math.max(0,now-at)/1000
        if(options.unlocked&&p.rev===rev&&p.position>=position-3&&p.position<=position)position=p.position
      }
      buffering=p.buffering
      playing=!buffering
      at=now+(playing?700:0)
      rev++
      call.anchor=position
      if(options.dropFirst && p.buffering && ops.filter(event=>event.buffer).length===1)throw Error('offline')
    }
    return {ok:true,rev,room:id,mode:'watch',now:Date.now(),expires:Date.now()+3600000,host:!started,locked:started&&!options.unlocked,
      started,playing,position,at,media,code:'AAAAAAAAAAAA',members:[
        {me:true,host:!started,online:true,ready,buffering},{host:started,online:true,ready:true}]}
  }})
  t.after(env.close)
  return {...env,ops,actor}
}

async function start(env){
  await env.card(0).click()
  for (const key of ['together','room-ready','room-start'])await click(env,key)
}

function reports(env){
  assert.ok(!env.ops.some(row=>row.op==='seek'))
  const sent=env.ops.filter(row=>row.op==='buffer')
  assert.ok(sent.every(row=>row.buffer ? Number.isSafeInteger(row.revision) && Number.isFinite(row.sample) :
    !row.supplied && row.revision===undefined))
  return sent
}

async function buffered(env){
  await env.page.waitForFunction(()=>document.querySelector('.room-state')?.textContent.includes('Der Raum wartet'))
}
async function resumed(env){
  await env.page.waitForFunction(()=>{
    const v=document.querySelector('.player video')
    return v && !v.paused && !v.seeking && v.currentTime>1 && v.readyState>=3 &&
      !document.querySelector('.room-state')?.textContent.includes('Der Raum wartet')
  })
}

test('A real MSE starvation freezes drift correction and the guest resumes at the server anchor',async t=>{
  const env=await room(t)
  await interruptMovie(env)
  await start(env)
  const first=await starved(env)
  await buffered(env)
  const [pause]=reports(env)
  assert.ok(pause.buffer)
  assert.equal(pause.revision,3)
  assert.ok(Math.abs(pause.sample-first.position)<.08)
  assert.ok(pause.anchor-pause.sample>.35)
  assert.ok(pause.stamp-first.stamp>=500 && pause.stamp-first.stamp<1150)
  await env.page.waitForTimeout(1000)
  await assertStationary(env)
  assert.equal(reports(env).length,1)
  await resumeMovie(env)
  await resumed(env)
  const events=await env.page.evaluate(()=>stallProbe.events.slice(stallProbe.events.indexOf(stallProbe.first)))
  const recovered=events.find(event=>event.name==='canplay')
  const seek=events.find(event=>event.name==='seeking')
  const end=events.find(event=>event.name==='seeked')
  assert.ok(recovered && seek && end && seek.stamp>=recovered.stamp)
  assert.ok(Math.abs(seek.position-pause.anchor)<.1)
  const messages=reports(env)
  assert.deepEqual(messages.map(row=>row.buffer),[true,false])
  assert.ok(messages[1].stamp>=end.stamp)
  assert.ok(messages[1].anchor-first.position<1.2)
})

test('A permitted stall report preserves the last frame and needs no recovery seek',async t=>{
  const env=await room(t,{unlocked:true})
  await interruptMovie(env)
  await start(env)
  const first=await starved(env)
  await buffered(env)
  const [pause]=reports(env)
  assert.equal(pause.revision,pause.serverRevision)
  assert.ok(Math.abs(pause.sample-first.position)<.08)
  assert.equal(pause.anchor,pause.sample)
  await resumeMovie(env)
  await resumed(env)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true,false])
  assert.ok(!await env.page.evaluate(()=>stallProbe.events.slice(stallProbe.events.indexOf(stallProbe.first))
    .some(event=>event.name==='seeking')))
})

test('A delayed poll cannot relabel a queued stall sample with a newer revision',async t=>{
  const env=await room(t,{unlocked:true,holdPoll:true})
  await interruptMovie(env)
  await start(env)
  const first=await starved(env)
  await buffered(env)
  const [pause]=reports(env)
  assert.equal(pause.revision,3)
  assert.equal(pause.serverRevision,4)
  assert.ok(Math.abs(pause.sample-first.position)<.08)
  assert.ok(pause.anchor>pause.sample+.5)
  await resumeMovie(env)
  await resumed(env)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true,false])
})

test('A short gap below the threshold needs neither a seek nor a room pause',async t=>{
  const env=await room(t)
  await interruptMovie(env)
  await start(env)
  await starved(env)
  await env.page.waitForTimeout(170)
  await resumeMovie(env)
  await resumed(env)
  await env.page.waitForTimeout(900)
  assert.deepEqual(reports(env),[])
  assert.ok(!await env.page.evaluate(()=>stallProbe.events.slice(stallProbe.events.indexOf(stallProbe.first))
    .some(event=>event.name==='seeking')))
})

test('An explicit host seek still takes precedence while a locked guest has no data',async t=>{
  const env=await room(t,{hostSeek:12})
  await interruptMovie(env)
  await start(env)
  await starved(env)
  await buffered(env)
  await env.page.waitForFunction(()=>stallProbe.events.some(row=>row.name==='seeking' && Math.abs(row.position-12)<.1))
  assert.deepEqual(reports(env).map(row=>row.buffer),[true])
  await resumeMovie(env)
  await resumed(env)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true,false])
  assert.equal(reports(env)[1].anchor,12)
})

test('A quality fallback during starvation revalidates the new source without trapping the room',async t=>{
  const env=await room(t)
  await interruptMovie(env)
  await env.page.evaluate(()=>{
    KinoProvider.sources=async()=>[0,1].map(source=>({source,height:source?480:720,
      url:'https://media.example.org/main-'+source+'.webm'}))
  })
  await start(env)
  await starved(env)
  await buffered(env)
  await env.page.evaluate(()=>document.querySelector('.player video').dispatchEvent(new Event('error')))
  await resumed(env)
  assert.ok(env.requests.includes('main-1.webm'))
  assert.equal(env.ops.filter(row=>row.op==='ready' && row.ready).length,2)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true])
  const position=await env.page.evaluate(()=>document.querySelector('.player video').currentTime)
  assert.ok(Math.abs(position-reports(env)[0].anchor)<.5)
})

test('A lost pause acknowledgement does not clear a guest flag before its stream recovers',async t=>{
  const env=await room(t,{dropFirst:true})
  await interruptMovie(env)
  await start(env)
  await starved(env)
  await buffered(env)
  await assertStationary(env)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true])
  await resumeMovie(env)
  await resumed(env)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true,false])
})

test('The AVPlay adapter holds through repeated buffer starts and waits for completion before realignment',async t=>{
  const env=await room(t)
  const {page,actor}=env
  await page.evaluate(async actor=>{
    const [item]=await KinoProvider.home()
    const key='kinotix.samsung.'+actor+'.v1'
    const data=JSON.parse(localStorage.getItem(key))
    data.playback={[item.url]:{samsung:true}}
    localStorage.setItem(key,JSON.stringify(data))
  },actor)
  await page.addInitScript(()=>{
    let listener, state='NONE', time=0, starved=false
    const probe=window.nativeProbe={seeks:[],paused:true,time:0,
      block(){starved=true;listener.onbufferingstart()},
      release(){starved=false;listener.onbufferingcomplete()}}
    setInterval(()=>{
      const stamp=performance.now()
      if(state==='PLAYING' && !starved){
        probe.time+=stamp-time
        listener.oncurrentplaytime(probe.time)
      }
      time=stamp
    },35)
    window.webapis={avplay:{
      getState:()=>state,open:()=>{state='IDLE'},setStreamingProperty(){},
      setDisplayRect(){},setDisplayMethod(){},setSilentSubtitle(){},
      setListener:v=>{listener=v},prepareAsync:success=>{state='READY';success()},
      getDuration:()=>45000,getCurrentTime:()=>probe.time,getTotalTrackInfo:()=>[{type:'VIDEO',index:0}],
      seekTo:(ms,success)=>{
        probe.seeks.push(ms)
        listener.onbufferingstart()
        setTimeout(()=>{probe.time=ms;success();listener.onbufferingcomplete()},60)
      },
      play:()=>{state='PLAYING';time=performance.now();probe.paused=false},
      pause:()=>{state='PAUSED';probe.paused=true},close:()=>{state='NONE'},stop:()=>{state='IDLE'}
    }}
  })
  await page.reload()
  await start(env)
  await page.waitForFunction(()=>nativeProbe.time>500)
  await page.evaluate(()=>nativeProbe.block())
  await page.waitForTimeout(360)
  await page.evaluate(()=>nativeProbe.block())
  await buffered(env)
  await page.waitForTimeout(750)
  assert.deepEqual(await page.evaluate(()=>nativeProbe.seeks),[])
  const [pause]=reports(env)
  assert.ok(pause.buffer)
  await page.evaluate(()=>nativeProbe.release())
  await page.waitForFunction(()=>!nativeProbe.paused && nativeProbe.seeks.length===1 && nativeProbe.time>nativeProbe.seeks[0]+300)
  const [seek]=await page.evaluate(()=>nativeProbe.seeks)
  assert.ok(Math.abs(seek/1000-pause.anchor)<.05)
  assert.deepEqual(reports(env).map(row=>row.buffer),[true,false])
})
