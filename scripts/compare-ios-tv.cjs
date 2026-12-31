// The iOS simulator and the widget run on the same host clock. Use unadjusted
// player readings and also count independent pairs. All input times are relative.
const assert=require('node:assert/strict')
const summary=values=>{
  if (!values.length) return null
  const sorted=[...values].sort((a,b)=>a-b)
  const n=sorted.length
  return {n,median:Math.round((sorted[(n-1)>>1]+sorted[n>>1])/2),
    p95:Math.round(sorted[Math.ceil(.95*n)-1]),maximum:Math.round(sorted.at(-1)),
    overSecond:sorted.filter(x=>x>1000).length}
}
for(const name of ['01-basic','02-basic','02-hls','03-hls','04-hls']){
  const {ios,tv}=require('../docs/qa/ios-tv/'+name+'.json')
  const phone=ios.filter(r=>r.ms>=0)
  const screen=tv.filter(r=>r.ms>=0 && r.ms<=phone.at(-1).ms)
  const pairs=[],seen=new Set()
  const film=name.endsWith('basic')
  for(const sample of screen){
    const time=sample.ms
    const offset=r=>Math.abs(time-r.ms)
    const other=phone.reduce((a,b)=>offset(a)<offset(b)?a:b)
    if(offset(other)>65) continue
    const between=(a,b)=>time>=a && time<b
    const play=film?(between(1000,3800)||between(14000,18750)):
      (between(1000,5500)||between(16000,24750))
    const pause=film?(between(5500,6900)||between(8500,9800)):
      name==='02-hls'?between(9500,10500):between(8000,9000)
    pairs.push({delta:Math.abs(sample.pos-other.pos)*1000,play,pause,offset:offset(other),
      active:sample.active && other.active,unique:!seen.has(other),same:sample.rev===other.rev})
    seen.add(other)
  }
  const stats=p=>summary(pairs.filter(p).map(v=>v.delta))
  const result={samples:screen.length,all:stats(()=>true),play:stats(p=>p.play),
    paused:stats(p=>p.pause),transitions:stats(p=>!p.play&&!p.pause),
    activeDistinct:stats(p=>p.play && p.unique && p.active && p.same),
    maxInterval:Math.ceil(Math.max(...pairs.map(p=>p.offset)))}
  if(name==='04-hls'){
    const pausedFrame=list=>list.filter(r=>r.ms<9000 && Number.isFinite(r.frame)).at(-1)
    const a=pausedFrame(ios),b=pausedFrame(tv)
    // AVPlayerItemVideoOutput emits no new sample while stalled. Its last
    // available frame may predate the pause notification from the server.
    for (const list of [ios,tv]) {
      const gap=list.filter(r=>r.ms>=8000 && r.ms<9000)
      assert(gap.length>=10 && gap.every(r=>r.pause && !r.playing && !r.active))
    }
    const decoded=ios.map(r=>r.frame).filter(Number.isFinite)
    assert(decoded.every((x,j)=>!j || x>=decoded[j-1]))
    result.frameOffsetMs=Math.round(Math.abs(a.frame-b.frame)*1000)
    result.repeatedOnTVMs=Math.round((Math.max(...tv.filter(r=>r.ms<9000).map(r=>r.frame||0))-b.frame)*1000)
  }
  console.log(name,JSON.stringify(result))
  assert(result.play.n>=75 && result.maxInterval<=65 && result.play.maximum<=1000)
}
