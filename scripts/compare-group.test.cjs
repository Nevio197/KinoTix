const test=require('node:test')
const assert=require('node:assert/strict')
const {assess,prepare,align}=require('./compare-group.cjs')

function samples(shift=0,delta=0){
  return Array.from({length:50},(_,i)=>({ms:i*100+shift-delta,delta,pos:(i*100+shift)/1000,
    pic:Math.floor((i*100+shift)*.024),at:0,rev:1,playing:true,lost:false,paused:false,rate:1}))
}
test('Four equally paced decoders on different clocks project to the same position',()=>{
  const data={a:samples(),b:samples(10,350),c:samples(30,-105),d:samples(40,115)}
  const stats=assess(data,Object.keys(data))
  assert.equal(stats.observations,50)
  assert.equal(stats.maxSpan,40)
  assert.equal(stats.stableClock.n,35)
  assert.equal(stats.stableClock.max,0)
  assert.equal(stats.raw.max,40)
  assert(stats.stablePicture.max<=42)
})
test('No duplicated readings or made-up picture labels, and a stalled clock remains in the result',()=>{
  const b=samples().filter((_,i)=>!(i%2))
  b.at(-1).pic=null
  b.at(-1).pos-=1.4
  const stats=assess({a:samples(),b},['a','b'])
  assert.equal(stats.observations,b.length)
  assert.equal(stats.rawPicture.n,b.length-1)
  assert.equal(stats.stableClock.max,1400)
  assert.equal(stats.stableClock.overSecond,1)
})
test('A new server revision or a restored connection must settle independently on all devices',()=>{
  const a=samples(),b=samples(),c=samples()
  for (const r of a.slice(26)) r.rev=2
  for (const r of b.slice(28)) r.rev=2
  for (const r of c.slice(28)) r.rev=2
  b[30].lost=true
  const matches=align([a,b,c].map(prepare))
  assert(!matches[27].stable && !matches[45].stable)
  assert(matches[25].stable && matches[46].stable)
  const report=assess({a,b,c},['a','b','c'],true)
  assert.deepEqual(report.phases.map(p=>[p.rev,p.n,p.stablePicture.n]),[[1,26,11],[2,24,4]])
  assert.equal(report.stablePicture.n,report.phases.reduce((count,p)=>count+p.stablePicture.n,0))
})

test('A seek across two sampling times is visible without inflating the settled spread',()=>{
  const a=samples(),b=samples(),c=samples(60)
  for(const sample of [a,b,c]){
    for(const s of sample.slice(sample===a?20:25)){
      s.rev=2
      s.pos+=31
      s.pic+=744
    }
  }
  const result=assess({a,b,c},['a','b','c'],true)
  assert.equal(result.rawPicture.overSecond,5)
  assert.equal(result.phases[1].rawPicture.overSecond,5)
  assert.equal(result.stablePicture.overSecond,0)
  assert.equal(result.stableClock.max,0)
})
