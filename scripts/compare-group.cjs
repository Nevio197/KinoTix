// Compare all decoders in a film night at once. Input contains only relative
// times, numeric player readings and the labels of the synthetic 24 fps video.
const fs=require('node:fs')
const path=require('node:path')
const assert=require('node:assert/strict')
const ms=sec=>Math.round(sec*1000)
const range=values=>Math.max(...values)-Math.min(...values)

function prepare(samples) {
  let prev,change
  const rows=samples.map(r=>{
    const time=r.ms+r.delta
    for (const x of [time,r.at,r.rev,r.rate]) assert(Number.isFinite(x))
    assert(r.pos===null || Number.isFinite(r.pos))
    for (const x of [r.lost,r.playing,r.paused]) assert.equal(typeof x,'boolean')
    if(r.pic!=null) assert(Number.isInteger(r.pic) && r.pic>=0 && r.pic<15840)
    if(!prev || r.rev!==prev.rev || r.lost!==prev.lost) change=Math.max(time,r.at)
    prev=r
    return {...r,time,settled:!r.lost && time>=change+1500}
  })
  return rows.sort((a,b)=>a.time-b.time)
}

function metric(rows,key){
  const values=rows.map(r=>r[key]).filter(Number.isFinite).sort((a,b)=>a-b)
  const n=values.length
  if(!n)return null
  const q=f=>ms(values[Math.ceil(n*f)-1])
  return {n,median:q(.5),p95:q(.95),max:q(1),overSecond:values.filter(v=>v>1).length}
}

function align(series,tolerance=80){
  assert(series.length>=2)
  const cursor=series.map(()=>0)
  const matches=[]
  // The host supplies the reference sample. Match each recording at most
  // once and never use a timestamp more than 80 ms away from that reference.
  for(const reference of series[0]){
    const group=[reference]
    for(let i=1;i<series.length;i++){
      const source=series[i]
      const distance=r=>Math.abs(r.time-reference.time)
      while(cursor[i]+1<source.length && distance(source[cursor[i]+1])<distance(source[cursor[i]]))cursor[i]++
      const row=source[cursor[i]]
      if(!row || distance(row)>tolerance)break
      group.push(row)
    }
    if(group.length!==series.length)continue
    for(let i=1;i<series.length;i++)cursor[i]++
    const last=Math.max(...group.map(r=>r.time))
    const spread=(pictures,corrected)=>{
      if(group.some(r=>(pictures?r.pic:r.pos)==null))return null
      return range(group.map(r=>{
        const pos=pictures?r.pic/24:r.pos
        return pos+(corrected && !r.paused ? (last-r.time)*r.rate/1000 : 0)
      }))
    }
    matches.push({time:reference.time,span:range(group.map(r=>r.time)),
      rev:reference.rev,playing:reference.playing,
      stable:group.every(r=>r.rev===reference.rev && r.playing===reference.playing && r.settled),
      clock:spread(false,true),rawClock:spread(false,false),picture:spread(true,true),rawPicture:spread(true,false)})
  }
  return matches
}

function phases(rows){
  const grouped=new Map()
  for(const row of rows){
    if(!grouped.has(row.rev))grouped.set(row.rev,[])
    grouped.get(row.rev).push(row)
  }
  return [...grouped].map(([rev,group])=>{
    const settled=group.filter(r=>r.stable)
    return {rev,playing:group[0].playing,n:group.length,
      from:Math.round(group[0].time),to:Math.round(group.at(-1).time),
      rawPicture:metric(group,'rawPicture'),stableClock:metric(settled,'clock'),
      stablePicture:metric(settled,'picture')}
  })
}

function assess(data,names,details=false){
  const series=names.map(k=>prepare(data[k]))
  const all=align(series),stable=all.filter(r=>r.stable)
  assert(all.length>0,'No common observation period')
  const gaps=all.slice(1).map((row,i)=>row.time-all[i].time)
  return {clients:names,counts:series.map(a=>[a.length,a.filter(v=>v.pic!=null).length]),
    observations:all.length,maxSpan:Math.ceil(Math.max(...all.map(x=>x.span))),
    maxGap:Math.ceil(Math.max(0,...gaps)),duration:Math.round(all.at(-1).time-all[0].time),
    raw:metric(all,'rawClock'),rawPicture:metric(all,'rawPicture'),
    stableClock:metric(stable,'clock'),stablePicture:metric(stable,'picture'),
    stableUnadjusted:metric(stable,'rawPicture'),playing:metric(stable.filter(r=>r.playing),'picture'),
    paused:metric(stable.filter(r=>!r.playing),'picture'),
    ...(details?{phases:phases(all)}:{})}
}

module.exports={prepare,align,assess}
if(require.main===module){
  const details=process.argv.includes('--phases')
  const [dir=path.join(__dirname,'../docs/qa/gruppe'),...args]=process.argv.slice(2).filter(s=>s!=='--phases')
  const names=args.length?args:['mac','windows','samsung','firetv','ios']
  const data={}
  for(const name of names){
    if(!/^[a-z]+$/.test(name))throw Error('Use platform names')
    data[name]=JSON.parse(fs.readFileSync(path.join(dir,name+'.json'),'utf8')).samples
  }
  const groups=args.length?[args]:[
    ['mac','windows','samsung','firetv'],['mac','windows','samsung','ios'],
    ['mac','windows','samsung'],['mac','windows']
  ]
  for(const subset of groups)console.log(JSON.stringify(assess(data,subset,details)))
}
