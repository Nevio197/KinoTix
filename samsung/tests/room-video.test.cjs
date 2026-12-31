'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {generate,serve}=require('./room-mp4.cjs')
const {launch,setup,randomUUID}=require('./harness.cjs')
const movies=new Map()
let browser

before(async()=>{
  // Different durations catch attempts to use a rejected audio track as
  // the reference length for an otherwise valid replacement.
  movies.set('audio.mp4',generate('audio',9))
  movies.set('video.mp4',generate('video',15))
  browser=await launch()
})
after(async()=>browser?.close())

async function open(t,{video=false,alternate=false,native}={}){
  const actor=randomUUID(),id=randomUUID(),messages=[],requests=[]
  let media,ready=false,rev=0,source=video?'video':'audio'
  const env=await setup(browser,{actor,settings:{autoTrailer:false},
    catalogPage:(_url,html)=>html().replaceAll('/main-0.webm','/'+source+'.mp4'),
    transport:async(type,p)=>{
      if(type==='profile')return {ok:true,events:[],more:false,cursor:0}
      if(p.op==='create')media=p.media
      if(p.op==='ready'){
        ready=p.ready
        messages.push({ready,duration:p.duration})
        rev++
      }
      return {ok:true,room:id,rev,media,mode:'watch',now:Date.now(),expires:Date.now()+3600000,host:true,
        code:'AAAAAAAAAAAA',position:0,at:0,playing:false,started:false,locked:false,
        members:[{host:true,me:true,ready,online:true},{host:false,ready:true,online:true}]}
    }
  })
  t.after(env.close)
  const {page}=env
  await serve(page,movies,requests)
  if(native){
    await page.evaluate(async actor=>{
      const [item]=await KinoProvider.home()
      const key='kinotix.samsung.'+actor+'.v1'
      const data=JSON.parse(localStorage.getItem(key))
      data.playback={[item.url]:{samsung:true}}
      localStorage.setItem(key,JSON.stringify(data))
    },actor)
    await page.addInitScript(native=>{
      let state='NONE',stamp
      const api=window.nativeProbe={checked:0,loaded:0}
      const tracks=()=>{
        api.checked++
        if(native==='unknown')throw Error('unavailable')
        if(native==='audio'||native==='current')return [{type:'AUDIO',index:0}]
        if(native==='late'&&Date.now()-stamp<450)return []
        return [{type:'AUDIO',index:0},{type:'VIDEO',index:1}]
      }
      window.webapis={avplay:{
        getState:()=>state,open:()=>{state='IDLE';api.loaded++},setDisplayRect(){},
        setDisplayMethod(){},setSilentSubtitle(){},setListener(){},
        prepareAsync:success=>{state='READY';stamp=Date.now();success()},
        getDuration:()=>15000,getCurrentTime:()=>0,getTotalTrackInfo:tracks,
        getCurrentStreamInfo:()=>native==='current'?[{type:'VIDEO',index:1}]:[],
        play:()=>{state='PLAYING'},pause:()=>{state='PAUSED'},close:()=>{state='NONE'},stop:()=>{state='IDLE'}
      }}
    },native)
    await page.reload()
  }
  await page.evaluate(alternate=>{
    window.proofs=[]
    document.addEventListener('canplay',event=>{
      const v=event.target
      if(v.closest('.player'))proofs.push([v.duration,v.videoWidth,v.videoHeight])
    },true)
    if(alternate)KinoProvider.sources=async()=>['audio','video'].map((name,source)=>({
      source,height:source?360:720,url:'https://media.example.org/'+name+'.mp4'
    }))
  },alternate)
  await env.card(0).click()
  await env.tap('together')
  const outcome=async()=>{
    await page.waitForFunction(()=>['room-ready','room-resolve'].some(name=>{
      const key=document.querySelector('[data-focus="'+name+'"]')
      return key && key.getClientRects().length>0 && !key.disabled
    }))
    if(await env.key('room-ready').isEnabled()){
      await env.tap('room-ready')
      await page.waitForFunction(()=>!document.querySelector('[data-focus="room-start"]').disabled)
    }else{
      await page.waitForFunction(()=>/nicht verfügbar|Keine Videospur/.test(document.querySelector('.room-preparation')?.innerText))
      for(let i=0;i<30&&!messages.length;i++)await page.waitForTimeout(20)
    }
  }
  await outcome()
  return {...env,messages,requests,proofs:()=>page.evaluate(()=>proofs)}
}

async function rejected(env){
  assert.deepEqual(env.messages,[{ready:false,duration:undefined}])
  assert.equal(await env.key('room-ready').isDisabled(),true)
  assert.equal(await env.key('room-start').isDisabled(),true)
  assert.equal(await env.key('room-resolve').isVisible(),true)
  assert.match(await env.page.locator('.room-preparation').innerText(),/Keine Videospur/)
}

test('A seekable audio-only MP4 with a real duration cannot authorize a Together countdown',async t=>{
  const env=await open(t)
  assert.deepEqual(await env.proofs(),[[9,0,0]])
  await rejected(env)
})
test('A silent H.264 MP4 with a picture is accepted in the lobby',async t=>{
  const env=await open(t,{video:true})
  assert.deepEqual(await env.proofs(),[[15,128,72]])
  assert.deepEqual(env.messages,[{ready:true,duration:15}])
})
test('An audio-only MP4 can be replaced by a video of a different length before readiness',async t=>{
  const env=await open(t,{alternate:true})
  assert.deepEqual(await env.proofs(),[[9,0,0],[15,128,72]])
  assert.deepEqual(env.messages,[{ready:true,duration:15}])
})
test('A prepared AVPlay source with only AUDIO cannot make the room ready',async t=>{
  const env=await open(t,{native:'audio'})
  assert.equal(await env.page.evaluate(()=>nativeProbe.loaded),1)
  await rejected(env)
})
test('Unavailable AVPlay track information falls back to actual HTML video evidence',async t=>{
  const env=await open(t,{native:'unknown',video:true})
  assert.equal(await env.page.evaluate(()=>nativeProbe.loaded),1)
  assert.deepEqual(await env.proofs(),[[15,128,72]])
  assert.deepEqual(env.messages,[{ready:true,duration:15}])
})
test('An AVPlay VIDEO track can be reported after prepare without forcing a renderer switch',async t=>{
  const env=await open(t,{native:'late',video:true})
  assert.equal(await env.page.evaluate(()=>nativeProbe.loaded),1)
  assert.deepEqual(env.requests,[])
  assert.deepEqual(env.messages,[{ready:true,duration:15}])
})

test('An active AVPlay VIDEO stream remains valid when missing from the full track list',async t=>{
  const env=await open(t,{native:'current',video:true})
  assert.equal(await env.page.evaluate(()=>nativeProbe.loaded),1)
  assert.deepEqual(env.requests,[])
  assert.deepEqual(env.messages,[{ready:true,duration:15}])
})
