'use strict'

// Feed a real WebM stream to Chromium in two pieces. Only the first player
// uses the controlled source so a subsequent restart can use normal ranges.
const {movie}=require('./harness.cjs')
const assert=require('node:assert/strict')

async function interruptMovie({page}){
  await page.evaluate(bytes=>{
    const descriptor=Object.getOwnPropertyDescriptor(HTMLMediaElement.prototype,'src')
    const log=window.stallProbe={events:[]}
    Object.defineProperty(HTMLMediaElement.prototype,'src',{...descriptor,set(value){
      if(!value.endsWith('/main-0.webm'))return descriptor.set.call(this,value)
      Object.defineProperty(HTMLMediaElement.prototype,'src',descriptor)
      for(const name of ['waiting','seeking','seeked','canplay','playing','pause','error']){
        this.addEventListener(name,()=>{
          const row={name,stamp:Date.now(),position:this.currentTime,state:this.readyState,seeking:this.seeking}
          log.events.push(row)
          if(name==='waiting' && row.position>.5 && !row.seeking && row.state<3) log.first??=row
        })
      }
      const media=new MediaSource()
      media.addEventListener('sourceopen',()=>{
        const data=Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))
        const source=media.addSourceBuffer('video/webm; codecs="vp8"')
        media.duration=45
        const split=Math.floor(data.length*.062)
        source.appendBuffer(data.slice(0,split))
        log.release=()=>{
          log.resumed=Date.now()
          source.appendBuffer(data.slice(split))
        }
      },{once:true})
      descriptor.set.call(this,URL.createObjectURL(media))
    }})
  },movie(45,0).toString('base64'))
}

async function starved({page}){
  await page.waitForFunction(()=>window.stallProbe?.first,null,{timeout:15000})
  return page.evaluate(()=>stallProbe.first)
}

async function assertStationary({page}){
  const check=await page.evaluate(()=>{
    const video=document.querySelector('.player video')
    return {start:stallProbe.first.position,now:video.currentTime,state:video.readyState,
      seeks:stallProbe.events.slice(stallProbe.events.indexOf(stallProbe.first)).filter(e=>e.name==='seeking').length}
  })
  assert.equal(check.seeks,0)
  assert.ok(Math.abs(check.start-check.now)<.08)
  assert.ok(check.state<3)
}

async function resumeMovie({page}){
  await page.evaluate(()=>stallProbe.release())
}

module.exports={interruptMovie,starved,assertStationary,resumeMovie}
