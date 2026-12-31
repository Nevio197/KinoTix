const test=require('node:test')
const assert=require('node:assert/strict')
const fs=require('node:fs')
const os=require('node:os')
const path=require('node:path')
const vm=require('node:vm')
const {openLibrary}=require('../app/library.cjs')
const {createFeatures}=require('../app/profile-features.cjs')
const {home}=require('../app/kino-core.js')

test('Switching off Wrapped saves the active interval locally and uploads it only after re-enabling',async t=>{
  const folder=fs.mkdtempSync(path.join(os.tmpdir(),'kinotix-optout-'))
  t.after(()=>fs.rmSync(folder,{recursive:true,force:true}))
  const calls=[]
  const cloud={experience:async(kind,p)=>{
    assert.equal(kind,'profile')
    calls.push(structuredClone(p))
    return {ok:true,events:p.events || [],cursor:p.since+1,more:false}
  }}
  const start=new Date(2026,11,31,23,59,30).getTime()
  function open() {
    const library=openLibrary(folder)
    const features=createFeatures({folder,library,cloud:()=>cloud,now:()=>start+120000})
    t.after(()=>features.stop())
    return {features,info:{profile:library.profile(),title:{title:'Ein kurzer Film',year:2026},
      episode:{season:1,episode:1},resumed:true}}
  }
  const {features,info}=open()
  const sample=i=>features.sample(info,{readyState:4,time:i},start+i*1000)
  for(let i=0;i<=59;i++) sample(i)
  features.preferences({stats:false})
  for(let i=60;i<=100;i++) sample(i)
  await features.sync()
  assert.equal(calls[0].stats,false)
  assert(!calls[0].events)
  features.stop()
  const next=open().features
  assert.equal(next.summary().stats,false)
  await next.sync()
  assert(!calls[1].events)
  next.preferences({stats:true})
  await next.sync()
  assert.equal(calls[2].events.length,1)
  assert.equal(calls[2].events[0].seconds,59)
  await next.sync()
  assert(!calls[3].events)
  assert.equal(next.wrapped(2026).seconds,30)
  assert.equal(next.wrapped(2027).seconds,29)
})

function renderer() {
  let page={},receive,count=0
  const settings=new EventTarget()
  settings.open=true
  const scope={status:fn=>{receive=fn},settings,document:new EventTarget(),window:new EventTarget(),
    main:{querySelector:selector=>selector==='.home-tools'?page:null},active:false,showHome:()=>{count++}}
  const source=fs.readFileSync(path.join(__dirname,'../app/experience.js'),'utf8')
  vm.runInNewContext(source+'\nsetupExperience()',scope)
  return {
    update:hidden=>receive({type:'preferences',value:{home:home({hidden})}}),
    close(){settings.open=false;settings.dispatchEvent(new Event('close'))},
    replace(){page={}},play(){scope.active=true},count:()=>count,
  }
}
test('Changes received during settings coalesce and refresh the current home once after close',()=>{
  const page=renderer()
  page.update(['taste'])
  page.update(['new'])
  assert.equal(page.count(),0)
  page.close()
  page.update(['new'])
  page.close()
  assert.equal(page.count(),1)
  page.update([])
  assert.equal(page.count(),2)
})
test('A pending home refresh cannot interrupt playback or replace a new profile page',()=>{
  for(const action of ['replace','play']) {
    const page=renderer()
    page.update(['taste'])
    page[action]()
    page.close()
    assert.equal(page.count(),0)
  }
})
