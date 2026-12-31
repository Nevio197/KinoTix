'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const vm=require('node:vm')
const {checkSource}=require('../app/source-check.cjs')
const {previews,trailerInfo}=require('../app/previews.cjs')

const sample='https://catalog.example.org/stream'
const playlist='#EXTM3U\r\n#EXT-X-TARGETDURATION:5\r\n#EXTINF:5,\r\n1.ts\r\n#EXT-X-ENDLIST'
const inspect=(type,body,redirect,headers={})=>checkSource(sample,{
  detectBlock:async()=>false,
  fetcher:async(url,options)=>{
    assert.equal(options.credentials,'omit')
    assert.equal(options.redirect,'manual')
    if(redirect && url===sample)return new Response(null,{status:302,headers:{location:redirect}})
    return new Response(body,{headers:{'content-type':type,...headers}})
  }
})

test('HLS is identified by MIME type, a redirect or an explicit text playlist without storing the target',async()=>{
  for(const [type,redirect] of [
    ['Application/Vnd.Apple.MpegURL; charset=UTF-8'],
    ['application/x-mpegurl','/signed?private=example'],
    ['application/octet-stream','/cdn/film.M3U8?private=example'],
    ['audio/mpegurl'],['text/plain'],['']
  ]){
    const row=await inspect(type,playlist,redirect)
    assert.equal(row.kind,'video')
    assert.equal(row.hls,true)
    assert.equal(row.url,sample)
    assert.doesNotMatch(JSON.stringify(row),/private=|signed|film\.M3U8/)
  }
})

test('Ordinary videos, web pages, empty streams and insecure redirects are not promoted to HLS',async()=>{
  const plain=await inspect('video/mp4','mp4')
  assert.equal(plain.kind,'video')
  assert.equal(Object.hasOwn(plain,'hls'),false)
  for(const row of [
    await inspect('text/html','<html>Unavailable</html>','/cdn/film.m3u8'),
    await inspect('text/plain','#EXTM3U\n#EXTINF:5,\nmusic.mp3'),
    await inspect('application/vnd.apple.mpegurl',null,null,{'content-length':'0'}),
    await inspect('application/x-mpegurl',playlist,'http://other.example.org/movie.m3u8'),
    await inspect('application/x-mpegurl',playlist,null,{'cf-mitigated':'challenge'})
  ]){
    assert.notEqual(row.kind,'video')
    assert.equal(Object.hasOwn(row,'hls'),false)
  }
})

const potter={imdb:'tt0304141',year:2004,title:'Harry Potter und der Gefangene von Askaban'}
test('Only the bundled matching trailer can be read and closing the preview invalidates all ranges',async()=>{
  const page=trailerInfo(potter).page
  const address='https://vod-cache-1.cdnflix.de/clips/test/public/fixture.mp4'
  const unrelated={title:'Anderer Film',imdb:'tt99999991',trailerPage:page,trailer:{url:address}}
  assert.equal(trailerInfo(unrelated),null)
  assert.equal(trailerInfo({...potter,isSeries:true}),null)
  assert.equal(trailerInfo({...potter,year:2025}),null)
  const requests=[]
  const service=previews(async(url,options)=>{
    requests.push(url===page.url?'page':'clip')
    assert.equal(options.redirect,'error')
    if(url===page.url)return new Response([
      ['title',page.title],['type','video'],['video:type','video/mp4'],['video:secure_url',address]
    ].map(([k,v])=>'<meta property="og:'+k+'" content="'+v+'">').join(''))
    assert.equal(url,address)
    assert.equal(options.headers.Range,'bytes=0-3')
    return new Response(new Uint8Array([0,1,2,3]),{status:206,headers:{'content-range':'bytes 0-3/8'}})
  })
  assert.equal(await service.open(unrelated,1),null)
  const trailer=await service.open(potter,2)
  assert.equal(trailer.language,'de')
  const range={token:2,first:0,last:3}
  assert.equal(await service.range({...range,token:1}),null)
  assert.equal(await service.range({...range,last:600000}),null)
  assert.deepEqual(await service.range(range),new Uint8Array([0,1,2,3]))
  service.close(2)
  assert.equal(await service.range(range),null)
  assert.deepEqual(requests,['page','clip'])
})

// A controlled clock, viewport and media element let the renderer tests run
// offline under node --test on either desktop OS. The full Electron smoke
// test exercises native decoding separately.
const script=file=>fs.readFileSync(path.join(__dirname,'..','app',file),'utf8')
const settle=()=>new Promise(resolve=>setImmediate(resolve))
const box=(x,y,w,h)=>({left:x,top:y,right:x+w,bottom:y+h,width:w,height:h})
class Node extends EventTarget {
  constructor(tag){
    super()
    this.tag=tag
    this.dataset={}
    this.children=[]
    this.box=box(80,100,150,240)
    const classes=new Set()
    this.classList={add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)}
  }
  append(...nodes){for(const node of nodes){node.parentNode=this;this.children.push(node)}}
  prepend(node){node.parentNode=this;this.children.unshift(node)}
  remove(){
    if(!this.parentNode)return
    this.parentNode.children=this.parentNode.children.filter(child=>child!==this)
    this.parentNode=null
  }
  replaceWith(node){
    if(!this.parentNode)return
    const parent=this.parentNode
    parent.children[parent.children.indexOf(this)]=node
    node.parentNode=parent
    this.parentNode=null
  }
  get isConnected(){return this.tag==='main' || !!this.parentNode?.isConnected}
  getBoundingClientRect(){return this.box}
  closest(selector){return selector==='.cards'?this.shelf:null}
  contains(node){return this===node || this.children.some(c=>c.contains(node))}
  querySelector(selector){
    if(selector.includes('img'))return this.children.find(n=>n.tag==='img' || n.tag==='svg')
    if(selector==='.card-art')return this.children.find(n=>n.className==='card-art')
  }
  setAttribute(name,value){this[name]=value}
  removeAttribute(name){delete this[name]}
  matches(name){return name===':focus-visible'}
  async play(){this.paused=false;this.dispatchEvent(new Event('playing'))}
  pause(){this.paused=true}
  load(){}
  send(name,values={}){this.dispatchEvent(Object.assign(new Event(name),values))}
}

function fixture(){
  const main=new Node('main')
  main.box=box(0,40,1200,690)
  const messages=[],observers=[],timers=new Map()
  const response={url:'https://demo.invalid/official-trailer.mp4',language:'de'}
  const settings={open:false}
  let videoRequest=async()=>response,coverRequest=async()=>null,serial=0
  const document=Object.assign(new Node('document'),{
    documentElement:new Node('html'),
    querySelector:key=>key==='#main'?main:key==='#link-dialog'?{open:false}:null,
    createElement:tag=>new Node(tag),createElementNS:(_,tag)=>new Node(tag)
  })
  const window=Object.assign(new Node('window'),{kino:{request:async(name,params)=>{
    messages.push({name,params})
    if(name==='preview-open')return videoRequest()
    if(name==='catalog-cover')return coverRequest()
  }}})
  class Observer {
    constructor(call){this.call=call;observers.push(this)}
    observe(target){this.target=target}
    unobserve(){}
    disconnect(){this.target=null}
  }
  const context=vm.createContext({window,document,settings,innerWidth:1200,innerHeight:740,AbortController,
    IntersectionObserver:Observer,
    setTimeout:(run,ms)=>{timers.set(++serial,{run,ms});return serial},
    clearTimeout:id=>timers.delete(id)})
  vm.runInContext(script('experience.js'),context)
  const ui=script('ui.js')
  vm.runInContext(ui.slice(0,ui.indexOf('const lastEpisode')),context)
  const {previewPlayer,art}=vm.runInContext('({previewPlayer,art})',context)
  function card(item={...potter,poster:'https://demo.invalid/poster.png'}){
    const owner=new Node('button')
    const holder=art(item)
    main.append(owner)
    owner.append(holder)
    previewPlayer.bind(owner,item)
    return {owner,holder,video:()=>holder.children.find(n=>n.tag==='video')}
  }
  async function run(ms){
    for(const [id,timer] of [...timers])if(timer.ms<=ms){
      timers.delete(id)
      timer.run()
    }
    await settle()
  }
  return {main,window,document,previewPlayer,context,messages,card,observers,run,response,
    onOpen:fn=>{videoRequest=fn},onCover:fn=>{coverRequest=fn}}
}

test('Focus dwell gives a single silent preview, with immediate cancellation when clipped by a shelf',async()=>{
  const f=fixture(),a=f.card(),b=f.card()
  a.owner.send('focusin')
  await f.run(1900)
  assert.equal(f.messages.length,0)
  await f.run(1950)
  const clip=a.video()
  assert.ok(clip.muted && !clip.paused)
  b.owner.send('pointerenter',{pointerType:'mouse'})
  assert.ok(clip.paused && !clip.isConnected)
  await f.run(1950)
  assert.ok(b.video().muted && !a.video())
  b.holder.shelf=new Node('shelf')
  b.holder.shelf.box=box(450,100,200,260)
  f.document.send('scroll')
  assert.equal(b.video(),undefined)
  assert.deepEqual(f.messages.map(x=>x.name),['preview-open','preview-stop','preview-open','preview-stop'])
})

test('Delayed cover replacement and image errors preserve the same playing video',async()=>{
  const f=fixture()
  let complete
  f.onCover(()=>new Promise(resolve=>{complete=resolve}))
  const a=f.card({...potter,url:'catalog:demo:QQ'})
  f.observers[0].call([{target:a.holder,isIntersecting:true}])
  a.owner.send('pointerenter',{pointerType:'mouse'})
  await f.run(1950)
  const clip=a.video()
  complete('https://demo.invalid/late-cover.png')
  await settle()
  assert.ok(clip && clip.isConnected && a.video()===clip)
  a.holder.querySelector('img').send('error')
  assert.ok(clip.isConnected && !clip.paused && a.video()===clip)
  a.owner.send('pointerleave')
  assert.equal(a.video(),undefined)
  assert.equal(a.holder.children[0].tag,'svg')
})

test('A stale response or stale observer cannot interrupt the current preview',async()=>{
  const f=fixture(),a=f.card()
  let slow
  f.onOpen(()=>new Promise(resolve=>{slow=resolve}))
  a.owner.send('focusin')
  await f.run(1950)
  const old=f.observers.at(-1)
  a.owner.send('focusout',{relatedTarget:null})
  f.onOpen(()=>f.response)
  a.owner.send('focusin')
  await f.run(1950)
  const clip=a.video()
  slow(f.response)
  old.call([{isIntersecting:false,intersectionRatio:0}])
  await settle()
  assert.ok(clip.isConnected && !clip.paused && a.video()===clip)
  f.document.send('focusin')
  assert.ok(clip.paused && !clip.isConnected)
})

test('Touch requires an explicit action, automatic opt-out still permits a manual preview, and blur stops it',async()=>{
  const f=fixture(),hero=new Node('hero'),controls=new Node('controls')
  f.main.append(hero)
  hero.append(controls)
  f.previewPlayer.detailPreview(hero,controls,{...potter,trailerPage:true})
  const toggle=controls.children[0]
  hero.send('pointerenter',{pointerType:'touch'})
  await f.run(2000)
  assert.equal(f.messages.length,0)
  vm.runInContext('userOptions.previews=false',f.context)
  hero.send('pointerenter',{pointerType:'mouse'})
  await f.run(2000)
  assert.equal(f.messages.length,0)
  toggle.send('click')
  await f.run(0)
  assert.equal(toggle['aria-pressed'],'true')
  assert.equal(hero.children[1].muted,true)
  f.window.send('blur')
  assert.equal(toggle['aria-pressed'],'false')
  assert.equal(hero.children.length,1)
})

test('Series, offscreen elements and videos rejected by the preview decoder keep their covers',async()=>{
  const f=fixture(),series=f.card({...potter,isSeries:true}),movie=f.card()
  series.owner.send('focusin')
  await f.run(1950)
  movie.owner.send('focusin')
  movie.holder.box=box(0,900,100,100)
  await f.run(1950)
  assert.equal(f.messages.length,0)
  movie.holder.box=box(80,100,150,240)
  f.onOpen(()=>({...f.response,source:'VIDEOBUSTER'}))
  movie.owner.send('focusin')
  await f.run(1950)
  assert.equal(movie.video(),undefined)
  assert.equal(movie.holder.children[0].tag,'img')
  assert.deepEqual(f.messages.map(x=>x.name),['preview-open','preview-stop'])
})
