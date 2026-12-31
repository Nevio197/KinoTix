const assert=require('node:assert/strict')
const {test}=require('node:test')
const {openCatalogFailover}=require('../app/catalog-failover.cjs')
const {titleID,episodeID,decodeTitle}=require('../app/catalog-format.cjs')

function title(id,path='/serien/test',extra={}) {
  const url=titleID(id,path)
  const episodes=[{season:1,episode:1},{season:2,episode:3}].map(row=>({...row,id:episodeID(url,row.season,row.episode)}))
  return {url,title:'Die Serie (2022)',isSeries:true,year:2022,episodes,...extra}
}
const primary=title('eins'), secondary=title('zwei'), third=title('drei')
const failure=Object.assign(Error('Primärquelle ist offline.'),{code:'browser-check'})
const video={name:'Quelle 1',variants:[{height:0,url:'https://video.example/a.mp4'}]}

function setup(available=[secondary,third]) {
  const calls=[]
  const rows=[primary,...available]
  const providers=['eins','zwei','drei'].map(id=>({id,name:'Katalog '+id,origin:'https://'+id+'.example'}))
  const state={online:false}
  const catalog={
    list:()=>providers,
    async searchResults(query,id) {
      calls.push(['search',id,query])
      return {items:rows.filter(row=>decodeTitle(row.url).id===id)}
    },
    async detail(url) {
      calls.push(['detail',url])
      if (url===primary.url && !state.online) throw failure
      return rows.find(row=>row.url===url)
    },
    async playback(url,season,episode) {
      calls.push(['play',url,season,episode])
      if (url===primary.url && !state.online) throw failure
      const row=rows.find(item=>item.url===url)
      return {title:row,episode:{...row?.episodes.find(ep=>ep.season===season && ep.episode===episode),sources:[video]}}
    },
  }
  return {catalog,providers,state,calls,router:openCatalogFailover(catalog,()=>primary)}
}

test('normal catalog succeeds first; source recovery is checked on every new playback',async()=>{
  const {router,state,calls}=setup()
  const detail=await router.detail(primary.url)
  assert.equal(detail.url,primary.url)
  assert.deepEqual(detail.episodes,primary.episodes)
  assert.equal(detail.playbackProvider,'Katalog zwei')
  const alternative=await router.playback(primary.url,2,3)
  assert.equal(alternative.title.url,primary.url)
  assert.equal(alternative.title.playbackCatalogId,'zwei')
  assert.deepEqual(alternative.episode,{...primary.episodes[1],sources:[video]})
  assert.ok(!calls.some(([action,id])=>action==='search' && id==='drei'))
  calls.length=0
  state.online=true
  assert.deepEqual(await router.detail(primary.url),primary)
  assert.equal((await router.playback(primary.url,2,3)).title,primary)
  assert.deepEqual(calls,[['detail',primary.url],['play',primary.url,2,3]])
})

test('empty episodes, empty variants and a previously failed actual source continue in source order',async()=>{
  const {router,catalog,calls,state}=setup()
  state.online=true
  const read=catalog.detail,play=catalog.playback
  catalog.detail=async url=>url===primary.url ? {...primary,episodes:[]} : read(url)
  catalog.playback=async (url,...args)=>url===primary.url ? {title:primary,episode:{...primary.episodes[0],sources:[{variants:[]}]}} : play(url,...args)
  assert.equal((await router.detail(primary.url)).playbackCatalogId,'zwei')
  assert.equal((await router.playback(primary.url,1,1)).title.playbackCatalogId,'zwei')
  calls.length=0
  const retry=await router.playback(primary.url,1,1,null,{excludeCatalogIds:new Set(['eins','zwei'])})
  assert.equal(retry.title.playbackCatalogId,'drei')
  assert.deepEqual(calls.map(row=>row[1]),['drei',third.url,third.url])
})

test('no other show, season, remake or ambiguous match reaches the player',async()=>{
  for (const values of [
    [{...secondary,isSeries:false}], [{...secondary,title:'Die weitere Serie (2022)'}],
    [{...secondary,year:2021}], [{...secondary,year:null,title:'Die Serie'}],
    [{...secondary,episodes:[secondary.episodes[0]]}],
    [secondary,title('zwei','/zweiter-treffer')],
  ]) {
    const {router,calls}=setup(values)
    await assert.rejects(router.playback(primary.url,2,3),error=>error.cause===failure && error.code===failure.code && /Staffel 2, Folge 3/.test(error.message))
    assert.equal(calls.filter(row=>row[0]==='play').length,1)
  }
})

test('conflicting IMDb rejects a homonym even with equal year; IMDb can disambiguate remakes',async()=>{
  const original={...primary,imdb:'tt1234567'}
  const other={...secondary,imdb:'tt7654321'}
  const match=title('zwei','/derselbe-titel',{imdb:original.imdb})
  const {catalog}=setup([other,match])
  const router=openCatalogFailover(catalog,()=>original)
  assert.equal((await router.playback(original.url,2,3)).title.imdb,original.imdb)
  const rejected=openCatalogFailover(setup([other]).catalog,()=>original)
  await assert.rejects(rejected.playback(original.url,2,3),error=>error.cause===failure)
})

test('resume detail requires the requested episode and one active provider keeps its original diagnostic',async()=>{
  const {router,providers}=setup([{...secondary,episodes:[secondary.episodes[0]]},third])
  const hint={...primary,season:2,episode:3}
  assert.equal((await router.detail(primary.url,hint)).playbackCatalogId,'drei')
  providers.splice(1)
  await assert.rejects(router.detail(primary.url,hint),error=>error===failure)
})

test('missing identity never searches and an excluded or removed catalog is never fetched',async()=>{
  const {catalog,providers,calls}=setup()
  const router=openCatalogFailover(catalog)
  await assert.rejects(router.playback(primary.url,1,1,{...primary,url:secondary.url}),error=>error===failure)
  assert.deepEqual(calls,[['play',primary.url,1,1]])
  providers[1].origin=providers[0].origin
  assert.equal((await router.detail(primary.url,primary)).playbackCatalogId,'drei')
  assert.ok(!calls.some(row=>row[1]==='zwei' || row[1]===secondary.url))
  providers.shift()
  await assert.rejects(router.detail(primary.url,primary),/Katalog auf diesem Gerät/)
})

test('secondary playback response must still contain the requested series, episode and playable HTTPS variant',async()=>{
  for (const change of [
    value=>({...value,episode:{...value.episode,episode:4}}),
    value=>({...value,episode:{...value.episode,sources:[{variants:[{url:'https://user:password@example.org/a.mp4'}]}]}}),
    value=>({...value,title:{...value.title,title:'Andere Serie (2022)'}}),
  ]) {
    const {catalog,router}=setup()
    const play=catalog.playback
    catalog.playback=async (url,...args)=>url===secondary.url ? change(await play(url,...args)) : play(url,...args)
    assert.equal((await router.playback(primary.url,2,3)).title.playbackCatalogId,'drei')
  }
})

test('a stronger original reference disambiguates previously cached titles and sitemap labels',async()=>{
  const old={...primary,title:'Die Serie',year:null}
  const wanted={...old,imdb:'tt1234567',year:2022}
  const {catalog}=setup([{...secondary,title:'Die Serie 2022',imdb:'tt7654321'},{...third,imdb:wanted.imdb}])
  const search=catalog.searchResults
  catalog.searchResults=async (...args)=>({items:(await search(...args)).items.map(row=>({...row,title:'Die Serie 2022',year:null}))})
  const read=catalog.detail
  let online=true
  catalog.detail=async url=>url===primary.url && online ? old : read(url)
  const router=openCatalogFailover(catalog)
  await router.detail(primary.url)
  online=false
  assert.equal((await router.detail(primary.url,wanted)).playbackCatalogId,'drei')
})

test('conflicting details keep local playback but cannot be used for automatic fallback or guessing a new title',async()=>{
  const wanted={...primary,isSeries:false,title:'Shrek 2',year:2004}
  const different={...wanted,title:'Harry Potter und der Gefangene von Askaban',imdb:'tt0304141'}
  const {catalog,calls}=setup([{...different,url:secondary.url}])
  const read=catalog.detail
  const play=catalog.playback
  catalog.detail=async url=>url===primary.url?different:read(url)
  catalog.playback=async(url,...args)=>url===primary.url?{title:different,episode:{...primary.episodes[0],sources:[video]}}:play(url,...args)
  const router=openCatalogFailover(catalog)
  assert((await router.detail(wanted.url,wanted)).identityConflict)
  const local=await router.playback(wanted.url,1,1,wanted)
  assert(local.title.identityConflict)
  assert.deepEqual(local.episode.sources,[video])
  await assert.rejects(router.playback(wanted.url,1,1,{...wanted,identityConflict:true},{excludeCatalogIds:new Set(['eins'])}))
  assert.equal(calls.filter(([op])=>op==='search').length,0)
  const alias={...different,title:'Harry Potter and the Prisoner of Azkaban'}
  assert(!(await router.detail(wanted.url,alias)).identityConflict)
})
