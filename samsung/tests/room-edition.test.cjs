'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {createHash}=require('node:crypto')
const {launch,setup,randomUUID}=require('./harness.cjs')
const hash=value=>createHash('sha256').update(value).digest('hex')
let browser
before(async()=>{browser=await launch()})
after(async()=>browser?.close())

async function confirm(t,{card,detail,variant,extra,series=false}={}){
  const actor=randomUUID(),id=randomUUID(),messages=[]
  let media,ready=false,rev=1,started=false,at=0
  const attr=value=>value?' data-edition="'+value+'"':''
  const video=(name,height,cut)=>'<source src="https://media.example.org/'+name+'.webm" data-height="'+height+'"'+attr(cut)+'>'
  const films=[{name:'Probe',year:2024,imdb:'tt6550011',language:'de',genres:['Abenteuer'],series}]
  const env=await setup(browser,{actor,duration:12,films,catalog:{playerHosts:['catalog.example.org']},settings:{autoTrailer:false},
    catalogPage:(url,html)=>{
      if(url.pathname==='/')return html().replace('<a href','<a'+attr(card)+' href')
      if(url.pathname==='/play')return '<video>'+video('primary',720,variant)+(extra?video('other',360,extra):'')+'</video>'
      return html().replace('<h1>','<h1'+attr(detail)+'>').replaceAll('https://media.example.org/main-0.webm','https://catalog.example.org/play')
    },
    transport:async(type,p)=>{
      if(type==='profile')return {ok:true,events:[],more:false,cursor:0}
      if(p.op==='create')media=p.media
      if(p.op==='ready'){
        ready=p.ready
        messages.push({ready,duration:p.duration,edition:p.edition})
        rev++
      }
      if(p.op==='start'){started=true;at=Date.now()+150;rev++}
      return {ok:true,room:id,rev,media,mode:'watch',now:Date.now(),expires:Date.now()+3600000,host:true,
        code:'AAAAAAAAAAAA',position:0,at,playing:started,started,locked:false,
        members:[{host:true,me:true,ready,online:true},{host:false,ready:true,online:true}]}
    }
  })
  t.after(env.close)
  await env.card(0).click()
  await env.tap('together')
  await env.page.waitForFunction(()=>{
    const b=document.querySelector('[data-focus="room-ready"]')
    return b && b.getClientRects().length && !b.disabled
  })
  await env.tap('room-ready')
  await env.page.waitForFunction(()=>!document.querySelector('[data-focus="room-start"]').disabled)
  return {...env,messages}
}

for(const [what,fields,value] of [
  ['a confirmed catalog card with a sparse detail page',{card:'Kinofassung'},'kinofassung'],
  ['a more specific episode detail',{card:'Kinofassung',detail:"Director's Cut",series:true},'directorscut'],
  ['the explicit video version overriding the card',{card:'Kinofassung',variant:'Alternative Fassung'},'alternativefassung'],
  ['the video version when no catalog version exists',{variant:"Director’s Cut"},'directorscut']
]){
  test('Together reports the digest of '+what,async t=>{
    const {messages}=await confirm(t,fields)
    assert.deepEqual(messages,[{ready:true,duration:12,edition:hash(value)}])
  })
}

test('A source change sends the new cut even if both durations are exactly the same',async t=>{
  const env=await confirm(t,{card:'Kinofassung',variant:'Kinofassung',extra:'Director’s Cut'})
  await env.tap('room-start')
  await env.page.waitForFunction(()=>!document.querySelector('.player video').paused)
  await env.tap('quality')
  const option=env.key('quality:0:360:0')
  assert.match(await option.innerText(),/Director’s Cut/)
  await option.click()
  await env.page.waitForFunction(()=>{
    const v=document.querySelector('.player video')
    return v.currentSrc.endsWith('/other.webm') && !v.paused && v.readyState>=2
  })
  assert.deepEqual(env.messages.map(m=>m.edition),[hash('kinofassung'),hash('directorscut')])
})
