const {discovery}=require('./discovery.cjs')
const {parseTrailerPage}=require('./kino-core.js')

// This service accepts a title identity only. A catalog URL, player URL or
// arbitrary og:video must never become a source for an automatic preview.
function trailerInfo(row) {
  if(row?.identityConflict) return null
  const identity={title:String(row?.title||'').slice(0,180),year:row?.year,imdb:row?.imdb,isSeries:!!row?.isSeries}
  const item=discovery.enrich(identity)
  const direct=discovery.trailer(identity)
  return direct || item.trailerPage ? {direct,page:item.trailerPage,imdb:item.imdb} : null
}
async function readBounded(response,limit) {
  if (!response.ok || Number(response.headers.get('content-length'))>limit) {
    await response.body?.cancel()
    return null
  }
  const chunks=[]
  let count=0
  for await(const chunk of response.body) {
    if((count+=chunk.byteLength)>limit) return null
    chunks.push(chunk)
  }
  return Buffer.concat(chunks,count)
}
function previews(fetcher=fetch) {
  let active
  function close(token) {
    if(active && (token==null || token===active.token)) {
      active.abort.abort()
      active=null
    }
  }
  async function open(row,token) {
    close()
    const item=trailerInfo(row)
    if (!item || !Number.isSafeInteger(token)) return null
    const ctx=active={token,abort:new AbortController(),budget:96*1024*1024}
    try {
      let trailer=item.direct
      if (item.page) {
        const r=await fetcher(item.page.url,{redirect:'error',signal:AbortSignal.any([ctx.abort.signal,AbortSignal.timeout(6500)])})
        const body=await readBounded(r,1024*1024)
        trailer=parseTrailerPage(item.page,body?.toString('utf8')) || trailer
      }
      if(!trailer || ctx!==active) return null
      ctx.trailer=trailer
      return trailer
    } catch { return null }
  }
  async function range({token,first,last}) {
    const ctx=active
    const size=last-first+1
    if (!ctx?.trailer || token!==ctx.token || ctx.busy || ctx.trailer.source!=='VIDEOBUSTER' ||
      !Number.isSafeInteger(first) || !Number.isSafeInteger(last) || first<0 || last>=96*1024*1024 ||
      size<1 || size>512*1024 || size>ctx.budget) return null
    ctx.budget-=size
    ctx.busy=true
    try {
      const r=await fetcher(ctx.trailer.url,{redirect:'error',headers:{Range:'bytes='+first+'-'+last,'Accept-Encoding':'identity'},
        signal:AbortSignal.any([ctx.abort.signal,AbortSignal.timeout(20000)])})
      const range=r.headers.get('content-range')?.match(/^bytes (\d+)-(\d+)\/(\d+)$/)
      if (r.status!==206 || !range || +range[1]!==first || +range[2]>last || +range[3]>96*1024*1024) {
        await r.body?.cancel()
        return null
      }
      const data=await readBounded(r,size)
      if (data && ctx===active && data.length===+range[2]-first+1) return Uint8Array.from(data)
    } catch {} finally { ctx.busy=false }
    return null
  }
  return {open,close,range}
}

// Sample the cover as displayed, including images without CORS. Restrict the
// capture to the rendered poster in this app. Return two colors, never pixels.
// No external requests, additional image decoding or disk cache are needed.
function palette(bgra) {
  const bins=new Map()
  for(let i=0;i+3<bgra.length;i+=4) {
    const b=bgra[i],g=bgra[i+1],r=bgra[i+2],y=.2126*r+.7152*g+.0722*b
    if (bgra[i+3]<200 || y<20 || y>236) continue
    const key=(r>>5)*64+(g>>5)*8+(b>>5)
    const bin=bins.get(key) || {n:0,weight:0,r:0,g:0,b:0}
    bin.n++;bin.r+=r;bin.g+=g;bin.b+=b
    bin.weight+=.18+(Math.max(r,g,b)-Math.min(r,g,b))/90
    bins.set(key,bin)
  }
  const best=[...bins.values()].sort((a,b)=>b.weight-a.weight)[0]
  if (!best) return null
  const colors=[best.r,best.g,best.b].map(v=>v/best.n)
  const rgb=(base,slope)=>'rgb('+colors.map(v=>Math.round(base+v*slope)).join(',')+')'
  return {surface:rgb(13,.21),accent:rgb(179,.29)}
}
const readCover=`(()=>{
  const el=document.querySelector('#main .hero-detail.has-art img.hero-poster')
  if(!el?.naturalWidth || document.querySelector('dialog[open]')) return null
  const r=el.getBoundingClientRect()
  if(r.width<50 || r.height<70 || r.width>330 || r.height>510 || r.y<0 || r.x<0) return null
  const x=Math.round(r.x+r.width*.1), y=Math.round(r.y+r.height*.1)
  const width=Math.min(Math.round(r.width*.8),window.innerWidth-x-1)
  const height=Math.min(Math.round(r.height*.8),window.innerHeight-y-1)
  if (height<40 || width<40 || ![0,.5,1].every(i=>[0,.5,1].every(j=>document.elementFromPoint(x+i*width,y+j*height)===el))) return null
  return {url:el.src,x,y,width,height}
})()`
function coverColors() {
  const colors=new Map()
  return async contents=>{
    try {
      const rect=await contents.executeJavaScript(readCover)
      if(!rect) return null
      const {url,...area}=rect
      if(colors.has(url)) return colors.get(url)
      const image=await contents.capturePage(area,{stayAwake:true})
      if(image.isEmpty() || JSON.stringify(rect)!==JSON.stringify(await contents.executeJavaScript(readCover))) return null
      const pair=palette(image.resize({width:32,height:32}).toBitmap())
      if(pair) {
        if(colors.size>=192) colors.delete(colors.keys().next().value)
        colors.set(url,pair)
      }
      return pair
    } catch {return null}
  }
}
module.exports={previews,trailerInfo,readBounded,coverColors,palette}
