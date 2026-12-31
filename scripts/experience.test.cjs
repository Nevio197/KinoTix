const test=require('node:test')
const assert=require('node:assert/strict')
const os=require('node:os')
const fs=require('node:fs')
const path=require('node:path')
const {Client,code}=require('../app/kino-room.js')
const {desktopRoom,invitation,mediaKey}=require('../app/desktop-room.cjs')
const {sha}=require('../app/discovery.cjs')
const {titleID}=require('../app/catalog-format.cjs')
const {playbackNetwork}=require('../app/playback-network.cjs')
const {fixedHeight,fitsHeight,remainingOption,roomPicture,sameLength,watchLink}=require('../app/playback-plan.cjs')
const {openMedia,openAccountMedia}=require('../app/media.cjs')
const core=require('../app/kino-core.js')
const films=require('../app/film-data.json')
const model=require('../app/film-model.json')
const catalog=core.create(films,model)
test('A complete audio-only local MP4 cannot report a picture to Together',()=>{
  const info={request:{together:'test'},mediaURL:'file:///test.mp4',stalledAt:0,picturePendingSince:300}
  const audio={readyState:4,videoWidth:0,videoHeight:0,seeking:false}
  assert.equal(roomPicture(info,audio,1299,12000),'waiting')
  assert.equal(roomPicture(info,audio,1300,12000),'missing')
  assert.equal(roomPicture(info,{...audio,videoWidth:1920},1300,12000),'missing')
  assert.equal(roomPicture(info,{...audio,videoWidth:1280,videoHeight:720},1300,12000),'picture')
  assert.equal(roomPicture(info,{...audio,seeking:true},1300,12000),'waiting')
  assert.equal(roomPicture(info,{...audio,readyState:1},1300,12000),'waiting')
  assert.equal(roomPicture({...info,picturePendingSince:undefined},audio,5000,12000),'waiting')
})
test('Audio arriving before an HLS or HTTP video track keeps the full startup deadline',()=>{
  for (const mediaURL of ['https://video.invalid/list.m3u8','https://video.invalid/file.mp4']) {
    const info={request:{together:'test'},mediaURL,stalledAt:200,picturePendingSince:300}
    assert.equal(roomPicture(info,{readyState:4},12100,12000),'waiting')
    assert.equal(roomPicture(info,{readyState:4},12201,12000),'missing')
    assert.equal(roomPicture(info,{readyState:4,videoWidth:640,videoHeight:360},12201,12000),'picture')
  }
})
test('The lobby picture check does not interrupt an active decoder or single-player playback',()=>{
  assert.equal(roomPicture({request:{together:'test'},resumed:true},{},13000,12000),'unchecked')
  assert.equal(roomPicture({request:{}},{},13000,12000),'unchecked')
})
function folder(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kt-experience-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  return dir
}
test('Only an exact private invitation becomes a QR code or a join command',()=>{
  const text='ABCDEF123456'
  assert.equal(code('kinotix://join/abcd-ef12 3456'),text)
  assert.equal(invitation(text).link,'kinotix://join/'+text)
  assert.match(invitation(text).image,/^data:image\/gif;base64,/)
  for(const candidate of ['https://demo.invalid/'+text,'kinotix://join/'+text+'?token=abc',text+'/x',text+'1','',null])
    assert.equal(invitation(candidate),null)
})
test('Concurrent controls preserve gesture revisions and discard obsolete account replies',async()=>{
  const events=[],errors=[],received=[]
  let serverRev=0, clock=1000, finish
  const rpc=async request=>{
    received.push(request)
    clock+=40
    if(request.op==='state') await new Promise(resolve=>{finish=resolve})
    const duplicate=request.rev!=null && request.rev!==serverRev
    if (request.op==='pause')serverRev++
    return {ok:!duplicate,error:duplicate?'conflict':undefined,room:'abc',members:[],rev:serverRev,now:clock+230}
  }
  const client=new Client({rpc,clock:()=>clock,poll:false,onState:s=>events.push(s),onError:e=>errors.push(e)})
  await client.open({op:'create'})
  assert.equal(client.offset,250)
  const [first,second]=await Promise.allSettled([client.send('pause'),client.send('seek',{position:20})])
  assert.equal(first.status,'fulfilled');assert.equal(second.reason.code,'conflict')
  assert.deepEqual(received.slice(1).map(x=>x.rev),[0,0]);assert.equal(client.state.rev,1)
  const late=client.send('state')
  await new Promise(resolve=>setImmediate(resolve))
  client.stop()
  finish()
  await assert.rejects(late,{code:'closed'})
  assert.equal(client.state,null);assert.equal(events.length,3);assert.equal(errors.length,0)
})
test('A canceled catalog lookup cannot reopen a room or send candidates to a replacement',async t=>{
  const record=[],callbacks=[]
  const film={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
  const api=desktopRoom({player:()=>null,remember(){},notify(){},update(){},control(){},
    discover:{candidates:()=>new Promise(resolve=>callbacks.push(resolve))},
    cloud:()=>({experience:async(_,p)=>{
      record.push(p)
      const room=p.room || 'canceled'
      return {ok:true,room,mode:room==='new'?'watch':'match',media:film,rev:0,now:Date.now(),
        members:[{seat:1,me:true,ready:true}]}
    }})
  })
  t.after(()=>api.stop())
  const delayed=api.open({mode:'match'})
  api.suspend()
  await api.open({mode:'resume',room:'new'})
  callbacks.shift()(new Map([[film.id,{title:'Local'}]]))
  await assert.rejects(delayed,/nicht mehr geöffnet/)
  assert.equal(record.length,1)
  assert.equal(record[0].rejoin,true)
  const inFlight=api.open({mode:'resume',room:'old'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(callbacks.length,1)
  await api.open({mode:'resume',room:'new'})
  callbacks.shift()(new Map([[film.id,{title:'Local'}]]))
  await assert.rejects(inFlight,/nicht mehr geöffnet/)
  assert.equal(api.state().room,'new')
  assert.deepEqual(record.map(p=>p.op),['state','state','state'])
  await assert.rejects(api.act('vote',{room:'old',id:film.id,vote:'yes'}),/nicht mehr geöffnet/)
  await assert.rejects(api.act('start'),/Player/)
  assert.equal(record.length,3)
})
test('Match never sends a yes or starts a film after its source disappears',async t=>{
  const id='tt0304141',item={title:'Film mit zwei Quellen'}
  const calls=[]
  let choice=null,checks=0
  const api=desktopRoom({player:()=>null,remember(){},notify(){},update(){},control(){},
    discover:{
      candidates:async()=>new Map([[id,item]]),
      confirmChoice:async(key,row)=>{
        assert.equal(key,id);assert.equal(row,item);checks++
        return choice
      },
    },
    cloud:()=>({experience:async(_,p)=>{
      calls.push(p)
      return {ok:true,room:'open',mode:'match',items:[id],matches:[id],rev:0,now:Date.now(),members:[]}
    }})
  })
  t.after(()=>api.stop())
  await api.open({mode:'match'})
  await api.act('vote',{id,vote:'later'})
  await api.act('vote',{id,vote:'no'})
  assert.equal(checks,0)
  await assert.rejects(api.act('vote',{id,vote:'yes'}),/Quelle/)
  choice={title:{url:'file:///never-sent.mp4'}}
  await api.act('vote',{id,vote:'yes'})
  choice=null
  await assert.rejects(api.act('watch',{id}),/Quelle/)
  assert.deepEqual(calls.map(x=>x.op),['create','vote','vote','vote'])
  assert.equal(calls.at(-1).vote,'yes')
  assert(!JSON.stringify(calls).includes('never-sent'))
  let finish
  choice=new Promise(resolve=>{finish=resolve})
  const vote=api.act('vote',{id,vote:'yes'})
  api.suspend()
  finish({title:item})
  await assert.rejects(vote,/nicht mehr geöffnet/)
  assert.equal(checks,4)
  assert.equal(calls.length,4)
})
test('A replacement starts on the shared clock, including while the room waits for an HLS segment',async t=>{
  const media={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
  const request={room:'here',together:mediaKey(media)}
  const api=desktopRoom({player:()=>null,remember(){},notify(){},update(){},control(){},
    cloud:()=>({experience:async(_,p)=>({ok:true,room:p.room,mode:'watch',members:[],media,rev:1,
      started:p.room!=='lobby',position:391.375,at:Date.now()-4000,now:Date.now(),playing:p.room==='moving'})})})
  t.after(()=>api.stop())
  await api.open({mode:'resume',room:'here'})
  assert.equal(api.initialPosition(request),391.375)
  assert.equal(api.initialPosition({...request,room:'another'}),null)
  assert.equal(api.initialPosition({...request,together:'other-episode'}),null)
  assert.equal(api.initialPosition({}),null)
  await api.open({mode:'resume',room:'lobby'})
  assert.equal(api.initialPosition({...request,room:'lobby'}),null)
  await api.open({mode:'resume',room:'moving'})
  const live=api.initialPosition({...request,room:'moving'})
  assert(live>=395.3 && live<395.9)
})
test('A player from a different room cannot record or steer the same movie',async t=>{
  const film={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
  const prior={request:{together:mediaKey(film),room:'old'},roomChecked:true,resumed:true}
  const api=desktopRoom({player:()=>prior,remember(){},notify(){},update(){},control(){},
    cloud:()=>({experience:async()=>({ok:true,room:'new',mode:'watch',media:film,started:true,rev:0,
      members:[{me:true,ready:true}],now:Date.now()})})})
  t.after(()=>api.stop())
  await api.open({mode:'resume',room:'new'})
  assert(!api.isCurrent(prior))
  assert(!api.canRecord(prior,{time:32,readyState:4}))
  assert.equal(await api.drive(prior,'seek',90),false)
  assert.throws(()=>api.check(prior.request,{imdb:film.id,title:'Film'},{season:1,episode:1}),/nicht zum Raum/)
})
test('Local drift correction waits, adjusts speed, then seeks for large differences',()=>{
  const server={position:10,at:4000,playing:true}
  assert.deepEqual(core.correction(server,1000,10),{position:10,rate:1,play:false,seek:false,countdown:3})
  assert.equal(core.correction(server,6000,11.6).rate,1.05)
  assert.equal(core.correction(server,6000,12.4).rate,.95)
  assert.equal(core.correction(server,6000,10).seek,true)
  assert.equal(core.correction({...server,playing:false},88000,10).position,10)
})
test('A rejected guest, countdown or unconfirmed late seek never replaces private progress',async t=>{
  const film={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
  const source={edition:'Kino',variants:[{edition:'Lange Fassung'},{edition:'Kurzfassung'}]}
  const current={frame:{},duration:150,episode:{sources:[source]},title:{edition:'Andere'},
    request:{together:mediaKey(film),room:'abc'},selection:{source:0,quality:0}}
  const own={me:true,ready:false,buffering:false,online:true}
  const submitted=[],commands=[]
  const state={room:'abc',ok:true,rev:1,mode:'watch',members:[own],started:true,playing:true,at:Date.now(),position:23,media:film}
  const api=desktopRoom({player:()=>current,cloud:()=>({experience:async(_,p)=>{
    if (p.op==='ready'){
      submitted.push(p)
      own.ready=p.duration===120 && p.edition===sha('kurzfassung')
      own.reason=own.ready?'':'version'
    }
    return {...state,now:Date.now()}
  }}),control:async(_,cmd)=>commands.push(cmd),notify(){},remember(){},update(){}})
  t.after(()=>api.stop())
  await api.open({mode:'join',code:'ABCDEF123456'})
  const initial={time:0,paused:true,duration:150,readyState:4}
  assert.equal(api.canRecord(current,initial),false)
  await api.ready(current)
  assert.equal(submitted[0].edition,sha('langefassung'))
  assert.equal(api.rejected(current),true)
  assert.equal(api.canRecord(current,initial),false)
  assert.equal(await api.drive(current,'seek',0),false)
  current.duration=120; current.selection.quality=1
  await api.ready(current)
  assert.equal(api.rejected(current),false)
  await api.tick(current,initial,Date.now())
  assert(commands.includes('seek'))
  assert.equal(api.canRecord(current,initial),false)
  const loaded={...initial,time:23,paused:false,duration:120}
  api.state().at=Date.now()+2900
  assert.equal(api.canRecord(current,loaded),false)
  api.state().at=Date.now()
  assert.equal(api.canRecord(current,loaded),true)
  assert.equal(api.canRecord(current,{...loaded,seeking:true}),false)
  own.ready=false
  assert.equal(api.canRecord(current,loaded),false)
})
test('real buffering takes priority over drift correction and keeps the group paused through a seek',async t=>{
  const film={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
  const info={request:{together:mediaKey(film),room:'abc'},roomChecked:true,resumed:true,duration:90,rate:1}
  const guest={me:true,ready:true,online:true,buffering:false}
  const state={room:'abc',ok:true,rev:1,mode:'watch',members:[guest],started:true,locked:true,host:false,
    playing:true,at:Date.now(),position:9,media:film}
  const reports=[],commands=[]
  const api=desktopRoom({player:()=>info,cloud:()=>({experience:async(_,p)=>{
    if(p.op==='buffer') {
      if(p.buffering) assert.equal(p.rev,undefined,'never anchor on a pending seek')
      reports.push(p.buffering)
      guest.buffering=p.buffering
      state.playing=!guest.buffering
      state.rev++
    }
    return {...state,now:Date.now()}
  }}),control:async(_,cmd)=>commands.push(cmd),notify(){},remember(){},update(){}})
  t.after(()=>api.stop())
  await api.open({mode:'resume',room:'abc'})
  const start=Date.now()
  const frame={time:8,duration:90,paused:false,readyState:2,seeking:false}
  await api.tick(info,frame,start)
  await api.tick(info,frame,start+270)
  assert.deepEqual(reports,[])
  assert(!commands.includes('seek'))
  await api.tick(info,{...frame,seeking:true,readyState:1},start+1200)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(reports,[true])
  await api.tick(info,frame,start+1400)
  assert(commands.includes('pause'))
  await api.tick(info,{...frame,paused:true,seeking:true},start+1650)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(reports,[true])
  await api.tick(info,{...frame,paused:true,readyState:4},start+2100)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(reports,[true,false])
  assert(commands.includes('seek'))
})

test('a pending play promise cannot prevent a buffer report or trigger another play loop',async t=>{
  const film={id:'tt0304141',alias:'tt0304141',season:0,episode:0}
  const info={request:{together:mediaKey(film),room:'abc'},roomChecked:true,resumed:true,duration:90,rate:1}
  const guest={me:true,ready:true,online:true,buffering:false}
  let release
  const pending=new Promise(resolve=>{release=resolve})
  const reports=[],commands=[]
  const api=desktopRoom({player:()=>info,cloud:()=>({experience:async(_,p)=>{
    if(p.op==='buffer'){
      if(p.buffering) assert.equal(p.rev,1,'bind the last playable frame to its revision')
      reports.push(p.buffering);guest.buffering=p.buffering
    }
    return {room:'abc',ok:true,rev:1,mode:'watch',members:[guest],started:true,media:film,
      playing:!guest.buffering,at:Date.now(),now:Date.now(),position:5}
  }}),control:(_,cmd)=>{commands.push(cmd);if(cmd==='play')return pending},notify(){},remember(){},update(){}})
  t.after(()=>{release();api.stop()})
  await api.open({mode:'resume',room:'abc'})
  const start=Date.now()
  for(const ms of [0,150,300,450,620]) await api.tick(info,{time:5,duration:90,paused:true,readyState:2},start+ms)
  await new Promise(resolve=>setImmediate(resolve))
  assert.deepEqual(reports,[true])
  assert.deepEqual(commands,['play'])
})

test('Movie identity, canonical collections, deduplication and real availability',async()=>{
  const rows=films.filter(f=>f.collection && f.collection===films.find(f=>f.imdb==='tt0304141').collection)
  const hp=rows.find(f=>f.part===3)
  const other=films.find(f=>f.imdb==='tt0816692')
  const all=[other,...rows.slice().reverse(),...rows]
  const {parts,suggestions}=catalog.related(hp,all)
  assert.deepEqual(parts.map(f=>f.part),[1,2,4,5,6,7,8])
  assert.deepEqual(suggestions.map(f=>f.imdb),[other.imdb])
  assert.equal(catalog.related(hp,[{...rows[0],unavailable:true}]).parts.length,0)
  assert(!catalog.enrich({...hp,imdb:'tt999999999',title:'Anderer Titel',collection:null}).collection)
  assert.equal((await core.identity({title:'Die Straße (2024)'},sha)).alias,(await core.identity({title:'Die Strasse',year:2024},sha)).id)
  assert.notEqual((await core.identity({title:'Die Straße',year:2023},sha)).id,(await core.identity({title:'Die Straße',year:2024},sha)).id)
})
test('Semantic ranking uses stored embeddings and hard catalog evidence',()=>{
  const query='Sowas wie Interstellar, aber weniger kompliziert, auf Deutsch und höchstens zwei Stunden'
  const choices=[{title:'Flug',year:2024,description:'Astronauten im Weltraum',genres:['Science-Fiction'],language:'Deutsch',runtime:100},
    {title:'Zu lang',language:'Deutsch',runtime:121,genres:['Science-Fiction']},
    {title:'Unbekannt',language:'Deutsch',genres:['Science-Fiction']},
    {title:'Stumm',runtime:84,genres:['Science-Fiction']},
    {title:'Andere Sprache',language:'English',runtime:96,genres:['Science-Fiction']}]
  const hits=catalog.search(query,choices)
  assert.deepEqual(hits.map(r=>r.item.title),['Flug'])
  assert.match(hits[0].reason,/Interstellar/);assert.match(hits[0].reason,/100 Min/)
  assert(catalog.cosine(catalog.vector('Weltraum'),catalog.vector('Weltall'))>.15)
  assert.equal(catalog.search(query,[]).length,0)
})
test('Audio declarations and composite duration requests are confirmed, including strict boundaries',()=>{
  const choices=[75,90,90.01,100,120,125,null].map((runtime,i)=>({
    title:'Beispiel '+i,language:'Deutsch',genres:['Drama'],runtime}))
  const durations=q=>catalog.search(q,choices).map(r=>r.item.runtime).sort((a,b)=>a-b)
  for (const q of ['höchstens 1h30min','maximal 1 Stunde 30 Minuten','höchstens 1,5 Std.',
    'nicht länger als anderthalb Stunden','maximal 1 Stunde und 30 Minuten'])
    assert.deepEqual(durations(q),[75,90],q)
  assert.deepEqual(durations('mindestens 90 Minuten und unter zwei Stunden'),[90,90.01,100])
  assert.deepEqual(durations('zwischen 90 und 120 Minuten'),[90,90.01,100,120])
  assert.deepEqual(durations('mehr als 120 Minuten'),[125])
  assert.deepEqual(durations('über zwei Stunden'),[125])
  const rows=['English (Deutsch Untertitel)','kein Deutsch','keine deutsche Tonspur','deutsch','Englisch, Deutsch',
    'English',null,'Deutsch (Untertitel)','de-DE'].map((language,i)=>({language,title:'Film '+i,genres:['Drama']}))
  const tracks=q=>catalog.search(q,rows).map(r=>r.item.language).sort()
  for (const q of ['auf Deutsch','mit deutscher Tonspur','deutschsprachige Filme'])
    assert.deepEqual(tracks(q),['deutsch','Englisch, Deutsch','de-DE'].sort(),q)
  assert.deepEqual(tracks('kein Deutsch'),['English','English (Deutsch Untertitel)'])
  assert.deepEqual(tracks('auf Englisch'),['English','English (Deutsch Untertitel)','Englisch, Deutsch'].sort())
})
test('Incompatible film IDs disable trailers, collection mapping and shared identity even on subsequent reads',async()=>{
  const {ids,matchesMedia}=require('../app/discovery.cjs')
  const {trailerInfo}=require('../app/previews.cjs')
  const film={title:'Shrek 2',year:2004,imdb:'tt0304141'}
  const hp=films.find(f=>f.imdb==='tt0304141')
  for(const candidate of [film,{...film,year:undefined},{...hp,year:2025},{...hp,identityConflict:true}]){
    const updated=catalog.enrich(catalog.enrich(candidate))
    assert.equal(updated.identityConflict,true)
    assert.equal(updated.collection,undefined)
    assert.equal(updated.imdb,undefined)
    assert.equal(trailerInfo(candidate),null)
    assert.equal(trailerInfo(updated),null)
    assert.equal(ids(candidate).id,null)
    assert.equal(matchesMedia(candidate,ids(hp)),false)
    assert.equal(catalog.related(hp,[updated]).parts.length,0)
    await assert.rejects(core.identity(updated,sha))
  }
  assert.equal(catalog.enrich({...film,imdb:'tt0298148'}).imdb,'tt0298148')
  assert.equal(catalog.enrich({...film,imdb:undefined}).imdb,'tt0298148')
})
test('Watch time folds overlaps, duplicates, midnight boundaries and consecutive episodes',()=>{
  const start=new Date(2026,11,31,23,59,0).getTime()
  const e={id:'a',start,seconds:40,media:'tt0001111',season:1,episode:1,genres:['Drama']}
  const events=[e,e,{...e,id:'b',start:start+30000,episode:2},{...e,id:'c',start:start+70000,episode:3}]
  const a=core.wrapped(events,2026),b=core.wrapped(events,2027)
  assert.equal(a.seconds,60);assert.equal(a.marathon,2);assert.equal(a.movies,0)
  assert.equal(b.seconds,50);assert.equal(b.marathon,2)
  assert.deepEqual(a.days,['2026-12-31']);assert.deepEqual(b.days,['2027-01-01'])
  assert.deepEqual(a.genres,['Drama'])
})
test('Sub-millisecond playback clock jitter on a full buffer is not a slow transfer',()=>{
  const variants=[720,360].map(height=>({url:'https://demo.invalid/'+height+'.mp4',height}))
  const info={request:{auto:true},title:{},mediaURL:variants[1].url,mounted:0,selection:{source:0,quality:1},
    episode:{sources:[{variants}]},attempted:new Set(),
    network:{stable:34,stallCount:0,bitrate:.6,mbps:5,previous:{time:36,buffer:39,now:36000,bytes:1000000}}}
  assert.equal(watchLink(info,{time:37,buffer:38.000001,decodedBytes:1075000,readyState:4,duration:200},37000),0)
  assert.equal(info.network.mbps,5)
  watchLink(info,{time:38,buffer:37.5,decodedBytes:1150000,readyState:4,duration:200},38000)
  assert(info.network.mbps<5)
})
test('Short bandwidth changes and fixed levels do not cause repeated variant changes',()=>{
  const opts={levels:[360,720,1080],current:720,buffer:1,mbps:1,stalls:1,stable:0}
  assert.equal(core.quality({...opts,since:6}),720)
  assert.equal(core.quality({...opts,since:8}),360)
  const stable={...opts,current:360,buffer:23,mbps:8,stalls:0,since:39}
  assert.equal(core.quality({...stable,stable:34}),360)
  assert.equal(core.quality({...stable,stable:35}),720)
  assert.equal(core.quality({...stable,stable:35,mbps:null}),360)
  const variants=[720,360].map(height=>({url:'https://demo.invalid/'+height+'.mp4',height}))
  const info={request:{auto:false},title:{},mediaURL:variants[0].url,mounted:0,selection:{source:0,quality:0},
    episode:{sources:[{variants}]},attempted:new Set([variants[0].url])}
  for(let i=1;i<=38;i++){
    const v={time:i/2,buffer:1,decodedBytes:30000*i,readyState:3,duration:80}
    assert.equal(watchLink(info,v,500*i),undefined)
  }
  assert.equal(remainingOption(info),null)
  info.request.auto=true
  assert.equal(remainingOption(info).quality,1)
  variants[1].edition='Neue Fassung'
  assert.equal(remainingOption(info),null)
  assert(!sameLength(120,126));assert(sameLength(120,120.05))
  const fixed=fixedHeight({...info,request:{auto:false,adaptiveHeight:1080}})
  assert.equal(fixed,1080);assert(!fitsHeight(variants[0],fixed))
  assert(fitsHeight({url:'https://test.invalid/stream.m3u8'},fixed))
})
test('Catalog MP4 and playlist requests use the right provider, checked redirects and current player only',()=>{
  const catalog={records:()=>[{id:'alt',source:{mediaHosts:['allowed.invalid']}}]}
  const info={title:{url:titleID('first','/a'),playbackCatalogId:'alt'},contents:{id:5},mediaURL:'https://incvideo1.online/player.mp4'}
  const p=playbackNetwork(info,catalog)
  const req={webContentsId:5,url:info.mediaURL,resourceType:'media'}
  assert(p.allowed(req))
  for(const resourceType of ['media','xhr']){
    assert(p.allowed({...req,resourceType,url:'https://allowed.invalid/part.ts'}))
    assert(!p.allowed({...req,resourceType,url:'https://other.invalid/movie.mp4'}))
    assert(!p.allowed({...req,resourceType,url:'http://allowed.invalid/test'}))
    assert(!p.allowed({...req,resourceType,webContentsId:6}))
  }
  const redirectURL='https://a1234.filevideo1.com/video'
  assert(!p.allowed({...req,url:redirectURL}))
  p.redirect({...req,redirectURL,statusCode:302})
  assert(p.allowed({...req,url:redirectURL}))
  assert(!p.allowed({...req,url:'https://a123.filevideo1.com/video'}))
  assert(!playbackNetwork({...info,mediaURL:'file:///offline.mp4'},catalog).allowed(req))
  assert(!playbackNetwork({...info,title:{url:'media:x'}},catalog).allowed({...req,resourceType:'xhr',url:redirectURL}))
})
test('Local WebVTT subtitles and HLS metadata persist without synchronizing playlist flags',t=>{
  const dir=folder(t),file=path.join(dir,'sample.mp4')
  fs.writeFileSync(file,'video fixture')
  fs.writeFileSync(path.join(dir,'de.vtt'),'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nGuten Tag')
  const sidecar=path.join(dir,'sample.kinotix.json')
  fs.writeFileSync(sidecar,JSON.stringify({subtitles:[{file:'de.vtt',language:'de'}]}))
  const media=openMedia(dir)
  const item=media.addFile(file,{})
  assert.equal(media.episode(item.url,1,1).captions[0].language,'de')
  assert(!JSON.stringify(media.detail(item.url)).includes('Guten Tag'))
  fs.writeFileSync(sidecar,JSON.stringify({subtitles:[{file:'../de.vtt'}]}))
  assert.throws(()=>media.addFile(file,{}),/Untertitel/)
  const row=media.addURL('https://demo.invalid/live',{hls:true})
  assert(media.episode(row.url,1,1).sources[0].variants[0].hls)
  const personal=openAccountMedia(dir,media)
  const link=personal.makeLink('https://demo.invalid/more')
  personal.apply([link]);personal.setPlaylist(link.id,true)
  assert(openAccountMedia(dir,media).episode(link.id,1,1).sources[0].variants[0].hls)
  assert(!Object.hasOwn(link,'hls'))
})
