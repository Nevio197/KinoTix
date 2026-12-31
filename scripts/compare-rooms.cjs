// Compares independently collected HTMLVideoElement clocks. Both wall clocks are
// offset to server time using each client's round-trip measurement from the RPC.
const fs=require('node:fs')
const assert=require('node:assert/strict')
const pictures=process.argv.includes('--pictures')
// The long runs sample each client every ~255 ms. Two sampling schedules
// can drift out of the 80 ms window even while playback stays in sync.
// Keep the original metric, optionally compare the nearest half-period too.
const maxSeparationMs=process.argv.includes('--wide')?140:80
const read=file=>{
  const {platform,samples}=JSON.parse(fs.readFileSync(file,'utf8'))
  if(pictures) assert(samples.filter(s=>Number.isInteger(s.pic)).length>=.95*samples.length,
    'No reliable labels from a 24 fps test pattern')
  let anchor,previous
  const rows=samples.map(v=>{
    const time=v.ms+v.delta
    if(!previous || previous.rev!==v.rev || previous.lost!==v.lost) anchor=Math.max(time,v.at)
    previous=v
    return {...v,time,since:time-anchor,pos:pictures?(Number.isInteger(v.pic)?v.pic/24:null):v.pos}
  })
  return {platform,rows}
}
const [a,b]=process.argv.slice(2,4).map(read)
const pairs=[]
let cursor=0
for(const x of a.rows){
  while(cursor+1<b.rows.length && Math.abs(x.time-b.rows[cursor+1].time)<Math.abs(x.time-b.rows[cursor].time)) cursor++
  const y=b.rows[cursor]
  if(!y || Math.abs(x.time-y.time)>maxSeparationMs)continue
  if (x.pos===null || y.pos===null) continue
  const diff=x.time-y.time
  const raw=Math.abs(x.pos-y.pos)
  const projected=Math.abs(x.pos-y.pos-(diff>0?(y.paused?0:y.rate):(x.paused?0:x.rate))*diff/1000)
  const loss=x.lost || y.lost
  const stable=!loss && x.rev===y.rev && x.since>=1500 && y.since>=1500
  pairs.push({rev:x.rev,time:x.time,stable,loss,raw,projected,delay:Math.abs(diff),playing:x.playing})
  cursor++
}
const stats=(rows,key='projected')=>{
  if(!rows.length)return null
  const values=rows.map(r=>r[key]).sort((a,b)=>a-b)
  const q=f=>+values[Math.max(0,Math.ceil(values.length*f)-1)].toFixed(4)
  return {n:values.length,median:q(.5),p95:q(.95),max:q(1)}
}
const settled=pairs.filter(r=>r.stable)
const gapRows=pairs.filter(r=>r.loss)
const restored=pairs.filter(r=>r.time>gapRows.at(-1)?.time)
const resumed=restored.filter(r=>r.stable)
const span=rows=>+((rows.at(-1).time-rows[0].time)/1000).toFixed(3)
function longestGap(rows){
  let max=0
  for(let i=1;i<rows.length;i++)max=Math.max(max,rows[i].time-rows[i-1].time)
  return +(max/1000).toFixed(3)
}
const report={
  maxSeparationMs,
  clients:[a,b].map(({platform,rows})=>({platform,samples:rows.length,frames:rows.at(-1).frames})),
  ...(pictures && {measurement:'decoded picture labels at 24 fps',
    unreadable:[a,b].map(({rows})=>rows.filter(r=>r.pos===null).length)}),
  all:stats(pairs,'raw'),duringOutage:stats(gapRows,'raw'),
  onlineIncludingJumps:stats(pairs.filter(r=>!r.loss),'raw'),
  matchedMs:stats(settled,'delay'),settled:stats(settled),rawSettled:stats(settled,'raw'),
  playing:stats(settled.filter(r=>r.playing)),paused:stats(settled.filter(r=>!r.playing)),
  afterRecovery:stats(resumed),
  ...(restored.length && {recoverySpanSeconds:span(restored)}),
  ...(resumed.length && {stableRecoverySpanSeconds:span(resumed),maxStableRecoveryGapSeconds:longestGap(resumed)}),
  revisions:[...new Set(pairs.map(r=>r.rev))].map(rev=>({rev,stats:stats(settled.filter(r=>r.rev===rev))}))
}
console.log(JSON.stringify(report,null,2))
assert(settled.length>=30 && report.playing && report.paused && report.afterRecovery,'Missing phases')
assert(report.settled.max<=1,'Steady-state target missed')
