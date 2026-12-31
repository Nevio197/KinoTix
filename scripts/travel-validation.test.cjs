const {test}=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const os=require('node:os')
const {pathToFileURL}=require('node:url')
const vm=require('node:vm')
const {checkExtent}=require('../app/media-extent.cjs')
const {watchLink,remainingOption,compatible,eligibleTracks}=require('../app/playback-plan.cjs')

test('A partial MP4 is incomplete even if metadata and almost all pictures are present',async t=>{
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-boundary-'))
  t.after(()=>fs.rmSync(dir,{recursive:true,force:true}))
  const url=pathToFileURL(path.join(dir,'sample.part'))
  function box(type,length,wide) {
    const h=Buffer.alloc(length)
    h.writeUInt32BE(wide?1:length)
    h.write(type,4)
    if(wide)h.writeBigUInt64BE(BigInt(length),8)
    return h
  }
  for(const wide of [true,false]){
    const whole=Buffer.concat([box('ftyp',24),box('moov',40),box('free',8),box('mdat',10000,wide)])
    fs.writeFileSync(url,whole)
    await checkExtent(url)
    fs.writeFileSync(url,whole.subarray(0,-1))
    await assert.rejects(checkExtent(url),/unvollständig/)
  }
  const rest=box('mdat',25)
  rest.writeUInt32BE(0)
  fs.writeFileSync(url,Buffer.concat([box('ftyp',24),rest]))
  await checkExtent(url)
  fs.writeFileSync(url,Buffer.from('other container'))
  await checkExtent(url)
})

test('Decoder errors, early end and a missing thumbnail are distinguished during offline probes',async()=>{
  const code=fs.readFileSync(path.resolve(__dirname,'../app/download-check.js'),'utf8')
  function probe(mode){
    const video={duration:120,videoHeight:720,videoWidth:1280,readyState:4,
      addEventListener(name,fn){this[name]=fn},
      set src(url){this.loadeddata()},
      set currentTime(time) {
        if(mode==='error') {this.error={code:3};this.onerror();return}
        this.ended=mode==='ended' && time>100
        this.seeked()
      },removeAttribute(){},load(){}}
    const document={createElement(type){
      if(type==='video')return video
      throw Error('No canvas')
    }}
    return vm.runInNewContext(code+'\ninspectVideo("file:///sample")',{document})
  }
  await assert.rejects(probe('error'),/nicht lesbar/)
  await assert.rejects(probe('ended'),/nicht lesbar/)
  const data=await probe('noCover')
  assert.equal(data.duration,120)
  assert.equal(data.height,720)
  assert.equal(data.still,undefined)
})

test('An automatic change never discards an explicitly available second language',()=>{
  const variants=[
    {height:1080,language:'Deutsch, English',url:'https://demo.invalid/initial.mp4'},
    {height:720,language:'deu',url:'https://demo.invalid/other.mp4'},
  ]
  const source={edition:'Kino',variants}
  const info={title:{},episode:{sources:[source]},selection:{source:0,quality:0},audioChoice:{language:'en'},
    request:{},mediaURL:variants[0].url,attempted:new Set(),mounted:0}
  const v={duration:600,time:12,buffer:.3,decodedBytes:123456,readyState:2,audioTrack:info.audioChoice}
  assert.equal(compatible({},source,variants[0],source,variants[1]),false)
  watchLink(info,v,8000)
  assert.equal(watchLink(info,v,8200),undefined)
  info.attempted.add(variants[0].url)
  assert(!remainingOption(info))
  variants.push({height:480,language:['eng','de-DE'],url:'https://demo.invalid/same.mp4'})
  assert.deepEqual(eligibleTracks({},info.episode,'en').map(t=>t.quality),[0,2])
  assert.equal(remainingOption(info).quality,2)
  info.attempted.clear()
  assert.equal(watchLink(info,v,8400),2)
})
