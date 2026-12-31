'use strict'
const {test}=require('node:test')
const assert=require('node:assert/strict')
const {randomUUID}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {join,resolve}=require('node:path')
const {createContext,runInContext}=require('node:vm')

// Keep the app's original account and transport code. Only TV-native storage,
// project configuration and the outermost worker exchange are test doubles.
function fixture(){
  const root=resolve(process.env.WIDGET_DIR || join(__dirname,'../widget'))
  const project='https://fixture.supabase.co'
  const owner={id:randomUUID(),email:'fixture@example.org'}
  const vault=new Map([['kinotix-samsung-account-v1-a',JSON.stringify({
    owner,origin:project,version:1,revision:1,refresh:randomUUID()
  })]])
  const logs=[],pending=[]
  const counters={workers:0,sessions:0,rooms:0}
  const options={blockProfile:false,denyOnce:false,redirect:false,blockRoom:false}
  const keymanager={
    getData:({name})=>vault.get(name),
    removeData:({name})=>vault.delete(name),
    saveData:(name,content,_,ok)=>{vault.set(name,content);ok()}
  }
  class Config {
    open(method,path){assert.equal(method,'GET');assert.equal(path,'supabase.json')}
    send(){
      this.responseText=JSON.stringify({url:project,publishableKey:'sb_'+'publishable_'+randomUUID()})
      this.status=200
      queueMicrotask(()=>this.onload())
    }
  }
  class Worker {
    constructor(name){
      assert.equal(name,'tizen-fetch.js')
      this.worker=++counters.workers
      queueMicrotask(()=>this.onmessage({data:{type:'kinotix-transport-ready'}}))
    }
    postMessage(message){
      const {pathname,origin}=new URL(message.url)
      const authorized=message.headers.includes('Authorization: Bearer ')
      const endpoint=pathname.split('/').pop()
      logs.push({endpoint,origin,authorized,method:message.method,worker:this.worker,
        op:message.body && JSON.parse(message.body)?.p?.op})
      const respond=(body,status=200,location='')=>queueMicrotask(()=>this.onmessage({data:{
        type:'kinotix-response',result:0,id:message.id,status,body:JSON.stringify(body),location
      }}))
      if(endpoint==='token'){
        counters.sessions++
        return respond({access_token:randomUUID(),refresh_token:randomUUID(),expires_in:3600})
      }
      if(endpoint==='user')return respond(owner)
      if(endpoint==='kinotix_profile' && options.blockProfile)return pending.push(()=>respond({ok:true}))
      if(endpoint==='kinotix_room'){
        counters.rooms++
        if(options.denyOnce && counters.rooms===1)return respond({},401)
        if(options.redirect)return respond({},307,'https://other.example.org/room')
        if(options.blockRoom)return pending.push(()=>respond({ok:true}))
        return respond({ok:true})
      }
      if(endpoint==='kinotix_sync')return respond([])
      return respond({})
    }
    terminate(){}
  }
  const window={tizen:{keymanager}}
  const context=createContext({window,Worker,XMLHttpRequest:Config,URL,TextEncoder,AbortSignal,
    setTimeout:(fn,delay)=>setTimeout(fn,delay).unref(),clearTimeout})
  for(const name of ['transport','account']){
    runInContext(readFileSync(join(root,name+'.js'),'utf8'),context,{filename:name+'.js'})
  }
  return {account:window.KinoAccount.create(),options,logs,pending,counters,project,vault}
}

test('Room RPC uses a separate worker while profile sync waits and refreshes an expired session',async()=>{
  const {account,options,logs,pending,counters,project}=fixture()
  const status=await account.start()
  assert.ok(status.connected)
  await account.exchange()
  options.blockProfile=true
  const profile=account.features('profile',{op:'sync'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(pending.length,1)
  const room=await account.features('room',{op:'state'})
  assert.ok(room.ok)
  pending.shift()()
  assert.ok((await profile).ok)
  const rpc=logs.filter(entry=>['kinotix_room','kinotix_profile'].includes(entry.endpoint))
  assert.equal(rpc.length,2)
  assert.notEqual(rpc[0].worker,rpc[1].worker)
  assert.deepEqual(rpc.map(entry=>entry.op),['sync','state'])
  assert.ok(rpc.every(entry=>entry.authorized && entry.method==='POST' && entry.origin===project))
  assert.equal(counters.sessions,1)
  await account.signOut()
})

test('Account RPC retries a 401 once, rejects redirects and ignores a late reply after sign-out',async()=>{
  const {account,options,logs,pending,counters,project,vault}=fixture()
  await account.start()
  options.denyOnce=true
  assert.ok((await account.features('room',{op:'state'})).ok)
  assert.equal(counters.sessions,2)
  assert.equal(counters.rooms,2)
  options.redirect=true
  await assert.rejects(account.features('room',{op:'state'}))
  assert.ok(logs.every(entry=>entry.origin===project))
  await assert.rejects(account.features('other',{op:'sync'}))
  options.redirect=false
  options.blockRoom=true
  const delayed=account.features('room',{op:'state'})
  await new Promise(resolve=>setImmediate(resolve))
  assert.equal(pending.length,1)
  await account.signOut()
  pending.shift()()
  await assert.rejects(delayed)
  await assert.rejects(account.features('room',{op:'state'}))
  assert.equal(vault.size,0)
})
