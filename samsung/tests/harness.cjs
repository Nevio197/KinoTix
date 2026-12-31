'use strict'

const path = require('node:path')
const fs = require('node:fs')
const {tmpdir} = require('node:os')
const {randomUUID} = require('node:crypto')
const {execFileSync} = require('node:child_process')
const {chromium} = require('playwright')
const {strict:assert} = require('node:assert')

const root = path.resolve(process.env.WIDGET_DIR || path.join(__dirname,'../widget'))
const output = process.env.KT_TEST_OUT
const errors = new WeakMap()
const sample = new Map()

function movie(seconds, hue) {
  const id = seconds + '/' + hue
  if (sample.has(id)) return sample.get(id)
  const staging = fs.mkdtempSync(path.join(tmpdir(),'kt-tizen-'))
  const file = path.join(staging,'sample.webm')
  try {
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=320x180:rate=6:duration='+seconds,
      '-vf','hue=h='+hue,'-c:v','libvpx','-crf','36','-g','8','-threads','2','-deadline','realtime','-b:v','96k',file])
    const bytes = fs.readFileSync(file)
    sample.set(id, bytes)
    return bytes
  } finally { fs.rmSync(staging,{recursive:true,force:true}) }
}

function video(route, bytes) {
  const request = route.request()
  const range = /bytes=(\d+)-(\d*)/.exec(request.headers().range || '')
  const start = Number(range?.[1] || 0)
  const end = Math.min(bytes.length - 1, Number(range?.[2] || bytes.length - 1))
  const headers = {'content-type':'video/webm','accept-ranges':'bytes'}
  if (range) headers['content-range'] = 'bytes '+start+'-'+end+'/'+bytes.length
  return route.fulfill({status:range ? 206 : 200, headers, body:bytes.subarray(start, end+1)})
}

function fixture() {
  return [
    {name:'Unter dem Nordlicht', year:2023, imdb:'tt33300001', genres:['Abenteuer','Drama'], runtime:106, language:'de'},
    {name:'Die zweite Welle', year:2024, imdb:'tt33300002', genres:['Science-Fiction'], runtime:97, language:'de'},
    {name:'Das Rätsel', year:2025, imdb:'tt33300003', genres:['Mystery'], runtime:150, language:'en'},
    {name:'Die Inseln', year:2022, imdb:'tt33300004', genres:['Abenteuer'], runtime:30, language:'de',series:true}
  ]
}

const source = () => ({
  version:1, id:'neutral', origin:'https://catalog.example.org', name:'Katalog',
  mediaHosts:['media.example.org'], resourceHosts:['widget.example.org'],
  listing:{root:'#catalog',items:'#catalog a[href]'},
  detail:{title:'h1', description:'.synopsis', poster:'img', imdb:'a.imdb', groups:'.video',
    controls:'[data-episode][data-source]',sourceAttribute:'data-source',episodeAttribute:'data-episode',seriesPrefix:'/series/'},
  player:{}
})

function pageHTML(url, films) {
  if (url.pathname === '/') return '<main id="catalog">' + films.map((row,i) =>
    '<a href="/'+(row.series?'series':'films')+'/'+i+'" data-imdb="'+(row.imdb||'')+'" data-year="'+row.year+
    '" data-runtime="'+(row.runtime||'')+'" data-audio-languages="'+(row.language||'')+'" data-genres="'+row.genres.join(',')+
    '"><img src="https://widget.example.org/cover.svg">'+(row.listingName ?? row.name)+'</a>').join('')+'</main>'
  const index = Number(url.pathname.split('/').pop())
  const row = films[index]
  if (!row) return ''
  const feature = 'https://media.example.org/main-'+index+'.webm'
  const trailers = ['en','de'].map(language => ({'@type':'VideoObject', name:row.name+' Trailer', inLanguage:language,
    contentUrl:'https://media.example.org/trailer-'+language+'.webm', duration:'PT6S'}))
  const runtime = row.detailRuntime ?? row.runtime
  const imdb = row.detailImdb ?? row.imdb
  const schema = {'@type':row.series?'TVSeries':'Movie', name:row.schemaName ?? row.name, datePublished:row.schemaYear ?? row.year, genre:row.genres,
    audioLanguage:row.detailAudio ?? row.language, inLanguage:row.originalLanguage,
    sameAs:[row.schemaImdb ?? imdb,...row.otherIds || []].filter(Boolean).map(id=>'https://www.imdb.com/title/'+id),
    duration:runtime?'PT'+runtime+'M':undefined}
  if (index===0 || row.explicitTrailer) schema.trailer = trailers
  if (index===1) schema.video = trailers[0]
  if (index===2) schema.trailer = {...trailers[0],contentUrl:feature}
  const urls = (row.episodes || (row.series ? ['1-1','1-2','1-3','2-1'] : ['1-1'])).map(id=>[id,feature])
  return '<h1>'+row.name+(row.year?' ('+row.year+')':'')+'</h1><img src="https://widget.example.org/cover.svg">'+
    '<a class="imdb" href="https://imdb.com/title/'+(imdb||'')+'">ID</a><p class="synopsis">'+(row.description||'')+'</p>'+
    '<script type="application/ld+json">'+JSON.stringify(schema)+'</script><div class="video">'+urls.map(([n,src]) =>
    '<button data-source="'+src+'" data-episode="'+n+'">Abspielen</button>').join('')+'</div>'
}

async function launch() {
  return chromium.launch({executablePath:process.env.CHROME_BIN || undefined, headless:true,
    args:['--autoplay-policy=no-user-gesture-required','--mute-audio']})
}

async function setup(browser, options={}) {
  const {width=1920, height=1080, films=fixture(), actor, transport, duration=45, before, noSource=false} = options
  const context = await browser.newContext({viewport:{width,height}, reducedMotion:'reduce'})
  let widgetDirectory=options.prior || root
  const page = await context.newPage()
  page.setDefaultTimeout(7500)
  const requests = []
  const failures = []
  errors.set(page, failures)
  page.on('pageerror', e => failures.push(e.message))
  if (options.publicPreview) {
    await page.exposeFunction('publicTrailerRange',async (address,range)=>{
      if (!/^https:\/\/vod-cache-\d+\.cdnflix\.de\/clips\/[a-zA-Z0-9_-]+\/public\/[a-zA-Z0-9_/-]+\.mp4$/.test(address) ||
          !/^bytes=\d+-\d+$/.test(range)) throw Error('Not a trailer')
      requests.push('public-trailer')
      const response=await fetch(address,{redirect:'error',headers:{Range:range},signal:AbortSignal.timeout(10000)})
      if(response.status!==206)throw Error('Public trailer HTTP '+response.status)
      return Buffer.from(await response.arrayBuffer()).toString('base64')
    })
    await page.exposeFunction('publicTrailerPage',async address=>{
      const url=new URL(address)
      assert.equal(url.origin,'https://www.videobuster.de')
      assert.ok(/^\/trailer\/[0-9]+\/[a-z0-9-]+-trailer$/.test(url.pathname))
      assert.equal(url.search,'')
      const response=await fetch(url,{redirect:'error',signal:AbortSignal.timeout(10000)})
      if(!response.ok)throw Error('Public trailer HTTP '+response.status)
      return response.text()
    })
  }
  await page.exposeFunction('catalogRequest',async address => {
    const url = new URL(address)
    if (url.hostname !== 'catalog.example.org') return {url:address,body:'{}', status:404}
    const body = options.catalogPage ? await options.catalogPage(url,
      (path=url.pathname)=>pageHTML(new URL(path,url),films)) : pageHTML(url,films)
    return {url:address,body,status:body?200:404}
  })
  if (actor) {
    await page.exposeFunction('accountRequest',async (name,p) => {
      assert.ok(['room','profile'].includes(name))
      const data = JSON.stringify(p)
      assert.doesNotMatch(data,/https?:|catalog:|\.webm|example\.org|@|Bearer |access_token|refresh_token|supabase/i)
      return transport(name,p)
    })
  }
  await page.addInitScript(({catalog, actor, settings}) => {
    const prefix = 'kinotix.samsung.'+(actor||'guest')+'.v1'
    if (!localStorage.getItem(prefix)) {
      const row = {kind:'catalog',item_id:catalog.id,updated_at:Date.now(),value:{source:catalog}}
      localStorage.setItem(prefix,JSON.stringify({rows:{['catalog:'+catalog.id]:row},views:[],bookmarks:[]}))
    }
    const id = 'kinotix.samsung.settings.v1'
    if (!localStorage.getItem(id)) localStorage.setItem(id, JSON.stringify({startup:false,autoSkip:false,...settings}))
  }, {catalog:{...source(),...options.catalog}, actor, settings:options.settings||{}})
  if (before) await page.addInitScript(before)
  await page.route('**/*', async route => {
    const url = new URL(route.request().url())
    const file = url.pathname.slice(1) || 'index.html'
    if (options.publicPreview && /^https:\/\/vod-cache-\d+\.cdnflix\.de\/clips\/[a-zA-Z0-9_-]+\/public\/[a-zA-Z0-9_/-]+\.mp4$/.test(url.href)) {
      requests.push('public-trailer')
      return route.continue()
    }
    if (file==='film-model.json' && options.noModel || file==='cover.svg' && options.noPoster) return route.abort()
    if (url.hostname === 'media.example.org') {
      requests.push(file)
      if (noSource) return route.abort()
      if (file.startsWith('trailer')) return video(route,movie(6,180))
      if (file==='other-duration.webm') return video(route,movie(56,90))
      return video(route,movie(duration,0))
    }
    if (url.hostname !== 'widget.example.org' || file.includes('/')) return route.abort()
    if (file === 'transport.js') return route.fulfill({contentType:'text/javascript',body:
      'window.KinoTransport={request:async(address,q)=>{if(q?.headers?.Range) return {status:206,body:'+
      'Uint8Array.from(atob(await publicTrailerRange(address,q.headers.Range)),c=>c.charCodeAt(0))};'+
      'return catalogRequest(address)},text:'+(options.publicPreview?'address=>publicTrailerPage(address)':
        'async function(){throw Error("offline")}')+'}'})
    if (actor && file === 'account.js') return route.fulfill({contentType:'text/javascript',body:
      'window.KinoAccount={create(options){window.testAccountChange=options.onAccount;return {start:()=>options.onAccount({id:"'+actor+'"}),status:()=>({connected:true}),'+
      'exchange:async()=>{},features:(name,p)=>accountRequest(name,p)}}}'})
    if (file === 'cover.svg') return route.fulfill({contentType:'image/svg+xml',body:
      '<svg xmlns="http://www.w3.org/2000/svg" width="180" height="270"><rect width="100%" height="100%" fill="#cf4128"/></svg>'})
    if (file === 'supabase.json') return route.fulfill({contentType:'application/json',body:'{}'})
    const asset = path.join(widgetDirectory,file)
    return fs.existsSync(asset) ? route.fulfill({path:asset}) : route.fulfill({status:404,body:''})
  })
  await page.goto('https://widget.example.org/')
  await page.locator('[data-focus^="home:"]').first().waitFor()
  const key = id => page.locator('[data-focus="'+id+'"]')
  const tap = async id => { await key(id).focus(); await page.keyboard.press('Enter') }
  const card = index => page.locator('[data-focus^="home:"]').nth(index)
  const view = async name => {
    if (!output) return
    fs.mkdirSync(output,{recursive:true})
    await page.screenshot({path:path.join(output,name+'.png')})
  }
  const upgrade=async()=>{widgetDirectory=root;await page.reload()}
  return {context,page,key,tap,card,view,requests,failures,upgrade,close:async () => {
    await context.close()
    assert.deepEqual(failures,[])
  }}
}

module.exports = {launch, setup, fixture, randomUUID, movie}
