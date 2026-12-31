const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {discovery,createDiscovery}=require('../app/discovery.cjs')
const {titleID}=require('../app/catalog-format.cjs')
const {openMedia}=require('../app/media.cjs')
const film=(title,extra)=>({title,genres:['Komödie'],year:2024,...extra})
const hits=(query,rows)=>discovery.search(query,rows).map(hit=>hit.item.title).sort()
function searchWith({rows=[],media={all:()=>[]},getTitle}) {
  const profile={history:{},lists:[]}
  const catalog={localSearchRows:()=>rows,availableRows:async()=>[],has:()=>true}
  return createDiscovery({library:{profile:()=>profile},catalog,media,getTitle}).smartSearch
}

test('Time ranges honor both endpoints, repeated units, mixed units and natural word forms',()=>{
  const rows=[59,60,89,90,100,120,121,null].map((runtime,i)=>film('Test '+i,{runtime}))
  const lengths=query=>discovery.search('Komödie '+query,rows).map(hit=>hit.item.runtime).sort((a,b)=>a-b)
  for(const query of ['zwischen 90 und 120 Minuten','zwischen 90 Minuten und 120 Minuten',
    'von 90 Minuten bis 120 Minuten','90 bis 120 Minuten','90–120 Minuten','von 90 Minuten bis zwei Stunden',
    'zwischen 1h30min und 2h','zwischen anderthalb und zwei Stunden','zwischen 1 Stunde 30 Minuten und zwei Stunden'])
    assert.deepEqual(lengths(query),[90,100,120],query)
  for(const query of ['zwischen 1 Stunde und 2 Stunden','von einer Stunde bis zwei Stunden'])
    assert.deepEqual(lengths(query),[60,89,90,100,120],query)
  assert.deepEqual(lengths('zwischen einer Stunde und 90 Minuten'),[60,89,90])
  assert.deepEqual(lengths('unter 90 Minuten und mindestens 1 Stunde'),[60,89])
  assert.deepEqual(lengths('über 90 Minuten und höchstens zwei Stunden'),[100,120])
  assert.deepEqual(lengths('maximal eine Stunde und 30 Minuten'),[59,60,89,90])
})

test('Subtitles are a separate constraint, independent of the order of the languages',()=>{
  const rows=['English','Deutsch','English (Deutsch Untertitel)','English (Untertitel Deutsch)',
    'Englisch mit deutschen Untertiteln','Deutsch (English subtitles)','de-DE Untertitel','kein Deutsch'].map((language,i)=>film('Probe '+i,{language}))
  for(const query of ['auf Englisch mit deutschen Untertiteln','mit deutschen Untertiteln auf Englisch',
    'mit englischem Ton und deutschen Untertiteln','Englisch mit Untertiteln auf Deutsch']) {
    assert.deepEqual(hits('Komödie '+query,rows),['Probe 2','Probe 3','Probe 4'],query)
  }
  assert.deepEqual(hits('Komödie auf Deutsch',rows),['Probe 1','Probe 5'])
  assert.deepEqual(hits('Komödie auf Deutsch mit englischen Untertiteln',rows),['Probe 5'])
  const answer=discovery.search('Komödie auf Englisch mit deutschen Untertiteln',rows)
  assert.match(answer[0].reason,/Englisch.*Untertitel auf Deutsch/)
})

test('Independent exclusions never turn the other forbidden track into a positive requirement',()=>{
  const rows=['English','Deutsch','Französisch','Deutsch / English','English / French',null,'kein Deutsch']
    .map((language,i)=>film('Ton '+i,{language}))
  for(const query of ['ohne Deutsch und ohne Englisch','weder Deutsch noch Englisch','ohne deutsche und englische Tonspur'])
    assert.deepEqual(hits('Komödie '+query,rows),['Ton 2'],query)
  assert.deepEqual(hits('Komödie auf Englisch ohne Deutsch',rows),['Ton 0','Ton 4'])
  assert.deepEqual(hits('Komödie auf Deutsch und Englisch',rows),['Ton 3'])
  assert.deepEqual(hits('Komödie auf Deutsch oder Englisch',rows),['Ton 0','Ton 1','Ton 3','Ton 4'])
})

test('Series require suitable tracks throughout and local subtitles expose only their language',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-audio-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const file=path.join(dir,'sample.json')
  fs.writeFileSync(file,'{}')
  fs.writeFileSync(path.join(dir,'private.vtt'),'WEBVTT\n\n00:00:00.000 --> 00:00:01.000\nUnsichtbarer Text')
  const media=openMedia(dir)
  function add(id,languages,subtitles) {
    const episodes=languages.map((language,index)=>({season:1,episode:index+1,
      sources:[{language:'Deutsch',variants:[{language,url:'https://demo.invalid/stream.mp4'}]}],
      subtitles:index<subtitles?[{file:'private.vtt',language:'de',label:'Private Bezeichnung'}]:[]}))
    return media.addList(file,film(id,{id,language:'Deutsch',episodes}))
  }
  const title=add('A',['English','en-US'],2)
  add('B',['Deutsch','English'],2)
  add('C',['English','English'],1)
  add('D',['Deutsch','Deutsch'],0)
  const search=searchWith({media})
  const shows=async query=>(await search('Serie Komödie '+query)).results.map(hit=>hit.item.title).sort()
  assert.deepEqual(await shows('auf Deutsch'),['D'])
  assert.deepEqual(await shows('auf Englisch'),['A','C'])
  assert.deepEqual(await shows('ohne deutsche Tonspur'),['A','C'])
  assert.deepEqual(await shows('auf Englisch mit deutschen Untertiteln'),['A'])
  assert.doesNotMatch(JSON.stringify(media.detail(title.url)),/Unsichtbarer Text|Private Bezeichnung|\.vtt|demo\.invalid/)
})

test('Runtime-only queries recheck both short and long cards before enforcing bounds',async()=>{
  const rows=[85,150,87,86,null].map((runtime,i)=>film('Komödie '+i,{runtime,url:titleID('local','/probe-'+i)}))
  const called=new Set()
  const search=searchWith({rows,getTitle:(url,row)=>{
    const i=rows.findIndex(entry=>entry.url===url)
    called.add(i)
    if(i===2) throw Error('offline')
    return {...row,runtime:[150,85,87,88,0][i]}
  }})
  const answer=await search('Komödie unter 90 Minuten')
  assert.deepEqual(answer.results.map(hit=>hit.item.runtime).sort(),[85,88])
  assert.equal(called.size,5)
  assert.equal(answer.uncheckedRuntime,1)
  assert.equal(answer.uncheckedAudio,0)
})

test('A bounded detail check prioritizes an explicitly named candidate and never falls back to unverified cards',async()=>{
  const rows=Array.from({length:18},(_,i)=>film(i===17?'Fernes Land':'Kino '+i,{url:titleID('local','/probe-'+i),runtime:85}))
  let count=0
  const search=searchWith({rows,getTitle:(url,row)=>{
    count++
    return {...row,runtime:row.title==='Fernes Land'?88:130}
  }})
  const response=await search('Komödie Fernes Land höchstens 1h30min')
  assert.deepEqual(response.results.map(hit=>hit.item.title),['Fernes Land'])
  assert.equal(count,12)
  assert.equal(response.uncheckedRuntime,6)
})
