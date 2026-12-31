const assert=require('node:assert/strict')
const fs=require('node:fs')
const {tmpdir}=require('node:os')
const path=require('node:path')
const {test}=require('node:test')
const {openLibrary}=require('../app/library.cjs')
const {openDownloads}=require('../app/downloads.cjs')
const {createFeatures}=require('../app/profile-features.cjs')
const {createDiscovery,ids,matchesMedia,sha}=require('../app/discovery.cjs')
const {titleID,episodeID}=require('../app/catalog-format.cjs')
const {openTravel,transfer}=require('../app/travel.cjs')

const film={title:'Die Straße (2025)',url:titleID('test','/film'),imdb:'tt0001111',isSeries:false,
  runtime:82,episodes:[{season:1,episode:1}]}
const series={title:'Meine Serie',url:titleID('test','/serie'),year:2025,isSeries:true,runtime:35,
  episodes:[1,2,3].map(episode=>({season:1,episode}))}
const budget={minutes:360,bytes:15_000_000_000}
const reply=p=>({ok:true,home:p.home || null,trip:p.trip || null,events:[],cursor:p.since || 0,more:false})
const source=(language,edition,height=720)=>({language,edition,variants:[{height,url:'https://demo.invalid/video.mp4?token=private'}]})
function folder(t) {
  const dir=fs.mkdtempSync(path.join(tmpdir(),'kinotix-features-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
function setup(t,respond=reply,dir=folder(t)) {
  const calls=[]
  const library=openLibrary(dir),profile=library.profile()
  const cloud={experience:async (kind,p)=>{
    assert.equal(kind,'profile')
    calls.push(structuredClone(p))
    return respond(p,calls.length)
  }}
  const features=createFeatures({folder:dir,library,cloud:()=>cloud})
  t.after(()=>features.stop())
  return {features,library,profile,calls,dir}
}
function discoverFor(initial,available=[],extra={}) {
  const profile={lists:[],history:{}}
  return createDiscovery({
    library:{profile:()=>profile},media:{all:()=>[]},
    catalog:{localSearchRows:()=>initial,availableRows:async()=>available,has:()=>true},
    getTitle:(url,row)=>[...initial,...available].find(entry=>entry.url===url) || row,...extra,
  })
}
test('Match verifies the selected film and a remaining readable source before a positive action',async t=>{
  const dir=folder(t)
  const local=require('../app/media.cjs').openMedia(dir)
  const file=path.join(dir,'probe.mp4')
  fs.writeFileSync(file,Buffer.alloc(64))
  const row=local.addFile(file,{title:'Testfilm für das Match'})
  const discover=discoverFor([],[],{media:local,getTitle:local.detail})
  const id=ids(row).id
  assert.equal((await discover.confirmChoice(id,row)).title.url,row.url)
  fs.truncateSync(file)
  assert.equal(await discover.confirmChoice(id,row),null)
  fs.rmSync(file)
  assert.equal(await discover.confirmChoice(id,row),null)
  const link=local.addURL('https://demo.invalid/quelle.mp4',{title:row.title})
  assert.equal((await discover.confirmChoice(id,row)).title.url,link.url)
})
test('A guest rechecks duplicate copies at a remote Match start, retry and rejoin',async t=>{
  const {desktopRoom}=require('../app/desktop-room.cjs')
  const dir=folder(t)
  const local=require('../app/media.cjs').openMedia(dir)
  const item={imdb:film.imdb,title:film.title}
  const first=path.join(dir,'first.mp4'),second=path.join(dir,'second.mp4')
  fs.writeFileSync(first,Buffer.alloc(64,1))
  fs.writeFileSync(second,Buffer.alloc(64,2))
  const backup=local.addFile(second,item),primary=local.addFile(first,item)
  const discover=discoverFor([],[],{media:local,getTitle:local.detail})
  const id=item.imdb,ref={id,alias:id,season:0,episode:0}
  let watch=false
  const sent=[]
  const api=desktopRoom({discover,remember(){},update(){},control(){},notify(){},player:()=>null,
    cloud:()=>({experience:async(_,p)=>{
      sent.push(p)
      // The other party opens this film. The guest never uses the watch button.
      if(p.op==='vote')watch=true
      return {ok:true,room:'abc',mode:watch?'watch':'match',now:Date.now(),rev:watch?1:0,
        members:[{me:true,ready:false}],media:watch?ref:null,items:watch?[]:[id],matches:[],votes:{}}
    }})})
  t.after(()=>api.stop())
  const opened=await api.open({mode:'match'})
  assert.equal(opened.items[0].item.url,primary.url)
  fs.unlinkSync(first)
  await api.act('vote',{id,vote:'yes'})
  const prepare=()=>api.act('prepare')
  for(let i=0;i<2;i++) assert.equal((await prepare()).title.url,backup.url)
  await api.open({mode:'resume',room:'abc'})
  assert.equal((await prepare()).title.url,backup.url)
  const select=discover.tripSelector([ref])
  assert.equal((await select(ref)).title.url,backup.url)
  fs.truncateSync(second)
  assert.equal(await prepare(),null)
  assert.equal(sent.at(-1).ready,false)
  assert.equal(await select(ref),null)
  fs.writeFileSync(first,Buffer.alloc(64,1))
  assert.equal((await prepare()).title.url,primary.url)
  assert(!sent.some(p=>p.op==='watch'))
  assert.doesNotMatch(JSON.stringify(sent),/\.mp4|media:|file:|https:/)
})
test('Match rejects empty catalog sources and a new identity on a reused path',async()=>{
  const probe={title:film,episode:{...film.episodes[0],sources:[]}}
  const discover=discoverFor([film],[],{catalog:{has:()=>true,localSearchRows:()=>[film],playback:async()=>probe}})
  assert.equal(await discover.confirmChoice(film.imdb,film),null)
  probe.episode.sources=[source('de','Kino')]
  assert.equal((await discover.confirmChoice(film.imdb,film)).title.url,film.url)
  probe.title={...film,imdb:'tt0304141'}
  assert.equal(await discover.confirmChoice(film.imdb,film),null)
})
function planning(t,state,extra={}) {
  const {features,library,profile,dir}=state
  const env={features,discover:discoverFor([film,series])}
  const travel=openTravel({location:dir,profile,media:{},jobs:new Map(),
    options:async row=>({title:row,files:[{url:'https://demo.invalid/movie',height:720,bytes:12_000_000}]}),
    inspect:async()=>({duration:600,height:720}),playback:()=>null,
    assertCurrent:()=>{if(library.profile()!==profile) throw Error('Profil gewechselt')},
    enqueue:tasks=>tasks.length,...extra})
  t.after(()=>travel.stop())
  return (action,payload={},more={})=>travel.handle('travel-'+action,payload,{...env,...more})
}

test('Travel checks the same language and cut as the player, even if a different local file is smaller',async t=>{
  const state=setup(t)
  const media=require('../app/media.cjs').openMedia(state.dir)
  const discover=discoverFor([],[],{media,getTitle:media.detail})
  const list=path.join(state.dir,'language.json')
  const preferred=path.join(state.dir,'de.mp4')
  fs.writeFileSync(preferred,Buffer.alloc(500))
  fs.writeFileSync(path.join(state.dir,'en.mp4'),Buffer.alloc(200))
  fs.writeFileSync(list,JSON.stringify({id:'synth',title:'Testfilm',edition:'Kino',
    sources:[{file:'en.mp4',edition:'Verlängert',language:'English',height:720},
      {file:'de.mp4',edition:'Kino',language:'Deutsch',height:720}]}))
  const local=media.addList(list)
  const ep=media.episode(local.url,1,1)
  const expected=state.features.selection(local,ep,'de')
  const act=planning(t,state,{media,audioLanguage:()=>'de',
    inspect:async url=>{assert(url.endsWith('/de.mp4'));return {duration:60,height:720}},
    options:()=>assert.fail('never download a local file')})
  const plan=await act('prepare',{...budget,chosen:[local.url]},{discover})
  assert.equal(plan.items[0].localIndex,expected.source)
  assert.equal(plan.bytes,500)
  assert.equal(await act('start',{token:plan.token}),0)
  assert.equal((await act('check',{})).ready,true)
  fs.unlinkSync(preferred)
  assert.equal((await act('check',{})).ready,false)
  assert.doesNotMatch(JSON.stringify(state.features.summary().localTrip),/file:|\.mp4/)
})
test('Travel applies limits to existing jobs only at confirmation and detects a replacement',async t=>{
  const state=setup(t)
  const key=episodeID(film.url,1,1)
  const job={state:'paused',bytes:12,total:500,height:720}
  const jobs=new Map([[key,job]])
  const bounded=[]
  const act=planning(t,state,{jobs,limitExisting:entries=>bounded.push(...entries)})
  const options={minutes:100,bytes:550,chosen:[film.url]}
  const plan=await act('prepare',options)
  assert.deepEqual(bounded,[])
  jobs.set(key,{...job})
  await assert.rejects(act('start',{token:plan.token}),/Warteschlange/)
  assert.deepEqual(bounded,[])
  const updated=await act('prepare',options)
  assert.equal(await act('start',{token:updated.token}),0)
  assert.equal(bounded.length,1)
  assert.equal(bounded[0].job,jobs.get(key))
  assert.equal(bounded[0].limit,500)
})
test('travel measures local files even with metadata and rechecks duration, resolution and size before departure',async t=>{
  const state=setup(t)
  const file=path.join(state.dir,'clip.mp4')
  fs.writeFileSync(file,Buffer.alloc(500))
  const url=require('node:url').pathToFileURL(file).href
  const local={...film,url:'media:'+sha('example'),runtime:70}
  const env={discover:discoverFor([local])}
  let actual=125*60,quality=1080
  const act=planning(t,state,{media:{episode:()=>({sources:[{variants:[{url,height:720}]}]})},
    inspect:async path=>{assert.equal(path,url);return {duration:actual,height:quality}},
    options:()=>assert.fail('never download a local file')})
  const config={minutes:80,bytes:600,chosen:[local.url]}
  const tooLong=await act('prepare',config,env)
  assert.equal(tooLong.items.length,0)
  assert.match(tooLong.notes.join(' '),/Reisedauer/)
  local.runtime=125
  actual=70*60
  const plan=await act('prepare',config,env)
  assert.equal(plan.items[0].quality,1080)
  assert.equal(plan.seconds,4200)
  assert.equal(plan.bytes,500)
  assert.equal((await act('check',{token:plan.token})).ready,true)
  actual=125*60
  quality=480
  fs.writeFileSync(file,Buffer.alloc(620))
  const snapshot=await act('check',{token:plan.token})
  assert.equal(snapshot.ready,false)
  assert.equal(snapshot.seconds,7500)
  assert.equal(snapshot.bytes,620)
  assert.equal(snapshot.list[0].quality,480)
  assert.match(snapshot.warnings.join(' '),/480p statt 1080p.*Reisedauer.*Speicherbudget/)
})
test('existing profiles, lists, progress, guest audio and old download IDs survive first sync and restart',async t=>{
  const dir=folder(t)
  const p={id:'primary',name:'Profil',history:{[film.url]:{title:film.title,url:film.url,
    episodes:{'1:1':{time:123,duration:456,finished:false,updatedAt:1000}}}},
    lists:[{id:'default',name:'Merkliste',items:{[film.url]:{url:film.url,title:film.title}}}],sources:{}}
  const lib={active:p.id,profiles:[p,{...p,id:'other',name:'Zweitprofil',lists:[],history:{}}],audio:{muted:true,level:.4}}
  const file=path.join(dir,'bibliothek.json')
  fs.writeFileSync(file,JSON.stringify(lib))
  const id=episodeID(film.url,1,1)
  const base=path.join(dir,'Downloads',sha(p.id),id.slice(6))
  fs.mkdirSync(path.dirname(base),{recursive:true})
  const job={id,url:film.url,title:film.title,isSeries:false,season:1,episode:1,height:720,
    state:'ready',created:123,ext:'mp4',total:7,bytes:7}
  fs.writeFileSync(base+'.json',JSON.stringify(job))
  fs.writeFileSync(base+'.mp4','fixture')
  const {features,library}=setup(t,reply,dir)
  features.preferences({home:{hidden:['new']}})
  await features.sync()
  features.stop()
  assert.equal(fs.readFileSync(file,'utf8'),JSON.stringify(lib))
  const reopened=openLibrary(dir)
  assert.deepEqual(reopened.profile(),p)
  assert.deepEqual(reopened.audio(),lib.audio)
  assert.equal(reopened.snapshot().profiles.length,2)
  const jobs=openDownloads({location:dir,library:reopened,notify:()=>{}})
  assert.equal(jobs.playback({url:film.url,season:1,episode:1}).episode.id,id)
  assert.equal((await jobs.handle('download-list')).jobs[0].watched.time,123)
  await jobs.close()
  assert.equal(fs.readFileSync(base+'.mp4','utf8'),'fixture')
  assert.equal(fs.readFileSync(base+'.json','utf8'),JSON.stringify(job))
  assert.deepEqual(library.snapshot().lists,p.lists)
})

test('new profile IDs persist on first remote sync and a local-only profile never calls cloud',async t=>{
  const state=setup(t,p=>({...reply(p),home:{order:['lists','taste','new','continue','catalog'],hidden:['catalog'],updated:100}}))
  await state.features.sync()
  const library=openLibrary(state.dir)
  assert.equal(library.profile().id,state.profile.id)
  const own=createFeatures({folder:state.dir,library,cloud:()=>null})
  assert.deepEqual(own.summary().home.hidden,['catalog'])
  library.addProfile('Zwei')
  const secondary=createFeatures({folder:state.dir,library,cloud:()=>null})
  assert.deepEqual(secondary.summary().home.hidden,[])
  secondary.preferences({previews:false})
  await secondary.sync()
  assert.equal(state.calls.length,1)
  assert.throws(()=>own.preferences({stats:false}),/Profil/)
  own.stop();secondary.stop()
})

test('a late profile reply cannot alter preferences after switching profiles',async t=>{
  const pending=Promise.withResolvers()
  const state=setup(t,()=>pending.promise)
  const response=state.features.sync()
  state.library.addProfile('Neu')
  pending.resolve({...reply({}),trip:{...budget,items:[],updated:200}})
  assert.equal(await response,undefined)
  assert.equal(state.features.summary().trip,null)
  assert.equal(state.features.summary().lastSync,null)
})

test('trip sharing waits for a new request after a busy sync and sends IDs only',async t=>{
  const pending=Promise.withResolvers()
  const state=setup(t,(p,n)=>n===1?pending.promise:reply(p))
  const act=planning(t,state)
  const plan=await act('prepare',{...budget,chosen:[film.url]})
  const old=state.features.sync()
  const shared=act('share',{token:plan.token})
  const concurrent=state.features.sync()
  assert.equal(state.calls.length,1)
  assert.equal(state.calls[0].trip,undefined)
  pending.resolve(reply({}))
  await old
  assert.equal(await shared,true)
  await concurrent
  assert.equal(state.calls.length,2)
  const sent=state.calls[1].trip
  assert.deepEqual(sent.items,[{...ids(film),quality:720}])
  assert.deepEqual(Object.keys(sent).sort(),['bytes','items','minutes','updated'])
  assert.doesNotMatch(JSON.stringify(sent),/Straße|https:|catalog:|file:|private|token/)
})

test('a failed pending sync can be followed by a successful explicit share',async t=>{
  const pending=Promise.withResolvers()
  const state=setup(t,(p,n)=>n===1?pending.promise:reply(p))
  const act=planning(t,state)
  const plan=await act('prepare',{...budget,chosen:[film.url]})
  const first=state.features.sync()
  const shared=act('share',{token:plan.token})
  pending.reject(Error('offline'))
  await assert.rejects(first,/offline/)
  assert.equal(await shared,true)
  assert.equal(state.calls.length,2)
})

test('equal-time remote conflicts and missing replies never acknowledge the wrong trip',async t=>{
  const state=setup(t,(p,n)=>({...reply(p),trip:n===1?{...p.trip,items:[]}:null}))
  const act=planning(t,state)
  const plan=await act('prepare',{...budget,chosen:[film.url]})
  await assert.rejects(act('share',{token:plan.token}),/nicht bestätigt/)
  assert.equal(state.features.summary().trip.items.length,0)
  assert.equal(state.features.summary().localTrip.items.length,1)
  await assert.rejects(act('share',{token:plan.token}),/nicht bestätigt/)
  assert.equal(state.features.summary().localTrip.items.length,1)
})

test('iPhone event UUID casing, genre bounds, offline replay and local opt-out stay consistent',async t=>{
  const state=setup(t,p=>({...reply(p),cursor:4,events:(p.events || []).map(e=>({...e,id:e.id.toUpperCase()}))}))
  const {features,profile,calls,dir}=state
  const now=new Date(2026,1,5,12).getTime()
  const info={profile,resumed:true,title:{...film,genres:['Drama','X'.repeat(33),'Ratgeber','https://demo.invalid']},episode:film.episodes[0]}
  for(let second=0;second<=4;second++) features.sample(info,{time:20+second,readyState:4},now+second*1000)
  features.finish()
  features.preferences({stats:false})
  await features.sync()
  assert.equal(calls[0].stats,false)
  assert.equal(calls[0].events,undefined)
  features.preferences({stats:true})
  await features.sync()
  assert.equal(calls[1].events.length,1)
  assert.equal(calls[1].events[0].seconds,4)
  assert.deepEqual(calls[1].events[0].genres,['Drama','Ratgeber'])
  assert.equal(features.summary().collected,1)
  features.stop()
  const restored=setup(t,reply,dir)
  assert.equal(restored.features.wrapped(2026).seconds,4)
  await restored.features.sync()
  assert.equal(restored.calls[0].since,4)
  assert.equal(restored.calls[0].events,undefined)
})

test('source selection respects confirmed tracks, label normalization, nested cuts and manual quality',t=>{
  const {features}=setup(t)
  const sources=[source(undefined,undefined,2160),source('English','Kino'),source('Deutsch','Lang'),source('de-DE','Kino',480)]
  const title={...film,edition:'Kino'}
  const episode={season:1,episode:1,sources}
  assert.equal(features.ranked(title,episode,'German'),3)
  assert.equal(features.ranked(title,episode,'englisch'),1)
  assert.equal(features.ranked({...title,language:'Deutsch'},episode,''),3)
  sources[3].variants[0].edition='Kurz'
  sources[3].variants.push({language:'deu',edition:'KINO',height:360,url:'https://demo.invalid/other'})
  assert.deepEqual(features.selection(title,episode,'de'),{source:3,quality:1})
  assert.equal(features.ranked(title,episode,'de',0),0)
  assert.throws(()=>features.selection(title,{sources:[sources[2]]},'de'),/Schnittfassung/)
})

test('source failures affect compatible candidates without storing the URL or credentials',t=>{
  const {features,profile,dir}=setup(t)
  const episode={...film.episodes[0],sources:[source('de','Kino'),source('Deutsch','Kino'),source('en','Kino')]}
  const info={title:film,episode,selection:{source:0,quality:0},mediaURL:episode.sources[0].variants[0].url}
  assert.equal(features.ranked(film,episode,'de'),0)
  features.recordSource(info,'failure')
  assert.equal(features.ranked(film,episode,'de'),1)
  assert.equal(features.ranked(film,episode,'en'),2)
  assert.doesNotMatch(fs.readFileSync(path.join(dir,'KinoTix',sha(profile.id),'settings.json'),'utf8'),/demo.invalid|token|private|https:/)
  assert.equal(openLibrary(dir).profile().id,profile.id)
})

test('verified IMDb wins over an alias duplicate, ambiguous remakes require an explicit choice',async()=>{
  const duplicate={...film,imdb:null,url:titleID('second','/film')}
  const other={...film,imdb:'tt0002222',url:titleID('other','/film')}
  const unrelated={...film,imdb:null,title:'日本語',url:titleID('other','/language')}
  const discover=discoverFor([duplicate,film,other,unrelated,series,{...film,imdb:'tt0003333',unavailable:true}])
  const choices=await discover.candidates()
  assert.deepEqual([...choices.keys()].sort(),[film.imdb,other.imdb])
  assert.equal(ids(film).alias,'n'+sha('diestrasse|2025'))
  assert.equal(ids(unrelated).id,null)
  assert.equal(ids({...unrelated,imdb:film.imdb}).alias,film.imdb)
  assert.equal(matchesMedia(other,ids(film)),false)
  assert.equal(await discover.select(ids(duplicate)),null)
  assert.equal((await discover.select(ids(duplicate),other)).title.imdb,other.imdb)
  const fromMatch={id:film.imdb,alias:film.imdb,season:0,episode:0}
  assert.equal((await discover.select(fromMatch,choices.get(film.imdb))).title.url,film.url)
})

test('an unavailable cached candidate does not mask an online source for the right episode',async()=>{
  const local={...series,episodes:series.episodes.slice(0,1)}
  const remote={...series,url:titleID('second','/serie')}
  const discover=discoverFor([local],[remote])
  const found=await discover.select(ids(series,series.episodes[2]))
  assert.equal(found.title.url,remote.url)
  assert.equal(found.episode.episode,3)
})

test('smart search fetches missing details before enforcing exact language and duration',async()=>{
  const rows=['Kleine Freude','Lange Freude','Falsche Sprache','Unbekannt'].map((title,i)=>({
    title,url:titleID('test','/komoedie'+i),genres:['Komödie']}))
  const seen=new Set()
  const discover=discoverFor(rows,[],{getTitle:(url,row)=>{
    seen.add(url)
    return {...row,language:url===rows[2].url?'en':'de',runtime:url===rows[3].url?null:url===rows[1].url?130:90}
  }})
  const answer=await discover.smartSearch('Komödie auf Deutsch unter 100 Minuten')
  assert.equal(seen.size,4)
  assert.deepEqual(answer.results.map(x=>x.item.title),['Kleine Freude'])
  const longer=await discover.smartSearch('Komödie auf German mindestens zwei Stunden')
  assert.deepEqual(longer.results.map(x=>x.item.title),['Lange Freude'])
})

test('audio details override positive, outdated catalog listings and cross-title evidence is not joined',async()=>{
  const rows=['A','B','C','D'].map((name,i)=>({url:titleID('probe','/'+i),title:'Komödie '+name,
    imdb:'tt100000'+i,year:2024,language:'de',genres:['Komödie'],runtime:89}))
  const detail=['kein Deutsch','English (Deutsch Untertitel)','Deutsch','Deutsch']
  const service=discoverFor(rows,[],{getTitle:(url,row)=>{
    const i=rows.findIndex(x=>x.url===url)
    return {...row,language:detail[i],imdb:i===3?'tt8888888':row.imdb}
  }})
  const results=await service.smartSearch('Komödie mit deutscher Tonspur unter 100 Minuten')
  assert.deepEqual(results.results.map(hit=>hit.item.title),['Komödie C'])
  const excluded=await service.smartSearch('Komödie kein Deutsch')
  assert.deepEqual(excluded.results.map(hit=>hit.item.title),['Komödie B'])
})

test('a different movie at the same address cannot replace a saved position or affect an older list entry',t=>{
  const {library,profile,dir}=setup(t)
  const original={...film,title:'Shrek 2',year:2004,imdb:'tt0298148'}
  const other={...film,title:'Harry Potter und der Gefangene von Askaban',year:2004,imdb:'tt0304141'}
  library.record(profile,original,film.episodes[0],{time:77,duration:5400})
  const list=profile.lists[0]
  library.toggle(list,original)
  for (const candidate of [other,{...original,identityConflict:true},{...original,isSeries:true}]) {
    assert(!library.record(profile,candidate,film.episodes[0],{time:15,duration:7800}))
    assert(!library.record(profile,candidate,film.episodes[0],{time:0,duration:7800,finished:true},{force:true}))
    library.newEpisodes(profile,{...candidate,isSeries:true,episodes:series.episodes})
    assert(!list.items[film.url].fresh)
  }
  const saved=openLibrary(dir).profile()
  assert.equal(saved.history[film.url].episodes['1:1'].time,77)
  assert.equal(saved.lists[0].items[film.url].title,'Shrek 2')
  assert.equal(library.record(profile,original,film.episodes[0],{time:90,duration:5400}).time,90)
})

test('a language search cannot re-use unchecked or unavailable audio hints outside the detail budget',async()=>{
  const rows=Array.from({length:18},(_,i)=>({url:titleID('probe','/'+i),title:'Komödie '+i,
    year:2024,language:'Deutsch',genres:['Komödie'],runtime:89}))
  const checked=new Set()
  const service=discoverFor(rows,[],{getTitle:(url,row)=>{
    checked.add(url)
    if(url===rows[0].url)throw Error('offline')
    return {...row,language:'English'}
  }})
  assert.deepEqual((await service.smartSearch('Komödie mit deutscher Tonspur')).results.map(hit=>hit.item.title),[])
  assert.equal(checked.size,12)
})

test('remote travel keeps the exact episode range and drops a series after its first missing episode',async t=>{
  const state=setup(t)
  const trip={...budget,items:[...series.episodes.map(ep=>({...ids(series,ep),quality:1080})),{...ids(film),quality:720}]}
  state.features.saveTrip(null,trip)
  const act=planning(t,state)
  const discover=discoverFor([film,{...series,episodes:series.episodes.slice(1)}])
  const skipped=await act('prepare',{fromAccount:true},{discover})
  assert.deepEqual(skipped.items.map(row=>row.title),[film.title])
  assert.ok(skipped.notes.some(note=>note.includes('Folgenlücke')))
  state.features.saveTrip(null,{...trip,items:trip.items.slice(1)})
  const selected=await act('prepare',{fromAccount:true},{discover})
  assert.deepEqual(selected.items.filter(r=>r.isSeries).map(row=>row.episode),[2,3])
  assert.ok(selected.notes.some(note=>note.includes('Auflösung')))
  assert.equal((await act('start',{token:selected.token})),3)
  assert.deepEqual(transfer(selected).items.map(x=>x.quality),[720,720,720])
  await assert.rejects(act('check',{token:skipped.token}),/Auswahl/)
})

test('a missing offline episode is reported before later files including the next season',async t=>{
  const state=setup(t)
  const row=ep=>({key:String(ep),title:series.title,isSeries:true,seriesId:'series',url:series.url,season:1,episode:ep})
  state.features.saveTrip({items:[row(1),row(2),{...row(1),season:2,key:'2:1'}]})
  const act=planning(t,state,{playback:r=>r.key==='1'?null:{episode:{sources:[{variants:[{url:'file:///fixture.mp4'}]}]}}})
  const result=await act('check')
  assert.equal(result.ready,false)
  assert.deepEqual(result.list.map(x=>x.issue),['Datei fehlt','Eine vorherige Folge fehlt','Eine vorherige Folge fehlt'])
})

test('one trip with 100 episodes opens the catalog and title once and never downloads on import',async t=>{
  const state=setup(t)
  const long={...series,runtime:2,episodes:Array.from({length:100},(_,i)=>({season:1,episode:i+1}))}
  const items=long.episodes.map(ep=>({...ids(long,ep),quality:720}))
  state.features.saveTrip(null,{...budget,items})
  let loads=0,details=0,queued=0
  const discover=discoverFor([],[],{catalog:{localSearchRows:()=>[],has:()=>true,
    availableRows:async()=>{loads++;return [long]}},getTitle:()=>{details++;return long}})
  const act=planning(t,state,{enqueue:tasks=>queued+=tasks.length})
  const plan=await act('prepare',{fromAccount:true},{discover})
  assert.equal(loads,1)
  assert.equal(details,1)
  assert.equal(plan.items.length,100)
  assert.equal(queued,0)
  assert.equal(await act('start',{token:plan.token}),100)
})

test('travel never queues a larger or unknown download above the requested quality ceiling',async t=>{
  const state=setup(t)
  const files=[{height:1080,bytes:1000},{height:0,bytes:500}]
  const act=planning(t,state,{options:async title=>({title,files})})
  const params={...budget,chosen:[film.url],height:720}
  const plan=await act('prepare',params)
  assert.equal(plan.items.length,0)
  assert.ok(plan.notes.some(note=>note.includes('720p')))
  await assert.rejects(act('start',{token:plan.token}),/Paket ist leer/)
  files.push({height:480,bytes:900})
  const lower=await act('prepare',params)
  assert.equal(lower.items[0].quality,480)
})

test('titles without a portable ID contribute locally and cannot collide in the cloud',async t=>{
  const {features,profile,calls}=setup(t)
  let start=new Date(2026,1,1,12).getTime()
  for (const name of ['日本語','中文']) {
    const info={profile,resumed:true,title:{title:name,isSeries:false},episode:film.episodes[0]}
    features.sample(info,{time:1,readyState:4},start)
    features.sample(info,{time:3,readyState:4},start+2000)
    features.finish()
    start+=10_000
  }
  assert.equal(features.wrapped(2026).seconds,4)
  assert.equal(features.wrapped(2026).movies,2)
  await features.sync()
  assert.equal(calls[0].events,undefined)
  assert.throws(()=>transfer({items:[{ref:ids({title:'日本語'})}]}),/IMDb-ID/)
})

test('an earlier unresolved sync cannot leak queued profile data after sign-out',async t=>{
  const pending=Promise.withResolvers()
  const state=setup(t,()=>pending.promise)
  const first=state.features.sync()
  const act=planning(t,state)
  const plan=await act('prepare',{...budget,chosen:[film.url]})
  const share=act('share',{token:plan.token})
  state.features.stop()
  state.library.addProfile('Abgemeldet')
  pending.resolve(reply({}))
  await first
  await assert.rejects(share,/Profil/)
  assert.equal(state.calls.length,1)
  assert.equal(state.calls[0].trip,undefined)
})

test('selection scores do not force a different resolution inside one matching source',t=>{
  const {features}=setup(t)
  const first=source('de','Kino',1080)
  first.variants.push({url:'https://second.invalid/low.mp4',height:480})
  const episode={...film.episodes[0],sources:[first]}
  const info={title:film,episode,selection:{source:0,quality:0},mediaURL:first.variants[0].url}
  features.recordSource(info,'failure')
  assert.deepEqual(features.selection(film,episode,'de'),{source:0,quality:0})
  assert.deepEqual(features.selection(film,episode,'de',1),{source:0,quality:1})
})

test('a sparse catalog index keeps verified IDs from the local library without merging conflicting years',async()=>{
  const rich={...film,title:'Die Straße',year:2025}
  const index={url:film.url,title:'Die Straße'}
  const found=await discoverFor([rich],[index]).candidates()
  assert.equal(found.size,1)
  assert.ok(found.has(film.imdb))
  const different=await discoverFor([rich],[{...index,year:2024}]).candidates()
  assert.equal(different.has(film.imdb),false)
})

test('the part after New Year remains selectable even without later activity in that year',t=>{
  const {features,profile}=setup(t)
  const info={profile,resumed:true,title:film,episode:film.episodes[0]}
  const start=new Date(2023,11,31,23,59,58).getTime()
  for(let second=0;second<=4;second++) features.sample(info,{time:second,readyState:4},start+second*1000)
  features.finish()
  assert.equal(features.wrapped(2023).seconds,2)
  assert.equal(features.wrapped(2024).seconds,2)
  assert.ok(features.wrapped(2024).years.includes(2024))
})

test('handoff serializes only approved identity and quality fields',()=>{
  const ref={...ids(film),url:'https://demo.invalid/stream',description:'Private Notiz'}
  const {items}=transfer({minutes:30,budget:1000000,items:[{ref,quality:720.5}]})
  assert.deepEqual(items,[{...ids(film),quality:0}])
})

test('successful past plays periodically give an eligible new source a chance, without probing URLs',t=>{
  const {features}=setup(t)
  const episode={...film.episodes[0],sources:[source('de','Kino'),source('Deutsch','Kino'),source('en','Kino',2160)]}
  const info={title:film,episode,selection:{source:0,quality:0},mediaURL:episode.sources[0].variants[0].url}
  for(let n=0;n<8;n++) {
    assert.equal(features.ranked(film,episode,'de'),0)
    features.recordSource(info,'start',100)
    features.recordSource(info,'success')
  }
  assert.equal(features.ranked(film,episode,'de'),1)
  info.selection.source=1
  features.recordSource(info,'failure')
  assert.equal(features.ranked(film,episode,'de'),0)
})
