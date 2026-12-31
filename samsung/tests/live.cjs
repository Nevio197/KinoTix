'use strict'
// For two disposable, authorized QA accounts only. No account data is copied
// to the browser or written to disk. The browser uses random local identities.
const {randomUUID}=require('node:crypto')
const {readFileSync}=require('node:fs')
const {resolve,join}=require('node:path')
const {run}=require('./room-scenarios.cjs')

async function testLive(){
  const files=[process.env.KT_TEST_A,process.env.KT_TEST_B]
  if(process.env.KT_TEST_LIVE!=='1' || !files.every(Boolean)) {
    throw Error('Provide two disposable QA session files and enable live testing.')
  }
  const credentials=files.map(file=>JSON.parse(readFileSync(file,'utf8')))
  if(credentials.some(entry=>!entry.id || !/^[A-Za-z0-9._-]{64,8192}$/.test(entry.access)) ||
    credentials[0].id===credentials[1].id || credentials[0].access===credentials[1].access)throw Error('Two sessions required.')
  const config=JSON.parse(readFileSync(process.env.WIDGET_DIR ?
    join(resolve(process.env.WIDGET_DIR),'supabase.json') : resolve(__dirname,'../../app/supabase.json'),'utf8'))
  if(!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(config.url) ||
     !/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey))throw Error('Unexpected public configuration.')
  const request=async(actor,kind,p)=>{
    if(!['room','profile'].includes(kind))throw Error('Invalid RPC.')
    const began=Date.now()
    const response=await fetch(config.url+'/rest/v1/rpc/kinotix_'+kind,{
      method:'POST',redirect:'error',signal:AbortSignal.timeout(15000),
      headers:{'content-type':'application/json',apikey:config.publishableKey,Authorization:'Bearer '+credentials[actor].access},
      body:JSON.stringify({p})
    })
    if(response.status!==200)throw Error('RPC HTTP '+response.status)
    if(Date.now()-began>1800)console.log('Slow RPC',actor,kind,p.op,Date.now()-began,'ms')
    return response.json()
  }
  await run(request,credentials.map(()=>randomUUID()),process.argv[2]||'all')
}

testLive().catch(error=>{
  // Intentionally suppress stacks, request bodies and network diagnostics that
  // could contain a session file name, account address or invitation.
  console.error('Live check failed:',error.name, /^RPC HTTP \d+$/.test(error.message)?error.message:'Check QA sessions, connection and client state.')
  process.exitCode=1
})
