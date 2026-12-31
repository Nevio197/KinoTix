const assert = require('node:assert/strict')
const {EventEmitter} = require('node:events')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const {test} = require('node:test')
const {openCatalog} = require('../app/catalog.cjs')
const {titleID} = require('../app/catalog-format.cjs')
const {browserCheck,checkSource} = require('../app/source-check.cjs')
const fixture = require('../examples/katalog.json')
const {readSitemap}=require('../app/catalog-sitemap.cjs')

function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-catalog-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return openCatalog(dir,{detectBlock:()=>false,...options})
}

test('A verified listing can supply a missing cut without replacing actual detail data',async t=>{
  const film={title:'Bergpfad',imdb:'tt0001111',year:2025}
  const listing={...film,url:fixture.origin+'/film/bergpfad',edition:'Kino'}
  const detail={...film,episodes:[{season:1,episode:1,sources:['https://video.example.org/cut.mp4']}]}
  const catalog=setup(t,{
    makeParser:()=>({async loadURL(){},isDestroyed:()=>false,close(){},
      async executeJavaScriptInIsolatedWorld(_,scripts) {
        return scripts[0].code.includes('"FILMS"')?{ready:true,items:[listing]}:{ready:true,...detail}
      }}),
    makeView:()=>assert.fail('unexpected navigation'),
    fetcher:async address=>new Response(address===fixture.origin+'/'?'FILMS':'DETAIL',
      {headers:{'content-type':'text/html'}}),
  })
  catalog.importSource(fixture)
  const card=(await catalog.home())[0].items[0]
  const play=async()=> (await catalog.playback(card.url,1,1)).title
  assert.equal((await catalog.detail(card.url)).edition,'Kino')
  assert.equal((await play()).edition,'Kino')
  assert.equal((await play()).edition,'Kino')
  detail.edition='Verlängert'
  catalog.refreshDetail(card.url)
  assert.equal((await play()).edition,'Verlängert')
  delete detail.edition
  detail.imdb='tt0002222'
  catalog.refreshDetail(card.url)
  const changed=await play()
  assert.equal(changed.edition,undefined)
  assert(changed.identityConflict)
})

test('a reused catalog address cannot associate two different verified films or keep stale positive audio',async t=>{
  const {createDiscovery,ids}=require('../app/discovery.cjs')
  const {trailerInfo}=require('../app/previews.cjs')
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-conflict-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const pathname='/film/harry-potter-und-der-gefangene-von-askaban-2004'
  const url=titleID(fixture.id,pathname)
  const listing={title:'Shrek 2',year:2004,language:'Deutsch',url:fixture.origin+pathname}
  const source='https://video.example.org/file.mp4'
  const detail={title:'Harry Potter und der Gefangene von Askaban',year:2004,imdb:'tt0304141',language:'English',
    episodes:[{season:1,episode:1,sources:[source]}]}
  const read=()=>openCatalog(folder,{
    detectBlock:()=>false,
    makeParser:()=>({
      async loadURL(){},isDestroyed:()=>false,close(){},
      async executeJavaScriptInIsolatedWorld(_,scripts) {
        return scripts[0].code.includes('"TEST_LISTING"') ? {ready:true,items:[listing]}:{ready:true,...detail}
      }
    }),
    makeView:()=>assert.fail('unexpected navigation'),
    fetcher:async address=>address===source ? new Response('video',{headers:{'content-type':'video/mp4'}}) :
      address===fixture.index?new Response('<urlset><url><loc>'+listing.url+'</loc></url></urlset>'):
      new Response(address===fixture.origin+'/'?'TEST_LISTING':'TEST_DETAIL',
        {headers:{'content-type':'text/html'}}),
  })
  const profile={history:{},lists:[]}
  let catalog=read()
  const makeDiscovery=()=>createDiscovery({media:{all:()=>[]},catalog,library:{profile:()=>profile},getTitle:catalog.detail})
  let discovery=makeDiscovery()
  catalog.importSource(fixture)
  const original=(await catalog.home())[0].items[0]
  assert.equal(ids(original).id,'tt0298148')
  const index=(await catalog.searchResults('askaban')).items[0]
  assert.equal(index.url,original.url)
  const unexpected=await discovery.hints(index)
  for(const row of [unexpected,await catalog.detail(url),(await catalog.playback(url,1,1)).title,
    (await catalog.home())[0].items[0],catalog.localSearchRows()[0],(await catalog.availableRows())[0],
    (await catalog.searchResults('Shrek')).items[0],(await discovery.rows())[0],catalog.listedTitle(original),
    (await catalog.searchResults('askaban')).items[0]]){
    assert(row.identityConflict, JSON.stringify(row))
    assert.equal(ids(row).id,null)
    assert.equal(trailerInfo(row),null)
  }
  assert.equal((await discovery.candidates()).size,0)
  assert.equal(await discovery.select(ids(original),original),null)
  assert.equal(await discovery.select(ids(detail)),null)
  assert.equal((await discovery.smartSearch('Filme auf Deutsch')).results.length,0)
  assert.equal((await catalog.playback(url,1,1)).episode.sources[0].variants[0].url,source)
  catalog=read()
  discovery=makeDiscovery()
  assert(catalog.shelfRows()[0].items[0].identityConflict)
  assert((await catalog.home())[0].items[0].identityConflict)
  assert((await catalog.searchResults('askaban')).items[0].identityConflict)
  assert.equal((await discovery.candidates()).size,0)
  assert((await catalog.detail(url)).identityConflict)
  // Reload the source with the corrected address and a stricter audio declaration.
  detail.title='Shrek 2'
  detail.imdb='tt0298148'
  detail.language='kein Deutsch'
  catalog.refreshDetail(url)
  const fixed=await discovery.hints(original)
  assert.equal(ids(fixed).id,'tt0298148')
  assert(!fixed.identityConflict)
  assert.deepEqual([...(await discovery.candidates()).keys()],['tt0298148'])
  assert.equal((await discovery.smartSearch('Filme auf Deutsch')).results.length,0)
  assert.equal((await discovery.rows(false))[0].language,'kein Deutsch')
  assert.equal((await catalog.searchResults('Shrek')).items[0].language,'kein Deutsch')
  assert(!read().shelfRows()[0].items[0].identityConflict)
})

function changingCatalog(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-rotating-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const pathname='/film/programm'
  const url=titleID(fixture.id,pathname)
  const card={url:fixture.origin+pathname,title:'Shrek 2',year:2004,language:'Deutsch'}
  const page={title:'Harry Potter und der Gefangene von Askaban',year:2004,imdb:'tt0304141',language:'English',
    episodes:[{season:1,episode:1,sources:['https://video.example.org/item.mp4']}]}
  const data={cards:[card],page,card,url}
  data.reopen=()=>openCatalog(dir,{
    detectBlock:()=>false,knownTitles:()=>[{...card,url}],makeView:()=>assert.fail('unexpected web view'),
    makeParser:()=>({
      async loadURL(){},isDestroyed:()=>false,close(){},
      async executeJavaScriptInIsolatedWorld(_,scripts) {
        return scripts[0].code.includes('"FILMS"') ? {ready:true,items:data.cards} : {ready:true,...data.page}
      }
    }),
    fetcher:async address=>{
      if(address===fixture.index)return new Response('<urlset><url><loc>'+card.url+'</loc></url></urlset>')
      if(address===fixture.origin+'/' && data.offline)return new Response(null,{status:503})
      return new Response(address===fixture.origin+'/'?'FILMS':'DETAIL',{headers:{'content-type':'text/html'}})
    }
  })
  data.catalog=data.reopen()
  data.catalog.importSource(fixture)
  return data
}

test('a saved title opened before loading the first home row checks the current film identity',async t=>{
  const {catalog,url}=changingCatalog(t)
  assert.equal((await catalog.detail(url)).identityConflict,true)
  assert.equal((await catalog.playback(url,1,1)).title.identityConflict,true)
})

test('a disappearing home card cannot clear a conflict via sitemap, detail, history or restart',async t=>{
  const f=changingCatalog(t)
  await f.catalog.home()
  assert.equal((await f.catalog.detail(f.url)).identityConflict,true)
  f.cards=[{...f.card,url:fixture.origin+'/film/anders'}]
  const next=f.reopen()
  await next.home()
  for(const catalog of [next,f.reopen()]) {
    assert.equal((await catalog.searchResults('programm')).items[0].identityConflict,true)
    assert.equal(catalog.localSearchRows().find(row=>row.url===f.url).identityConflict,true)
    assert.equal((await catalog.availableRows()).find(row=>row.url===f.url).identityConflict,true)
    assert.equal((await catalog.detail(f.url)).identityConflict,true)
    assert.equal((await catalog.playback(f.url,1,1)).episode.sources.length,1)
  }
  Object.assign(f.page,{title:f.card.title,imdb:'tt0298148'})
  f.cards=[f.card]
  f.offline=true
  const restored=f.reopen()
  await restored.home()
  assert.equal((await restored.detail(f.url)).identityConflict,true)
  f.offline=false
  await restored.home()
  assert.equal((await restored.detail(f.url)).identityConflict,true)
  restored.refreshDetail(f.url)
  assert(!(await restored.detail(f.url)).identityConflict)
  assert(!(await f.reopen().detail(f.url)).identityConflict)
})

test('contradictory duplicate cards stay blocked even when the detail matches the first one',async t=>{
  const {card,catalog,url,cards,page}=changingCatalog(t)
  cards.unshift({...card,title:page.title,imdb:page.imdb})
  const [shelf]=await catalog.home()
  assert.equal(shelf.items.length,1)
  assert.equal(shelf.items[0].identityConflict,true)
  assert.equal((await catalog.detail(url)).identityConflict,true)
})

test('searching one fallback catalog never contacts the primary or a removed catalog',async t=>{
  const hosts=new Set()
  const catalog=setup(t,{fetcher:async address=>{
    hosts.add(new URL(address).hostname)
    return new Response(null,{status:403,headers:{'cf-mitigated':'challenge'}})
  }})
  const alternative={...fixture,id:'alternative',origin:'https://other.example.org',index:'https://other.example.org/list.xml'}
  catalog.importSource(fixture)
  catalog.importSource(alternative)
  const result=await catalog.searchResults('Beispiel',alternative.id)
  assert.deepEqual([...hosts],['other.example.org'])
  assert.deepEqual([...new Set(result.issues.map(issue=>issue.id))],[alternative.id])
  hosts.clear()
  catalog.remove(alternative.id)
  assert.deepEqual(await catalog.searchResults('Beispiel',alternative.id),{items:[],issues:[]})
  assert.equal(hosts.size,0)
})

test('explicit device import can replace a newer removal exactly once',t=>{
  const device=setup(t), account=setup(t)
  const original=device.importSource(fixture)
  account.apply([original])
  const removal=account.remove(original.id)
  assert.equal(account.apply([original]),false)
  assert.deepEqual(account.list(),[])
  const [source]=account.missingFrom(device)
  const restored=account.importSource(source)
  assert.ok(restored.updatedAt>removal.updatedAt)
  assert.equal(account.apply([removal]),false)
  assert.deepEqual(account.list(),device.list())
  assert.deepEqual(account.missingFrom(device),[])
  const ref=titleID(source.id,'/series/example')
  assert.equal(account.browserAddress(source.id,ref),source.origin+'/series/example')
  assert.throws(()=>account.browserAddress(source.id,'https://other.example/'))
  assert.throws(()=>account.browserAddress('missing',ref))
})

test('browser checks are reported even with a successful HTTP status',async()=>{
  assert.equal(browserCheck({'CF-Mitigated':['challenge']}).code,'browser-check')
  assert.equal(browserCheck({'server':['cloudflare']}),undefined)
  const result=await checkSource(fixture.origin,{detectBlock:()=>false,
    fetcher:async()=>new Response('<html></html>',{status:200,headers:{'cf-mitigated':'challenge'}})})
  assert.equal(result.code,'browser-check')
})

test('adding a domain preserves the existing rules and catalog references after removal',async t=>{
  const device=setup(t),account=setup(t)
  device.importSource(fixture)
  account.apply(device.records())
  account.remove(fixture.id)
  const known=await account.resolveDomain('KATALOG.EXAMPLE.ORG/',device,()=>assert.fail('unexpected network request'))
  assert.deepEqual(known,device.sourceByOrigin(fixture.origin))
  account.importSource(known)
  assert.equal(account.has(titleID(fixture.id,'/example')),true)
})

test('new domains accept published catalogs and plain domains, including while offline',async t=>{
  const catalog=setup(t)
  const resolve=(domain,info)=>catalog.resolveDomain(domain,catalog,async()=>info)
  const manifest={kind:'catalog',source:fixture}
  assert.deepEqual(await resolve('katalog.example.org',manifest),fixture)
  await assert.rejects(resolve('other.example.org',manifest),/anderen Domain/)
  for (const invalid of ['other.example.org/path','https://name:pw@other.example.org','http://other.example.org','file:///test','other.example.org?key=value','example']) {
    await assert.rejects(resolve(invalid,manifest))
  }
  const fallback=await resolve('other.example.org',{kind:'unreachable'})
  assert.deepEqual(fallback,await resolve('https://OTHER.example.org/',{kind:'website'}))
  assert.equal(fallback.origin,'https://other.example.org')
  assert.deepEqual(fallback.mediaHosts,['other.example.org'])
  assert.equal(catalog.importSource(fallback).id,fallback.id)
})

test('catalog search keeps partial results and can recover after an index failure',async t=>{
  let blocked=true, status=403
  const issue=browserCheck({'cf-mitigated':['challenge']})
  const url=fixture.origin+'/42-example.html'
  const catalog=setup(t,{
    makeView:()=>{
      const view=new EventEmitter()
      view.loadURL=async()=>{if (blocked) view.emit('catalog-browser-check',issue)}
      view.getURL=()=>fixture.origin
      view.executeJavaScriptInIsolatedWorld=async()=>({ready:true,items:[{title:'Example',url}]})
      view.isDestroyed=()=>false
      view.close=()=>{}
      return view
    },
    fetcher:async()=>status===403 ? new Response(null,{status,headers:{'cf-mitigated':'challenge'}}) :
      new Response('<urlset><url><loc>'+fixture.origin+'/123-another-example.html</loc></url></urlset>')
  })
  catalog.importSource(fixture)
  const failure=await catalog.searchResults('example')
  assert.equal(failure.items.length,0)
  assert.deepEqual(failure.issues.map(x=>x.issueCode),['browser-check'])
  blocked=false
  const partial=await catalog.searchResults('example')
  assert.equal(partial.items.length,1)
  assert.equal(partial.issues.length,1)
  status=200
  const full=await catalog.searchResults('example')
  assert.equal(full.items.length,2)
  assert.deepEqual(full.issues,[])
  assert.deepEqual(await catalog.searchResults('absent'),{items:[],issues:[]})
})

test('namespace-aware search index accepts split UTF-8 and excludes image entries',async()=>{
  const rows=[]
  const bytes=Buffer.from('<s:urlset xmlns:s="urn:site" xmlns:i="urn:image"><s:url><i:loc>cover</i:loc><s:loc>https://example.org/Grün&amp;Meer</s:loc></s:url></s:urlset>')
  const chunks=Array.from(bytes,byte=>Uint8Array.of(byte))
  await readSitemap(chunks,value=>rows.push(value))
  assert.deepEqual(rows,['https://example.org/Grün&Meer'])
  for (const xml of ['<!DOCTYPE urlset><urlset/>','<urlset><url></urlset>','<html><urlset/></html>']) {
    await assert.rejects(readSitemap([Buffer.from(xml)],()=>{}),/XML/)
  }
})

test('a denied static catalog read never starts a renderer or a secondary request',async t=>{
  let reads=0
  const catalog=setup(t,{makeView:()=>assert.fail('unexpected navigation'),makeParser:()=>assert.fail('unexpected parsing'),
    fetcher:async(_url,options)=>{
      reads++
      assert.equal(options.credentials,'omit')
      return new Response('Checking',{status:403,headers:{'cf-mitigated':'challenge'}})
    }})
  catalog.importSource(fixture)
  assert.equal((await catalog.home())[0].issueCode,'browser-check')
  assert.equal(reads,1)
})

test('playback reports the actual player failure and can retry a permitted redirect',async t=>{
  const ref=titleID(fixture.id,'/series/example')
  const player='https://player.example.org/episode'
  const video='https://video.example.org/file.mp4'
  let destination='https://other.example.org/video'
  const calls=[]
  const catalog=setup(t,{
    makeParser:()=>({
      async loadURL(){}, isDestroyed:()=>false, close(){},
      async executeJavaScriptInIsolatedWorld(){
        return {ready:true,title:'Example',episodes:[{season:3,episode:7,sources:[player]}]}
      }
    }),
    makeView:()=>assert.fail('unexpected navigation'),
    fetcher:async url=>{
      calls.push(url)
      if (url===player) return destination ? new Response(null,{status:301,headers:{location:destination}}) :
        new Response(null,{status:403,headers:{'cf-mitigated':'challenge'}})
      if (url===video) return new Response('media',{headers:{'content-type':'video/mp4'}})
      return new Response('<html/>',{headers:{'content-type':'text/html'}})
    },
  })
  catalog.importSource(fixture)
  await assert.rejects(catalog.playback(ref,3,7),{code:'redirect',message:/Weiterleitung/})
  destination=null
  await assert.rejects(catalog.playback(ref,3,7),{code:'browser-check',message:/Videoquelle/})
  destination=video
  const {episode}=await catalog.playback(ref,3,7)
  assert.equal(episode.sources[0].variants[0].url,video)
  assert.deepEqual(calls,[fixture.origin+'/series/example',player,player,player,video])
})

test('ranked index, pagination and device previews survive an outage without keeping removed catalogs',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-shelves-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  let available=true
  const options={detectBlock:()=>false,makeParser:()=>{
    const parser=new EventEmitter()
    parser.loadURL=async()=>{}
    parser.executeJavaScriptInIsolatedWorld=async()=>({ready:true,items:[{url:fixture.origin+'/film',title:'Katalogfilm',poster:'https://images.example/poster.jpg'}]})
    parser.isDestroyed=()=>false;parser.close=()=>{}
    return parser
  },fetcher:async url=>{
    if (!available) return new Response(null,{status:403,headers:{'cf-mitigated':'challenge'}})
    if (url!==fixture.index) return new Response('<article>Film</article>',{headers:{'content-type':'text/html'}})
    const paths=[...Array.from({length:125},(_,index)=>'extra-testfilm-'+index),'testfilm','testfilm-zwei']
    return new Response('<urlset>'+paths.map(slug=>'<url><loc>'+fixture.origin+'/'+slug+'</loc></url>').join('')+'</urlset>',{headers:{'content-type':'application/xml'}})
  }}
  const first=openCatalog(folder,options)
  first.importSource(fixture)
  assert.equal((await first.searchResults('testfilm')).items[0].title,'Testfilm')
  const pages=await Promise.all([1,2,3].map(page=>first.browse(fixture.id,page)))
  assert.equal(new Set(pages.flatMap(page=>page.items.map(row=>row.url))).size,128)
  assert.equal(pages[2].items.length,32)
  available=false
  const reopened=openCatalog(folder,options)
  const [shelf]=await reopened.home()
  assert.equal(shelf.issueCode,'browser-check')
  assert.equal(shelf.previewKind,'saved')
  assert.equal(shelf.items[0].title,'Katalogfilm')
  assert.ok(shelf.savedAt>0)
  const offlineSearch=await reopened.searchResults('katalogfilm')
  assert.deepEqual(offlineSearch.items.map(row=>row.title),['Katalogfilm'])
  assert.equal(offlineSearch.items[0].skipCoverLookup,true)
  const partial=await reopened.browse(fixture.id,1)
  assert.equal(partial.issueCode,'browser-check')
  assert.deepEqual(partial.items.map(row=>row.title),['Katalogfilm'])
  reopened.remove(fixture.id)
  assert.deepEqual(openCatalog(folder,options).shelfRows(),[])
})

test('home previews an independent index during an outage and recovers the live listing on retry',async t=>{
  const source={...fixture,catalogHosts:['index.example.org'],index:'https://index.example.org/titles.xml'}
  let online=false
  const calls=[]
  const paths=['/','/datenschutz','/series/page/2/','/films/foto.jpg','/films/anmeldung?user=123',
    '/movies/42-erster-film.html','/movies/42-erster-film.html','/series/zweite-serie',
    ...Array.from({length:40},(_,i)=>'/film/film-'+i)]
  const catalog=setup(t,{
    makeParser:()=>({
      async loadURL(){}, isDestroyed:()=>false, close(){},
      async executeJavaScriptInIsolatedWorld(){return {ready:true,items:[{title:'Heute neu',url:source.origin+'/film/heute'}]}}
    }),
    makeView:()=>assert.fail('unexpected navigation'),
    fetcher:async url=>{
      calls.push(url)
      if (url===source.index) return new Response('<urlset>'+paths.map(path=>'<url><loc>'+source.origin+path+'</loc></url>').join('')+'</urlset>')
      assert.equal(url,source.origin+'/')
      return online ? new Response('<html/>',{headers:{'content-type':'text/html'}}) :
        new Response(null,{status:403,headers:{'cf-mitigated':'challenge'}})
    }
  })
  catalog.importSource(source)
  const [preview]=await catalog.home()
  assert.equal(preview.issueCode,'browser-check')
  assert.equal(preview.previewKind,'index')
  assert.equal(preview.savedAt,undefined)
  assert.equal(preview.items.length,24)
  assert.equal(new Set(preview.items.map(item=>item.url)).size,24)
  assert.deepEqual(preview.items.slice(0,2).map(item=>item.title),['Erster film','Zweite serie'])
  assert.equal(await catalog.cover(preview.items[0].url),'')
  assert.equal(catalog.shelfRows()[0].items.length,0)
  assert.deepEqual(calls,[source.origin+'/',source.index])
  const results=await catalog.searchResults('erster film')
  assert.equal(results.items.length,1)
  assert.equal(results.items[0].skipCoverLookup,true)
  online=true
  const [live]=await catalog.home()
  assert.equal(live.issue,undefined)
  assert.equal(live.previewKind,undefined)
  assert.deepEqual(live.items.map(item=>item.title),['Heute neu'])
  assert.equal(catalog.shelfRows()[0].items[0].title,'Heute neu')
})

test('with both sources unavailable only visible titles from the current profile and source are offered',async t=>{
  const source={...fixture,catalogHosts:['index.example.org'],index:'https://index.example.org/index.xml'}
  const item=(name,id=source.id)=>({title:name,url:titleID(id,'/film/'+encodeURIComponent(name))})
  let profile=[item('Gespeichert'),item('Gespeichert'),{...item('Versteckt'),hidden:true},
    item('Anderer Katalog','anderer'),{title:'Datei',url:'file:///test.mp4'}]
  const catalog=setup(t,{knownTitles:()=>profile,makeParser:()=>assert.fail('unexpected parsing'),
    fetcher:async()=>new Response(null,{status:403,headers:{'cf-mitigated':'challenge'}})})
  catalog.importSource(source)
  for (const row of [catalog.shelfRows()[0],(await catalog.home())[0],await catalog.browse(source.id,1)]) {
    assert.equal(row.previewKind,'library')
    assert.deepEqual(row.items.map(item=>item.title),['Gespeichert'])
    assert.equal(row.items[0].skipCoverLookup,true)
  }
  assert.equal((await catalog.searchResults('Gespeichert')).items[0].previewKind,'library')
  profile=[item('Neues Profil')]
  assert.deepEqual((await catalog.browse(source.id,1)).items.map(row=>row.title),['Neues Profil'])
  assert.equal((await catalog.searchResults('Gespeichert')).items.length,0)
})

test('known series keep their profile title in search and browse without personalizing shared caches',async t=>{
  const pathname='/watch/17-example-stream.html'
  const url=titleID(fixture.id,pathname)
  const series={url,title:'Example (2022)',isSeries:true,episodes:{'2:3':{time:43}}}
  let profile=[series,{...series,url:titleID(fixture.id,'/hidden'),hidden:true}]
  const catalog=setup(t,{
    knownTitles:()=>profile,
    makeParser:()=>({
      async loadURL(){}, isDestroyed:()=>false, close(){},
      async executeJavaScriptInIsolatedWorld(){
        return {ready:true,items:[{title:'Other',url:fixture.origin+'/film/other'}]}
      },
    }),
    fetcher:async address=>address===fixture.index ?
      new Response('<urlset><url><loc>'+fixture.origin+pathname+'</loc></url></urlset>') :
      new Response('<html/>',{headers:{'content-type':'text/html'}}),
  })
  catalog.importSource(fixture)
  const search=async()=> (await catalog.searchResults('Example')).items[0]
  const browse=async()=> (await catalog.browse(fixture.id,1)).items.find(item=>item.url===url)
  for (const item of [await search(),await browse(),catalog.localSearchRows().find(row=>row.url===url)]) {
    assert.equal(item.title,series.title)
    assert.equal(item.isSeries,true)
    assert.equal(item.episodes,undefined)
  }
  assert.equal(catalog.localSearchRows().length,2)
  assert.equal((await catalog.searchResults('Example',fixture.id)).items[0].title,'Example stream')
  profile=[]
  assert.equal((await browse()).title,'Example stream')
  assert.equal((await search()).title,'Example stream')
  assert.equal(catalog.localSearchRows().length,1)
  catalog.remove(fixture.id)
  profile=[series]
  assert.deepEqual(catalog.localSearchRows(),[])
})
