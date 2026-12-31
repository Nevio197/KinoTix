'use strict'
const {test,before,after} = require('node:test')
const assert = require('node:assert/strict')
const {mkdtempSync,readFileSync,rmSync} = require('node:fs')
const {join} = require('node:path')
const {tmpdir} = require('node:os')
const {execFileSync} = require('node:child_process')
const {launch,setup} = require('./harness.cjs')

let browser
before(async()=>{browser=await launch()})
after(async()=>browser?.close())

function trailer(){
  const dir=mkdtempSync(join(tmpdir(),'kt-trailer-'))
  const path=join(dir,'preview.mp4')
  try {
    // Keep moov at the end so starting the preview requires a second range.
    execFileSync('ffmpeg',['-loglevel','error','-f','lavfi','-i','testsrc2=size=480x270:rate=24:duration=7',
      '-an','-vcodec','libx264','-preset','ultrafast','-threads','2','-g','24','-crf','20',path])
    const data=readFileSync(path)
    assert.ok(data.lastIndexOf('moov')>65536)
    return data.toString('base64')
  } finally { rmSync(dir,{recursive:true,force:true}) }
}

test('MSE decodes a tail-indexed MP4 with bounded local ranges and releases it on blur',async()=>{
  const {page,requests,close}=await setup(browser,{settings:{autoTrailer:false}})
  await page.evaluate(base64=>{
    const bytes=Uint8Array.from(atob(base64),c=>c.charCodeAt(0))
    const ranges=[]
    const ctrl=new AbortController()
    const result=window.previewTest={ranges,failure:false,closed:false}
    const video=document.createElement('video')
    video.muted=true
    video.id='test-mse'
    document.body.append(video)
    const read=async(_,start,end,signal)=>{
      signal.addEventListener('abort',()=>{result.closed=true},{once:true})
      ranges.push([start,end])
      return bytes.slice(start,end+1)
    }
    // A strict test URL is consumed only by the in-memory read function.
    const url='https://vod-cache-1.cdnflix.de/clips/test/public/fixture.mp4'
    const fail=()=>{result.failure=true}
    const stop=KinoTrailerStream.start({url,video,read,signal:ctrl.signal,fail})
    if(!stop)throw Error('MSE support missing')
    window.addEventListener('blur',()=>{
      ctrl.abort()
      stop()
      video.pause()
      video.removeAttribute('src')
      video.load()
    },{once:true})
    video.play().catch(fail)
  },trailer())
  await page.waitForFunction(()=>window.previewTest.failure || document.querySelector('#test-mse').currentTime>.4)
  const info=await page.evaluate(()=>{
    const video=document.querySelector('#test-mse')
    return [window.previewTest.failure,video.videoWidth,video.videoHeight,Math.round(video.duration)]
  })
  assert.deepEqual(info,[false,480,270,7])
  await page.evaluate(()=>window.dispatchEvent(new Event('blur')))
  const {ranges,closed}=await page.evaluate(()=>window.previewTest)
  assert.ok(closed)
  assert.deepEqual(ranges[0],[0,65535])
  assert.ok(ranges.length>=3 && ranges[1][0]>65536)
  assert.ok(ranges.every(([start,end])=>end-start+1<=384*1024))
  assert.deepEqual(requests,[])
  await close()
})

test('MSE rejects URL variants, cancelled work and an oversized response',async()=>{
  const {page,requests,close}=await setup(browser,{settings:{autoTrailer:false}})
  const result=await page.evaluate(async()=>{
    const url='https://vod-cache-1.cdnflix.de/clips/test/public/fixture.mp4'
    const video=document.createElement('video')
    const controller=new AbortController()
    const signal=controller.signal
    let reads=0,errors=0
    const read=async()=>{reads++;return new Uint8Array(65537)}
    const fail=()=>{errors++}
    const start=address=>KinoTrailerStream.start({url:address,video,read,signal,fail})
    const refused=[url+'?token=x',url+'#x',url.replace('public','private'),
      url.replace('https','http'),url.replace('cdnflix.de','cdnflix.de.example.org')].every(value=>start(value)===null)
    start(url)
    for (let i=0;i<50 && !errors;i++) await new Promise(resolve=>setTimeout(resolve,25))
    controller.abort()
    return {refused,reads,errors,cancelled:start(url)===null}
  })
  assert.deepEqual(result,{refused:true,reads:1,errors:1,cancelled:true})
  assert.deepEqual(requests,[])
  await close()
})
