const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs'),path=require('node:path'),os=require('node:os')
const {fileURLToPath}=require('node:url')
const {setTimeout:pause}=require('node:timers/promises')
const {openDownloads}=require('../app/downloads.cjs')
const {openLibrary}=require('../app/library.cjs')
const {titleID,episodeID}=require('../app/catalog-format.cjs')
const {downloadNetwork,reserve}=require('../app/download-network.cjs')
const {track}=require('../app/playback-plan.cjs')

const url=titleID('demo','/serie/urlaub')
const item={url,season:1,episode:1}
const id=episodeID(url,1,1)
const video=(body,bytes,headers={},status=200)=>new Response(body,{status,headers:{
  'Content-Type':'video/mp4',...(bytes?{'Content-Length':String(bytes)}:{}),etag:'"v1"',...headers,
}})
const redirect=location=>new Response(null,{status:302,headers:{location}})
function fixture(t,custom={}) {
  const location=fs.mkdtempSync(path.join(os.tmpdir(),'kt-offline-'))
  const library=openLibrary(location)
  const title={title:'Urlaub',url,isSeries:true,episodes:[1,2,3].map(episode=>({season:1,episode,id:episodeID(url,1,episode)})),...custom.title}
  const host=custom.host || 'media.example'
  const source={id:'demo',mediaHosts:[host]}
  const files=(custom.heights || [1080,720,360]).map(height=>({height,url:'https://'+host+'/'+height+'.mp4?ticket=private'}))
  const sources=custom.sources || [{variants:files}]
  const catalog={records:()=>[{id:'demo',source}],detail:async()=>title,
    playback:async()=>({title,episode:{sources}})}
  const calls=[]
  const network={detectBlock:()=>false,withDnsFallback:fn=>fn(),fetcher:async(address,options)=>{
    const target=new URL(address)
    const height=parseInt(target.pathname.slice(1))
    calls.push({target,options})
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'manual')
    assert.equal(options.cache,'no-store')
    if(custom.fetch) return custom.fetch({target,height,...options})
    const bytes=height/10
    return video(options.method==='HEAD'?null:Buffer.alloc(bytes,1),bytes)
  }}
  const inspect=custom.inspect || (async()=>({duration:12,height:360,still:'data:image/jpeg;base64,YQ=='}))
  const create=(owner=library)=>openDownloads({location,library:owner,catalog,network,inspect,notify:()=>{},
    playing:custom.playing,audioLanguage:custom.audioLanguage,media:custom.media})
  let manager=create()
  const reopen=async()=>{
    await manager.close()
    manager=create(openLibrary(location))
  }
  t.after(async()=>{await manager.close();fs.rmSync(location,{recursive:true,force:true})})
  const handle=(action,payload)=>manager.handle('download-'+action,payload)
  const prepare=(payload={})=>handle('prepare',{...item,...payload})
  const start=async(payload={},chosen={})=>{
    const {token}=await prepare(payload)
    await handle('start',{token,quality:0,...chosen})
  }
  const jobs=async()=>(await handle('list')).jobs
  const wait=async(state,count=1)=>{
    for(let i=0;i<200;i++){
      const rows=await jobs()
      if(rows.length===count && rows.every(row=>row.state===state))return rows
      await pause(5)
    }
    assert.fail('Unexpected state: '+JSON.stringify(await jobs()))
  }
  const travel=(action,payload)=>manager.travel('travel-'+action,payload,{
    features:{summary:()=>({}),saveTrip:()=>{}},
    discover:{rows:async()=>[title],hints:async()=>title},
  })
  return {location,library,calls,handle,prepare,start,jobs,wait,reopen,title,sources,travel,
    control:(command,target=id)=>handle('control',{command,id:target}),
    play:(ep=item)=>manager.playback(ep),
    net:downloadNetwork({catalog,network,folder:location}),candidate:{source,...files.at(-1)}}
}

test('smallest measured file wins even if its resolution is higher, no remote URL leaks, no duplicate',async t=>{
  const f=fixture(t,{inspect:async()=>({duration:12,height:720,still:'data:image/jpeg;base64,YQ=='}),fetch:({method,height})=>{
    const bytes={360:55,720:40,1080:80}[height]
    return video(method==='HEAD'?null:Buffer.alloc(bytes),bytes)
  }})
  const plan=await f.prepare()
  assert.deepEqual(plan.variants.map(v=>v.height),[720,360,1080])
  assert(!JSON.stringify(plan).includes('private'))
  await f.handle('start',{token:plan.token,quality:0})
  await assert.rejects(f.handle('start',{token:plan.token,quality:0}),/abgelaufen/)
  const [row]=await f.wait('ready')
  assert.equal(row.bytes,40)
  assert.equal(row.largest,80)
  assert.equal(row.height,720)
  assert.equal(f.calls.filter(c=>c.options.method==='GET').length,1)
  await assert.rejects(f.prepare(),/vorhanden/)
  const movie=fileURLToPath(f.play().episode.sources[0].variants[0].url)
  assert.equal(fs.statSync(movie).size,40)
  assert(!fs.readFileSync(movie.replace(/\.mp4$/,'.json'),'utf8').includes('ticket'))
  await f.reopen()
  assert.equal(f.play().episode.id,id)
  assert.equal(f.play().title.url,url)
  await f.control('remove')
  assert.deepEqual(fs.readdirSync(path.dirname(movie)),[])
})

test('HEAD limit, one-byte fallback and unknown lengths are handled without buffering whole bodies', async t=>{
  const f=fixture(t,{fetch:({method,height,headers})=>{
    if(method==='HEAD')return new Response(null,{status:405})
    if(headers.Range) {
      assert.equal(headers.Range,'bytes=0-0')
      return height===360 ? video('a',1,{'content-range':'bytes 0-0/5'},206) : video('abc')
    }
    return video('abcde')
  }})
  const {variants}=await f.prepare()
  assert.deepEqual(variants,[{height:360,bytes:5},{height:720,bytes:0},{height:1080,bytes:0}])
  await f.start()
  const [job]=await f.wait('ready')
  assert.equal(job.total,5)
})
test('unmeasured sources default to the lowest labeled resolution',async t=>{
  const f=fixture(t,{heights:[0,1080,360,720],fetch:()=>video(null)})
  assert.equal((await f.prepare()).variants[0].height,360)
})

test('a range resumes only the matching version, an ignored range replaces rather than appends',async t=>{
  for(const mode of ['same','changed','ignored','wrong-start','rejected']){
    const f=fixture(t,{fetch:({headers})=>{
      if(!headers.Range || mode==='ignored')return video('fresh',5)
      if(mode==='rejected') return new Response(null,{status:416})
      assert.equal(headers.Range,'bytes=2-')
      assert.equal(headers['If-Range'],'"v1"')
      const start=mode==='wrong-start'?1:2
      return video('cde',3,{'content-range':'bytes '+start+'-4/5',etag:mode==='changed'?'"v2"':'"v1"'},206)
    }})
    const part=path.join(f.location,'video.part')
    fs.writeFileSync(part,'ab')
    const job={bytes:2,total:5,validator:'"v1"',height:360}
    await f.net.transfer({...f.candidate,bytes:5},job,part,new AbortController().signal,()=>{})
    assert.equal(fs.readFileSync(part,'utf8'),mode==='same'?'abcde':'fresh')
  }
})

test('refuse cross-host redirects, insecure targets, HTML, challenges, truncation and invalid ranges', async t=>{
  for (const response of [
    ()=>redirect('https://outside.example/film.mp4'),()=>redirect('http://media.example/film.mp4'),
    ()=>new Response('<html>',{headers:{'content-type':'text/html'}}),
    ()=>video('a',1,{'cf-mitigated':'challenge'}),()=>video('a',20),
    ()=>video('a',1,{'content-range':'bytes 0-0/20'},206),()=>video('a',1,{},206),
  ]) {
    const f=fixture(t,{heights:[360],fetch:response})
    await f.start()
    const [job]=await f.wait('failed')
    assert(!job.error.includes('ticket'))
    assert(f.calls.every(c=>c.target.hostname==='media.example'))
    assert.equal(f.play(),null)
    await f.control('remove')
    assert.equal((await f.jobs()).length,0)
  }
})
test('only the configured video gateway may redirect to numbered HTTPS CDN nodes',async t=>{
  for (const [host,location,allowed] of [
    ['www.incvideo1.online','https://a42.filevideo1.com/video.mp4',true],
    ['incvideo1.online','https://a42.filevideo1.com.invalid/video.mp4',false],
    ['incvideo1.online','https://a42.filevideo1.com:7777/video.mp4',false],
    ['incvideo1.online','http://a42.filevideo1.com/video.mp4',false],
    ['other.example','https://a42.filevideo1.com/video.mp4',false],
  ]) {
    const f=fixture(t,{host,heights:[360],fetch:({target,method})=>target.hostname===host?
      redirect(location):video(method==='HEAD'?null:'abc',3)})
    await f.start()
    await f.wait(allowed?'ready':'failed')
    assert.equal(f.calls.some(record=>record.target.hostname!==host),allowed)
  }
})
test('abort a queue, restore paused work across restart and resume at the byte on disk',async t=>{
  let initial=true
  const f=fixture(t,{fetch:({method,headers,signal})=>{
    if(method==='HEAD')return video(null,6)
    if(initial) {
      initial=false
      return video(new ReadableStream({start(controller){
        controller.enqueue(Buffer.from('abc'))
        signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true})
      }}),6)
    }
    if(headers.Range) {
      assert.equal(headers.Range,'bytes=3-')
      return video('def',3,{'Content-Range':'bytes 3-5/6'},206)
    }
    return video('abcdef',6)
  }})
  await f.start({seasonOnly:true},{episodes:[1,2,3]})
  await pause(35)
  await f.handle('queue',{command:'pause'})
  const rows=await f.wait('paused',3)
  assert.equal(rows.find(row=>row.id===id).bytes,3)
  await f.reopen()
  await f.wait('paused',3)
  await f.handle('queue',{command:'resume'})
  await f.wait('ready',3)
  assert(f.calls.some(c=>c.options.headers.Range==='bytes=3-'))
  assert.equal(fs.readFileSync(fileURLToPath(f.play().episode.sources[0].variants[0].url),'utf8'),'abcdef')
  assert.equal(f.play().title.episodes[1].episode,2)
  await f.control('remove',episodeID(url,1,2))
  assert.equal(f.play().title.episodes.length,1)
})
test('a season respects the quality cap, selected episodes and existing files',async t=>{
  let verified=0
  const f=fixture(t,{inspect:async()=>({duration:12,height:++verified===1?360:720})})
  await f.start()
  await f.wait('ready')
  const plan=await f.prepare({seasonOnly:true})
  assert.deepEqual(plan.episodes.map(ep=>ep.number),[2,3])
  await f.handle('start',{token:plan.token,ceiling:720,episodes:[1,2,2,4]})
  assert.deepEqual((await f.wait('ready',2)).map(job=>job.height),[360,720])
})
test('a completed download records the decoded resolution without losing its catalog lookup level',async t=>{
  const f=fixture(t,{inspect:async()=>({duration:88,height:1080})})
  await f.start()
  await f.wait('ready')
  await f.reopen()
  const [job]=await f.wait('ready')
  assert.equal(job.sourceHeight,360)
  assert.equal(job.height,1080)
  assert.equal(job.duration,88)
  assert.equal(f.play().episode.sources[0].variants[0].height,1080)
})
test('downloaded movies are profile-local and unavailable for deletion during playback',async t=>{
  const f=fixture(t,{playing:()=>true})
  await f.start()
  await f.wait('ready')
  await assert.rejects(f.control('remove'),/Wiedergabe/)
  const first=f.library.profile().id
  f.library.addProfile('Zwei')
  await f.reopen()
  assert.deepEqual(await f.jobs(),[])
  assert.equal(f.play(),null)
  f.library.select(first)
  await f.reopen()
  assert(f.play().title.offline)
})

test('cancel removes partial file and pending row, invalid IDs cannot write or delete arbitrary paths',async t=>{
  const f=fixture(t,{fetch:({method,signal})=>method==='HEAD'?video(null,10):
    video(new ReadableStream({start(controller){
      controller.enqueue(Buffer.from('x'))
      signal.addEventListener('abort',()=>controller.error(signal.reason),{once:true})
    }}),10)})
  await assert.rejects(f.prepare({url:'file:///tmp/other'}))
  await assert.rejects(f.control('remove','../bibliothek.json'))
  await f.start()
  await f.wait('loading')
  await pause(15)
  await f.control('remove')
  assert.deepEqual(await f.jobs(),[])
  assert(!fs.readdirSync(f.location,{recursive:true}).some(x=>x.endsWith('.part')))
})
test('never publish an unreadable video or leave its bytes behind',async t=>{
  const f=fixture(t,{inspect:async()=>{throw Error('private/path')}})
  await f.start()
  const [row]=await f.wait('failed')
  assert.match(row.error,/Player/)
  assert.equal(row.bytes,0)
  assert.equal(f.play(),null)
  assert(!fs.readdirSync(f.location,{recursive:true}).some(x=>x.endsWith('.part')))
})
test('free space reserve is checked before starting and during transfer',async t=>{
  const f=fixture(t)
  const plan=await f.prepare()
  t.mock.method(fs,'statfsSync',()=>({bavail:reserve,bsize:1}))
  await assert.rejects(f.handle('start',{token:plan.token,quality:0}),/Speicher/)
  assert.deepEqual(await f.jobs(),[])
  await assert.rejects(f.net.transfer({...f.candidate,bytes:36},{bytes:0},path.join(f.location,'file.part'),
    new AbortController().signal,()=>{}),/Speicher/)
  assert(!fs.existsSync(path.join(f.location,'file.part')))
})

const sourceFor=(name,language,edition,variant={})=>({name,language,edition,variants:[
  {height:720,url:'https://media.example/'+name+'.mp4?ticket=private',...variant},
]})
const offlineTrack=manager=>{
  const {title,episode}=manager.play()
  const source=episode.sources[0]
  return track(title,source,source.variants[0])
}
const jobFile=f=>path.join(f.location,fs.readdirSync(f.location,{recursive:true}).find(p=>p.endsWith(id.slice(6)+'.json')))

test('download size is ranked within the selected language and cut, even at identical heights',async t=>{
  const sources=[
    sourceFor('short','eng','Directors Cut'),
    sourceFor('english','en','Kinofassung'),
    sourceFor('german','eng','Director', {language:'deu',edition:'Kinofassung'}),
  ]
  for(const [language,name,bytes] of [['de','german',9],['en','english',5]]) {
    const f=fixture(t,{sources,audioLanguage:()=>language,title:{language:'Deutsch',edition:'Kinofassung'},
      fetch:({target,method})=>{
        const length={'/short.mp4':2,'/german.mp4':9,'/english.mp4':5}[target.pathname]
        return video(method==='HEAD'?null:Buffer.alloc(length),length)
      }})
    const plan=await f.prepare()
    assert.deepEqual(plan.variants,[{height:720,bytes}])
    await f.handle('start',{token:plan.token,quality:0})
    await f.wait('ready')
    await f.reopen()
    assert(f.calls.every(c=>c.target.pathname==='/'+name+'.mp4'))
    assert.deepEqual(offlineTrack(f),{language,edition:'kinofassung'})
    assert.equal(f.play().title.language,language==='de'?'deu':'en')
    assert.equal(f.play().title.edition,'Kinofassung')
    assert.doesNotMatch(fs.readFileSync(jobFile(f),'utf8'),/https:|media\.example|ticket|private/)
  }
})

test('title-only cuts survive season downloads and restart, mismatched cuts are never probed',async t=>{
  const f=fixture(t,{title:{edition:'Verlängert',language:'Deutsch'}})
  await f.start({seasonOnly:true},{episodes:[1]})
  await f.wait('ready')
  await f.reopen()
  assert.deepEqual(offlineTrack(f),{language:'de',edition:'verlangert'})
  const wrong=fixture(t,{title:{edition:'Kino'},sources:[sourceFor('other','de','Verlängert')]})
  await assert.rejects(wrong.prepare(),/Schnittfassung/)
  assert.equal(wrong.calls.length,0)
  const changed=fixture(t,{title:{edition:'Kino'}})
  const {token}=await changed.prepare({seasonOnly:true})
  changed.title.edition='Director'
  await changed.handle('start',{token,episodes:[1]})
  assert.match((await changed.wait('failed'))[0].error,/Schnittfassung/)
  assert.equal(changed.calls.length,0)
})

test('resume preserves the actual multi-language track and cut after source order and preference change',async t=>{
  let language='de'
  const original=sourceFor('saved',['de','en'],'Kino')
  const f=fixture(t,{title:{language:'de, en'},sources:[original],audioLanguage:()=>language,
    fetch:({method,target,headers})=>{
      if(method==='HEAD')return video(null,target.pathname==='/smaller.mp4'?4:6)
      if(headers.Range)return video('cdef',4,{'content-range':'bytes 2-5/6'},206)
      return video('ab',6)
    }})
  await f.start()
  assert.equal((await f.wait('failed'))[0].bytes,2)
  assert.doesNotMatch(fs.readFileSync(jobFile(f),'utf8'),/https:|ticket|private/)
  assert.doesNotMatch(JSON.stringify(await f.jobs()),/resource|validator|ticket|private/)
  await f.reopen()
  language='en'
  const before=f.calls.length
  for (const other of [sourceFor('saved','de','Kino'),sourceFor('saved','en, de','Director'),
      sourceFor('saved',undefined,'Kino'),sourceFor('saved','en, de',undefined)]) {
    f.sources.splice(0,1,other)
    await f.control('resume')
    const [row]=await f.wait('failed')
    assert.match(row.error,/Schnittfassung/)
    assert.equal(row.bytes,2)
    assert.equal(f.calls.length,before)
  }
  f.sources.splice(0,1,sourceFor('other','en','Kino'),sourceFor('smaller','de,en','Kino'),
    sourceFor('saved','English, Deutsch','Kino'))
  await f.control('resume')
  await f.wait('ready')
  assert.equal(f.calls.at(-1).target.pathname,'/saved.mp4')
  assert.equal(f.calls.at(-1).options.headers.Range,'bytes=2-')
  assert.deepEqual(offlineTrack(f),{language:'de,en',edition:'kino'})
  assert.equal(fs.readFileSync(fileURLToPath(f.play().episode.sources[0].variants[0].url),'utf8'),'abcdef')
})

test('different files cannot share a partial body even with an identical validator and track',async t=>{
  const f=fixture(t,{sources:[sourceFor('old','de','Kino')],fetch:({target,method})=>
    video(method==='HEAD'?null:target.pathname==='/old.mp4'?'xx':'abcdef',6)})
  await f.start()
  assert.equal((await f.wait('failed'))[0].bytes,2)
  f.sources[0]=sourceFor('replacement','deu','Kino')
  await f.reopen()
  await f.control('resume')
  await f.wait('ready')
  assert.equal(f.calls.at(-1).options.headers.Range,undefined)
  assert.equal(fs.readFileSync(fileURLToPath(f.play().episode.sources[0].variants[0].url),'utf8'),'abcdef')
})

test('a replaced film at the same catalog path cannot complete an existing job',async t=>{
  const f=fixture(t,{title:{isSeries:false,imdb:'tt0304141'},heights:[360],
    fetch:({method})=>video(method==='HEAD'?null:'ab',6)})
  await f.start()
  await f.wait('failed')
  const before=f.calls.length
  f.title.imdb='tt0298148'
  await f.control('resume')
  assert.match((await f.wait('failed'))[0].error,/Titel/)
  assert.equal(f.calls.length,before)
})

test('an edited direct media list cannot switch cut between trip preview and transfer',async t=>{
  const ref='media:'+'a'.repeat(64)
  const episode={id:ref,season:1,episode:1,sources:[sourceFor('720','de','Kino')]}
  const title={title:'Urlaub',url:ref,isSeries:false,runtime:1,episodes:[{id:ref,season:1,episode:1}]}
  const media={detail:()=>title,episode:()=>episode}
  const f=fixture(t,{title,media})
  const plan=await f.travel('prepare',{chosen:[ref],minutes:2,bytes:1024})
  assert.equal(plan.items.length,1)
  episode.sources[0].edition='Director'
  assert.equal(await f.travel('start',{token:plan.token}),1)
  assert.match((await f.wait('failed'))[0].error,/Schnittfassung/)
  assert(f.calls.every(c=>c.options.method==='HEAD'))
})

test('old jobs remain readable without inventing track labels, old partials restart safely',async t=>{
  let first=true
  const f=fixture(t,{title:{language:'Deutsch',edition:'Kino'},heights:[360],
    fetch:({method})=>video(method==='HEAD'?null:first?'ab':'abcdef',6)})
  const strip=async()=>{
    const file=jobFile(f),job=JSON.parse(fs.readFileSync(file))
    delete job.track
    delete job.resource
    fs.writeFileSync(file,JSON.stringify(job))
    await f.reopen()
  }
  await f.start()
  await f.wait('failed')
  await strip()
  first=false
  await f.control('resume')
  await f.wait('ready')
  assert.equal(f.calls.at(-1).options.headers.Range,undefined)
  assert.deepEqual(offlineTrack(f),{language:'de',edition:'kino'})
  await strip()
  assert.deepEqual(offlineTrack(f),{language:'',edition:''})
  assert.equal({...f.title,...f.play().title}.edition,undefined)
})

test('an address in a track label or HTTP validator never enters a download record',async t=>{
  const injected='https://media.example/secret?ticket=private'
  const unsafe=fixture(t,{sources:[sourceFor('source','de',injected)]})
  await assert.rejects(unsafe.prepare(),/Videodatei/)
  assert.equal(unsafe.calls.length,0)
  const f=fixture(t,{heights:[360],fetch:({method})=>video(method==='HEAD'?null:'ab',6,{etag:'"'+injected+'"'})})
  await f.start()
  await f.wait('failed')
  assert.doesNotMatch(fs.readFileSync(jobFile(f),'utf8'),/https:|ticket|private/)
})

test('a confirmed travel limit covers existing paused jobs after restart, preview alone has no effect',async t=>{
  let bytes=6
  const f=fixture(t,{heights:[360],title:{isSeries:false,runtime:1,episodes:[{...item,id}]},
    fetch:({method,signal})=>video(method==='HEAD'?null:new ReadableStream({start(c){
      c.enqueue(Buffer.from('ab'))
      signal.addEventListener('abort',()=>c.error(signal.reason),{once:true})
    }}),bytes)})
  await f.start()
  await f.wait('loading')
  const part=jobFile(f).replace(/\.json$/,'.part')
  for (let i=0;i<100 && fs.statSync(part,{throwIfNoEntry:false})?.size!==2;i++) await pause(5)
  await f.control('pause')
  assert.equal((await f.wait('paused'))[0].bytes,2)
  const plan=await f.travel('prepare',{chosen:[url],minutes:2,bytes:8})
  assert.equal(plan.items.length,1)
  assert.equal((await f.jobs())[0].tripLimit,undefined)
  assert.equal(await f.travel('start',{token:plan.token}),0)
  await f.reopen()
  assert.equal((await f.jobs())[0].tripLimit,6)
  bytes=9
  await f.control('resume')
  const [failed]=await f.wait('failed')
  assert.match(failed.error,/Reisebudget/)
  assert.equal(failed.bytes,2)
  assert.equal(f.calls.filter(c=>c.options.method==='GET').length,1)
})

test('rechecking the 512 MiB reserve counts the current 8 MiB block before writing an unknown-length response',async t=>{
  const threshold=8*1024*1024,allowance=threshold+32768
  const f=fixture(t,{fetch:()=>video(new ReadableStream({async start(c){
    c.enqueue(new Uint8Array(threshold))
    await pause(15)
    c.enqueue(new Uint8Array(65536))
    c.close()
  }}))})
  const part=path.join(f.location,'stream.part')
  const written=()=>fs.statSync(part,{throwIfNoEntry:false})?.size || 0
  t.mock.method(fs,'statfsSync',()=>({bavail:reserve+allowance-written(),bsize:1}))
  await assert.rejects(f.net.transfer({...f.candidate,bytes:0},{bytes:0},part,
    new AbortController().signal,()=>{}),/Speicherplatz/)
  assert(written()<=allowance)
})
