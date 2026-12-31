'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {launch,setup,movie,randomUUID}=require('./harness.cjs')
const library=require('../widget/film-data.json')
const potter=part=>{
  const {title,genres,imdb,year,runtime}=library.find(row=>row.collection==='Harry Potter' && row.part===part)
  return {name:title,imdb,year,runtime,genres,language:'de'}
}
const bad={...potter(3),name:'Shrek 2',explicitTrailer:true}
const film=(number,fields={})=>({...fields,year:2024,name:fields.name||'Reise '+number,
  imdb:'tt445000'+number,genres:['Science-Fiction','Abenteuer'],description:'Einfache Weltraumreise mit Astronauten.'})
let browser
before(async()=>{movie(45,0);browser=await launch()})
after(async()=>browser?.close())

test('Contradictory IMDb and exact title do not enable a preview or room but local playback survives',async t=>{
  const {page,card,key,tap,requests,close}=await setup(browser,{films:[bad,potter(1)]})
  t.after(close)
  await card(0).focus()
  await page.waitForTimeout(2250)
  assert.equal(await page.locator('.trailer-panel').count(),0)
  assert.deepEqual(requests,[])
  await card(0).click()
  await key('play').waitFor()
  await page.getByText(/Titelangaben widersprechen sich/).waitFor()
  assert.equal(await key('together').count(),0)
  assert.equal(await key('preview').count(),0)
  assert.equal(await page.locator('[data-focus^="parts:"]').count(),0)
  await tap('bookmark')
  const stored=await page.evaluate(()=>JSON.parse(localStorage.getItem('kinotix.samsung.guest.v1')).bookmarks[0])
  assert.equal(stored.identityConflict,true)
  assert.equal(stored.imdb,undefined)
  await tap('play')
  await page.waitForFunction(()=>document.querySelector('.player video')?.currentTime>1.3)
  await tap('pause')
  await page.keyboard.press('Escape')
  await key('play').waitFor()
  assert.ok(requests.some(r=>r==='main-0.webm'))
  assert.ok(!requests.some(r=>r.includes('trailer')))
  const history=await page.evaluate(()=>JSON.parse(localStorage.getItem('kinotix.samsung.guest.v1')).views)
  assert.equal(history[0].title.identityConflict,true)
  assert.equal(history[0].title.imdb,undefined)
})

test('Conflicting listing, link, year and multiple schema IDs are isolated from both sides of Together',async t=>{
  const films=[bad,film(1,{schemaImdb:'tt4450099'}),film(2,{detailImdb:'tt4450098'}),
    film(3,{otherIds:['tt4450097']}),film(4,{schemaYear:2010}),film(5,{series:true,schemaImdb:'tt4450096'}),potter(1)]
  const {page,card,key,close}=await setup(browser,{films,settings:{autoTrailer:false}})
  t.after(close)
  const result=await page.evaluate(async()=>{
    const signal=new AbortController().signal
    const guide=KinoTVGuide
    await guide.ready
    const list=await KinoProvider.home()
    const rows=[]
    for(const entry of list.slice(0,6)){
      const raw=await KinoProvider.detail(entry,{signal})
      const item=guide.enrich(raw)
      const ref={id:entry.imdb,alias:entry.imdb,season:entry.isSeries?1:0,episode:entry.isSeries?1:0}
      rows.push({conflict:item.identityConflict,marked:Boolean(item.collection || item.part || item.imdb),
        id:await guide.identity(raw),media:await guide.media(item,item.episodes[0]),
        verified:await guide.verify(entry,ref,signal),trailer:guide.hasTrailer(raw),
        streams:(await guide.trailers(raw,signal)).length})
    }
    const resolved=await guide.resolve({id:list[0].imdb,alias:list[0].imdb,season:0,episode:0},list[0],signal)
    return {rows,match:[...(await guide.matching()).keys()],resolved}
  })
  assert.equal(result.rows.length,6)
  for(const entry of result.rows) assert.deepEqual(entry,
    {conflict:true,marked:false,id:null,media:null,verified:null,trailer:false,streams:0})
  assert.deepEqual(result.match,[potter(1).imdb])
  assert.equal(result.resolved,null)
  await card(5).click()
  await key('play').waitFor()
  assert.equal(await key('episode-mode').count(),0)
  assert.equal(await key('together').count(),0)
})

for (const [source,fields] of [
  ['listing without IMDb',{listingName:'Shrek 2',imdb:null,detailImdb:potter(3).imdb}],
  ['schema with matching IMDb',{schemaName:'Shrek 2'}]
]) test('A different known film in the '+source+' cannot inherit a trailer, collection or room',async t=>{
  const films=[{...potter(3),...fields},
    {...potter(3),imdb:null,listingName:'Harry Potter and the Prisoner of Azkaban',detailImdb:potter(3).imdb}]
  const {page,card,key,close}=await setup(browser,{films,settings:{autoTrailer:false}})
  t.after(close)
  await card(0).click()
  await key('play').waitFor()
  await page.getByText(/Titelangaben widersprechen sich/).waitFor()
  for (const action of ['preview','together']) assert.equal(await key(action).count(),0)
  const details=await page.evaluate(async()=>{
    const rows=await KinoProvider.home()
    const result=[]
    for (const row of rows) {
      const item=KinoTVGuide.enrich(await KinoProvider.detail(row))
      result.push([!!item.collection,!!KinoTVGuide.hasTrailer(item),!!await KinoTVGuide.identity(item)])
    }
    return result
  })
  assert.deepEqual(details,[[false,false,false],[true,true,true]])
})

test('Verified collection parts stay available when another listing disagrees with its own detail',async t=>{
  const films=[potter(3),{...potter(2),schemaImdb:potter(4).imdb},potter(1),bad,potter(4)]
  const {page,card,close}=await setup(browser,{films,settings:{autoTrailer:false}})
  t.after(close)
  await card(0).click()
  const parts=page.locator('[data-focus^="parts:"]')
  await parts.first().waitFor()
  assert.deepEqual(await parts.locator('.caption').allTextContents(),['Teil 1 · 2001','Teil 4 · 2005'])
  assert.equal(await page.locator('.related-rows').getByText(/Shrek|Kammer des Schreckens/).count(),0)
})

test('A room alias for a different known film is rejected while a translated alias is accepted',async t=>{
  const {page,close}=await setup(browser,{films:[potter(3)],settings:{autoTrailer:false}})
  t.after(close)
  const result=await page.evaluate(async()=>{
    const signal=new AbortController().signal
    const [entry]=await KinoProvider.home()
    const verify=async title=>{
      const {alias}=await KinoCore.identity({title,year:2004},KinoFormats.sha256)
      return Boolean(await KinoTVGuide.verify(entry,{id:entry.imdb,alias,season:0,episode:0},signal))
    }
    return [await verify('Shrek 2'),await verify('Harry Potter and the Prisoner of Azkaban')]
  })
  assert.deepEqual(result,[false,true])
})

test('An account switch clears the invitation, inactive player and pending room response',async t=>{
  const current=randomUUID(),other=randomUUID(),room=randomUUID()
  let pending,recorded
  const touched=new Promise(resolve=>{recorded=resolve})
  const env=await setup(browser,{actor:current,settings:{autoTrailer:false},transport:async(kind,p)=>{
    if(kind==='profile') return {ok:true,events:[],more:false,cursor:0}
    const response={ok:true,room,rev:1,mode:'watch',now:Date.now(),expires:Date.now()+3600000,host:true,
      started:false,media:p.media,code:'AAAAAAAAAAAA',members:[{me:true,host:true,online:true,ready:false}]}
    if(p.op==='create')return response
    return new Promise(resolve=>{pending=()=>resolve(response);recorded()})
  }})
  t.after(env.close)
  await env.card(0).click()
  await env.tap('together')
  await env.page.locator('.party-invite strong').waitFor()
  await Promise.race([touched,new Promise((_,reject)=>{
    const timer=setTimeout(()=>reject(Error('Expected state poll')),5500)
    timer.unref()
  })])
  await env.page.evaluate(id=>window.testAccountChange({id}),other)
  pending()
  await env.tap('nav-together')
  await env.key('room-join').waitFor()
  assert.equal(await env.key('room-resume').count(),0)
  assert.equal(await env.key('room-code').inputValue(),'')
  assert.equal(await env.page.locator('.party-invite, .player video').count(),0)
  const account=await env.page.evaluate(id=>Object.keys(localStorage).filter(key=>key.includes(id))
    .map(key=>localStorage.getItem(key)).join(''),other)
  assert.ok(!account.includes(room) && !account.includes('AAAAAAAAAAAA'))
})

async function search(env,query){
  await env.key('search-input').fill(query)
  await env.tap('semantic-search')
  const results=env.page.locator('[data-focus^="semantic:"]')
  await results.first().waitFor()
  return (await results.locator('.title-text').allTextContents()).sort()
}

test('German audio, compact and compound durations and strict lower bounds filter the actual TV search',async t=>{
  const rows=[film(1,{language:'de',runtime:89}),film(2,{language:'de',runtime:90}),
    film(3,{language:'de',runtime:91}),film(4,{language:'en',runtime:85}),
    film(5,{originalLanguage:'de',runtime:88}),film(6,{language:'de'}),
    film(7,{language:'kein Deutsch',runtime:72}),film(8,{language:'English (Deutsch Untertitel)',runtime:75})]
  const env=await setup(browser,{films:rows,width:1280,height:720,settings:{autoTrailer:false}})
  t.after(env.close)
  await env.tap('nav-search')
  const ask=q=>search(env,'Wie Interstellar, mit deutscher Tonspur und '+q)
  for(const limit of ['höchstens 1h30min','maximal 1 Stunde 30 Minuten']){
    assert.deepEqual(await ask(limit),['Reise 1 (2024)','Reise 2 (2024)'])
  }
  assert.deepEqual(await ask('mehr als 90 Minuten'),['Reise 3 (2024)'])
  assert.deepEqual(await ask('länger als 90 Minuten'),['Reise 3 (2024)'])
  assert.deepEqual(await ask('unter 90 Minuten'),['Reise 1 (2024)'])
})

test('Excluded languages trigger a detail lookup and require a verified alternative audio track',async t=>{
  const rows=[film(1,{detailAudio:'Englisch',runtime:75}),film(2,{detailAudio:'Deutsch',runtime:78}),
    film(3,{originalLanguage:'Englisch',runtime:72}),film(4,{detailAudio:['de','en'],runtime:84}),
    film(5,{detailAudio:'de',runtime:80,schemaImdb:'tt4450099'})]
  const env=await setup(browser,{films:rows,settings:{autoTrailer:false}})
  t.after(env.close)
  await env.tap('nav-search')
  assert.deepEqual(await search(env,'Wie Interstellar, kein Deutsch'),['Reise 1 (2024)'])
  assert.deepEqual(await search(env,'Wie Interstellar, auf Deutsch'),['Reise 2 (2024)','Reise 4 (2024)'])
})
