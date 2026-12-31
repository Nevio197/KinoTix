'use strict'
const {test,before,after}=require('node:test')
const assert=require('node:assert/strict')
const {launch,setup}=require('./harness.cjs')
const potter=require('../widget/film-data.json').find(f=>f.imdb==='tt0304141')
const host='https://catalog.example.org'
const path='/films/harry-potter-und-der-gefangene-von-askaban-2004'
let browser
before(async()=>{browser=await launch()})
after(async()=>browser?.close())

async function catalog(t){
  const film={name:potter.title,listingName:'Shrek 2',year:2004,detailImdb:potter.imdb,genres:potter.genres}
  const control={film,missing:false,offline:false}
  const env=await setup(browser,{films:[film],settings:{autoTrailer:false},
    catalog:{index:host+'/map.xml'},
    catalogPage:async(url,html)=>{
      if(url.pathname==='/map.xml')return '<urlset><url><loc>'+host+path+'</loc></url></urlset>'
      if(url.pathname==='/')return control.offline ? '' : control.missing ? '<main id="catalog"></main>':
        html().replace('/films/0',path)
      return url.pathname===path ? html('/films/0') : ''
    }})
  t.after(env.close)
  return {...env,control}
}

async function sitemapDetail(page,refresh=false) {
  return page.evaluate(async refresh=>{
    const G=KinoTVGuide,P=KinoProvider,S=()=>new AbortController().signal
    const [index]=await P.search('Harry Potter')
    const item=G.enrich(await P.detail(index,{refresh}))
    const remote={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
    return {conflict:!!item.identityConflict,trailer:G.hasTrailer(item),collection:item.collection||null,
      id:(await G.identity(item))?.id||null,verified:!!await G.verify(index,remote,S()),
      resolved:!!await G.resolve(remote,index,S())}
  },refresh)
}
const blocked={conflict:true,trailer:false,collection:null,id:null,verified:false,resolved:false}
const allowed={conflict:false,trailer:true,collection:'Harry Potter',id:'tt0304141',verified:true,resolved:true}

test('A direct sitemap selection and repeated refresh cannot bypass the list for the same catalog URL',async t=>{
  const {page,key,tap}=await catalog(t)
  const [same,listing,index]=await page.evaluate(async()=>{
    const [list]=await KinoProvider.home(),[hint]=await KinoProvider.search('Harry Potter')
    return [list.url===hint.url,[list.title,list.year],hint.title]
  })
  assert.equal(same,true)
  assert.deepEqual(listing,['Shrek 2',2004])
  assert.match(index,/Harry potter/)
  await tap('nav-search')
  await key('search-input').fill('Harry Potter')
  await page.locator('[data-focus^="suggest:"]').first().click()
  await key('play').waitFor()
  await page.getByText('Die Titelangaben widersprechen sich.',{exact:false}).waitFor()
  for(const name of ['preview','together']) assert.equal(await key(name).count(),0)
  assert.deepEqual(await sitemapDetail(page),blocked)
  assert.deepEqual(await sitemapDetail(page,true),blocked)
  const inventory=await page.evaluate(async()=>[(await KinoTVGuide.available()).length,(await KinoTVGuide.matching()).size])
  assert.deepEqual(inventory,[0,0])
})

test('A proven discrepancy survives restart, a missing card and errors, then releases only after a real correction',async t=>{
  const {page,card,key,tap,control}=await catalog(t)
  await card(0).click()
  await key('play').waitFor()
  await tap('bookmark')
  const saved=async()=>page.evaluate(()=>localStorage.getItem('kinotix.samsung.catalog-disputes.v1'))
  const recorded=await saved()
  assert.match(recorded,/^\[\["[a-f0-9]{64}","card"\]\]$/)
  control.missing=true
  await page.reload()
  await page.locator('[data-focus^="my-list:"]').first().waitFor()
  assert.deepEqual(await sitemapDetail(page,true),blocked)
  assert.equal(await saved(),recorded)
  control.offline=true
  assert.deepEqual(await sitemapDetail(page,true),blocked)
  assert.equal(await saved(),recorded)
  control.offline=control.missing=false
  control.film.listingName=potter.names[0]
  await page.locator('[data-focus^="my-list:"]').first().click()
  await key('play').waitFor()
  await key('preview').waitFor()
  await key('together').waitFor()
  assert.equal(await saved(),null)
  assert.deepEqual(await sitemapDetail(page,true),allowed)
  await page.reload()
  await card(0).waitFor()
  assert.deepEqual(await sitemapDetail(page),allowed)
})

test('A later changed card blocks a previously valid room until the catalog confirms its identity again',async t=>{
  const {page,control}=await catalog(t)
  const verify=()=>page.evaluate(async()=>{
    const [index]=await KinoProvider.search('Harry Potter')
    return !!await KinoTVGuide.verify(index,{id:'tt0304141',alias:'tt0304141',season:0,episode:0},
      new AbortController().signal)
  })
  control.film.listingName=potter.title
  assert.equal(await verify(),true)
  control.film.listingName='Shrek 2'
  assert.equal(await verify(),false)
  control.missing=true
  assert.equal(await verify(),false)
  control.missing=false
  control.film.listingName=potter.names[0]
  assert.equal(await verify(),true)
})

test('An older delayed detail response cannot replace a newer catalog identity',async t=>{
  const {page,control}=await catalog(t)
  control.film.listingName=potter.title
  await page.reload()
  const answers=await page.evaluate(async()=>{
    const P=KinoProvider,G=KinoTVGuide
    const [first]=await P.home()
    const original=KinoTransport.request
    let release,send
    const hold=new Promise(resolve=>{release=resolve})
    const started=new Promise(resolve=>{send=resolve})
    let count=0
    KinoTransport.request=async(url,q)=>{
      const response=await original(url,q)
      if(!url.includes('/films/'))return response
      if(++count===1){send();await hold;return response}
      return {...response,body:response.body.replaceAll('tt0304141','tt0298148')}
    }
    const delayed=P.detail(first,{background:true})
    await started
    const fresh=await P.detail(first,{refresh:true})
    release()
    const late=await delayed
    const cached=(await P.inventory())[0]
    return [fresh,late,cached].map(item=>G.enrich(item).identityConflict)
  })
  assert.deepEqual(answers,[true,true,true])
})

const journey=(i,detailAudio)=>({name:'Reise '+i,year:2024,imdb:'tt445000'+i,genres:['Science-Fiction','Abenteuer'],
  description:'Einfache Weltraumreise mit Astronauten.',runtime:89,language:'Deutsch',detailAudio})
async function search(env,query,empty=false){
  await env.key('search-input').fill(query)
  await env.tap('semantic-search')
  const cards=env.page.locator('[data-focus^="semantic:"]')
  if(empty) await env.page.getByText('Kein bestätigter Treffer',{exact:true}).waitFor()
  else await cards.first().waitFor()
  return (await cards.locator('.title-text').allTextContents()).sort()
}

test('German card and explicit negative detail give no result before or after selection and restart',async t=>{
  const film=journey(1,'kein Deutsch')
  const env=await setup(browser,{films:[film],settings:{autoTrailer:false}})
  t.after(env.close)
  const query='Wie Interstellar, mit deutscher Tonspur'
  await env.tap('nav-search')
  assert.deepEqual(await search(env,query,true),[])
  const language=await env.page.evaluate(async()=>{
    const [card]=await KinoProvider.home()
    const detail=await KinoProvider.detail(card)
    return [card.language,detail.language,detail.languages]
  })
  assert.deepEqual(language,['de','',[]])
  await env.tap('nav-home')
  await env.card(0).click()
  await env.key('play').waitFor()
  await env.page.reload()
  await env.tap('nav-search')
  assert.deepEqual(await search(env,query,true),[])
  film.detailAudio='Deutsch'
  assert.deepEqual(await search(env,query),['Reise 1 (2024)'])
  film.detailAudio='kein Deutsch'
  assert.deepEqual(await search(env,query,true),[])
})

test('An explicit audio exclusion on the heading also invalidates a positive schema audio claim',async t=>{
  const env=await setup(browser,{films:[journey(1,'Deutsch')],settings:{autoTrailer:false},
    catalogPage:(_url,html)=>html().replace('<h1>','<h1 data-audio-languages="kein Deutsch">')})
  t.after(env.close)
  await env.tap('nav-search')
  assert.deepEqual(await search(env,'Wie Interstellar, auf Deutsch',true),[])
})

test('Hard language filters require a verified alternative and exclude missing or contradictory details',async t=>{
  const films=['kein Deutsch','Englisch','Deutsch',['Englisch','kein Deutsch'],
    ['Deutsch','kein Deutsch'],'Deutsch Untertitel','Deutsch'].map((value,i)=>journey(i+1,value))
  const env=await setup(browser,{films,settings:{autoTrailer:false},
    catalogPage:(url,html)=>url.pathname==='/films/6'?'':html()})
  t.after(env.close)
  await env.tap('nav-search')
  assert.deepEqual(await search(env,'Wie Interstellar, mit deutscher Tonspur'),['Reise 3 (2024)'])
  assert.deepEqual(await search(env,'Wie Interstellar, kein Deutsch'),['Reise 2 (2024)','Reise 4 (2024)'])
})
