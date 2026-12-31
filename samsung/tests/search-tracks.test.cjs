'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {launch,setup}=require('./harness.cjs')
let browser
before(async()=>{browser=await launch()})
after(async()=>browser?.close())

const film=(i,extra={})=>({name:'Weltraumreise '+i,year:2024,imdb:'tt65500'+String(i).padStart(2,'0'),
  genres:['Science-Fiction','Abenteuer'],description:'Einfache Weltraumreise mit Astronauten.',
  language:'Deutsch',runtime:85,...extra})

async function catalog(t,films,catalogPage){
  const env=await setup(browser,{films,duration:12,settings:{autoTrailer:false},catalogPage})
  t.after(env.close)
  return env
}
async function ask(env,query){
  const result=await env.page.evaluate(async query=>(await KinoTVGuide.search('Wie Interstellar, '+query,
    new AbortController().signal)).map(({item,reason})=>({index:Number(item.title.match(/reise (\d+)/)[1]),reason})),query)
  return result.sort((a,b)=>a.index-b.index)
}
const hits=async(env,q)=>(await ask(env,q)).map(row=>row.index)

test('Hard runtime limits recheck short, long, cached, missing and later corrected cards',async t=>{
  const films=[film(1,{detailRuntime:150}),film(2,{runtime:155,detailRuntime:89}),
    film(3,{detailRuntime:90}),film(4,{detailRuntime:120}),film(5,{detailRuntime:121}),
    film(6,{runtime:undefined}),film(7)]
  const calls=[]
  const env=await catalog(t,films,(url,html)=>{
    if(url.pathname!=='/')calls.push(url.pathname)
    return url.pathname==='/films/6'?'':html()
  })
  assert.deepEqual(await hits(env,'maximal 90 Minuten'),[2,3])
  assert.equal(calls.length,7)
  assert.deepEqual(await hits(env,'zwischen 90 Minuten und 120 Minuten'),[3,4])
  assert.deepEqual(await hits(env,'von 90 Minuten bis zwei Stunden'),[3,4])
  assert.deepEqual(await hits(env,'über 90 Minuten und unter 121 Minuten'),[4])
  films[0].detailRuntime=80
  films[1].detailRuntime=130
  assert.deepEqual(await hits(env,'unter 90 Minuten'),[1])
  await env.page.reload()
  assert.deepEqual(await hits(env,'unter 90 Minuten'),[1])
})

test('Unverified cards outside the detail budget cannot satisfy a runtime constraint',async t=>{
  const calls=[]
  const films=Array.from({length:18},(_,i)=>film(i+1,{detailRuntime:i===17?88:120}))
  const env=await catalog(t,films,(url,html)=>{
    if(url.pathname!=='/')calls.push(url.pathname)
    return html()
  })
  assert.deepEqual(await hits(env,'Weltraumreise 18 maximal 90 Minuten'),[18])
  assert.equal(calls.length,12)
})

test('Audio, captions, conflicting declarations and multiple exclusions stay independent',async t=>{
  const films=['Deutsch','English (Deutsch Untertitel)','Englisch mit deutschen Untertiteln','English',
    'Französisch','Spanisch',['Englisch','Deutsch'],'English','English','kein Deutsch'].map((detailAudio,i)=>film(i+1,{detailAudio}))
  const env=await catalog(t,films,(url,html)=>{
    let doc=html()
    if(url.pathname==='/films/7'||url.pathname==='/films/8')doc=doc.replace('"audioLanguage":','"subtitleLanguage":["German"],"audioLanguage":')
    if(url.pathname==='/films/8')doc=doc.replace('<h1>','<h1 data-subtitle-languages="kein Deutsch">')
    return doc
  })
  for(const query of ['auf Englisch mit deutschen Untertiteln','mit deutschen Untertiteln auf Englisch']) {
    const rows=await ask(env,query)
    assert.deepEqual(rows.map(row=>row.index),[2,3,8])
    assert.ok(rows.every(row=>/Englisch.*Untertitel auf Deutsch/.test(row.reason)))
  }
  assert.deepEqual(await hits(env,'auf Deutsch'),[1,7])
  assert.deepEqual(await hits(env,'auf Deutsch und Englisch'),[7])
  for(const request of ['kein Deutsch und kein Englisch','weder Deutsch noch Englisch','ohne deutsche und englische Tonspur'])
    assert.deepEqual(await hits(env,request),[5,6])
})

test('Series require declared availability for each episode, with separate runtime bounds',async t=>{
  const films=Array.from({length:5},(_,i)=>film(i+1,{series:i<4,episodes:['1-1','1-2'],runtime:30}))
  films[4].episodes=['1-1']
  const env=await catalog(t,films,(url,html)=>{
    const doc=html()
    if(!url.pathname.startsWith('/series/'))return doc
    const index=Number(url.pathname.split('/').pop())
    return doc.replace(/data-episode="1-(\d)"/g,(match,n)=>{
      const second=n==='2'
      const audio=index===1 && second?'Deutsch':'Englisch'
      const text=index===2 && second?'Spanisch':'Deutsch'
      const duration=index===3 && second?75:30
      return match+' data-audio-languages="'+audio+'" data-subtitle-languages="'+text+'" data-runtime="'+duration+'"'
    })
  })
  assert.deepEqual(await hits(env,'Serie auf Englisch'),[1,3,4])
  assert.deepEqual(await hits(env,'Serie auf Englisch mit deutschen Untertiteln'),[1,4])
  assert.deepEqual(await hits(env,'Serie auf Englisch mit deutschen Untertiteln maximal 45 Minuten'),[1])
  assert.deepEqual(await hits(env,'Serie über 40 Minuten'),[])
  assert.deepEqual(await hits(env,'Film auf Deutsch'),[5])
})

test('A requested language survives UI selection, best quality and failure of a matching source',async t=>{
  const films=[film(1,{language:['Deutsch','Englisch']})]
  const env=await catalog(t,films,(url,html)=>html().replace(/<button[^>]+>Abspielen<\/button>/,
    ['de','en','en'].map((code,index)=>'<button data-episode="1-1" data-language="'+code+
      '" data-source="https://media.example.org/'+code+index+'.webm">Abspielen</button>').join('')))
  await env.tap('nav-search')
  await env.key('search-input').fill('Wie Interstellar, auf Englisch')
  await env.tap('semantic-search')
  await env.page.locator('[data-focus^="semantic:"]').first().click()
  await env.tap('play')
  const active=index=>env.page.waitForFunction(i=>{
    const v=document.querySelector('.player video')
    return v?.currentSrc.endsWith('/en'+i+'.webm') && v.readyState>=2 && !v.paused
  },index)
  await active(1)
  await env.tap('quality')
  await env.tap('quality:best')
  await active(1)
  await env.page.locator('.player video').evaluate(v=>v.dispatchEvent(new Event('error')))
  await active(2)
  assert.ok(!env.requests.includes('de0.webm'))
})

test('A dual-language video cannot adapt to a rendition with just the default language',async t=>{
  const env=await catalog(t,[film(1)])
  const result=await env.page.evaluate(()=>{
    const source={source:1,group:'a',language:'de',languages:['de','en'],edition:'Kinofassung'}
    const mono={...source,languages:['de']}
    const both={...source,languages:['en','de'],edition:'Kino-Fassung'}
    return [KinoAdaptive.sameCut(source,mono),KinoAdaptive.sameCut(mono,source),KinoAdaptive.sameCut(source,both)]
  })
  assert.deepEqual(result,[false,false,true])
})
