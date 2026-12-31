'use strict'

const {launch,setup,movie,fixture} = require('./harness.cjs')
const {interruptMovie,starved,assertStationary,resumeMovie}=require('./buffer-harness.cjs')
const {generate,serve}=require('./room-mp4.cjs')
const assert = require('node:assert/strict')
const sleep = ms => new Promise(done=>setTimeout(done,ms))
const enabled = (env, key) => env.page.waitForFunction(id => {
  const node = document.querySelector('[data-focus="' + id + '"]')
  return node && !node.disabled && node.getClientRects().length>0
},key,{timeout:11000})
const visible = (env, text) => env.page.waitForFunction(text=>document.body.innerText.includes(text), text)
const time = env => env.page.locator('.player video').evaluate(video=>video.currentTime)
async function action(env, name) {
  if (await env.page.locator('.player-controls[hidden]').count() && !await env.key(name).isVisible()) {
    await env.page.keyboard.press('ArrowUp')
  }
  await enabled(env, name)
  await env.tap(name)
}
const watch = env => env.page.waitForFunction(()=> {
  const video=document.querySelector('.player video')
  return video && video.currentTime>.35 && !video.paused
},null,{timeout:12500})
const paused = env=>env.page.waitForFunction(()=>document.querySelector('.player video')?.paused)
const start = async (env,index=0) => {
  await env.card(index).click()
  await action(env, 'together')
  await env.key('room-ready').waitFor()
}
const code = async env => (await env.page.locator('.party-invite strong').textContent()).replaceAll(' ','')
const join = async (host,guest) => {
  const token = await code(host)
  assert.equal(token.length,12)
  await guest.tap('nav-together')
  await guest.key('room-code').fill('kinotix://join/'+token)
  await guest.tap('room-join')
}

async function run(transport, actors, selection = 'all') {
  movie(45,0)
  movie(56,0)
  const result = []
  const browser = await launch()
  const record = (...facts)=>{result.push(facts.join(' ')); console.log(...facts)}
  async function scenario(name, options, callback) {
    if (selection!=='all' && selection!==name) return
    const interrupted = new Set()
    const contexts = [], latest = new Map()
    let signal
    try {
      for (let actor=0;actor<2;actor++) {
        const calls=[]
        const env = await setup(browser, {
          actor:actors[actor],width:actor?1280:1920,height:actor?720:1080,
          settings:{autoTrailer:false},...(options[actor]||{}),
          transport:async (type,p)=>{
            if(interrupted.has(actor)) throw Error('offline')
            const sentAt = Date.now()
            const reply = await transport(actor,type,p)
            if(type==='room' && reply.room) {
              latest.set(actor,reply)
              calls.push({op:p.op,rejoin:p.rejoin,ready:p.ready,...(p.op==='buffer'?{
                sentAt,receivedAt:Date.now(),buffering:p.buffering,sample:p.position,revision:p.rev,anchor:reply.position
              }:{})})
            }
            return reply
          }
        })
        contexts.push({...env,calls})
      }
      await callback(contexts[0],contexts[1],interrupted,latest)
      record('PASS',name)
    } catch(error) {
      signal=error
      for (const [index,env] of contexts.entries()) {
        const info = await env.page.evaluate(()=>({
          focus:document.activeElement?.dataset.focus?.split(':')[0],
          mode:document.querySelector('.room-overlay')?.hidden,
          state:document.querySelector('.party-info')?.textContent,
          video:document.querySelector('.player video')?.readyState,
          controls:[...document.querySelectorAll('[data-focus^="room-"]')].filter(n=>n.getClientRects().length).map(n=>[n.dataset.focus,n.disabled]),
        })).catch(()=>null)
        console.error('Scenario',name,'client',index,JSON.stringify(info),'browser errors',env.failures.length)
      }
    } finally {
      for (const [actor,env] of contexts.entries()) {
        await env.close()
        const room=latest.get(actor)?.room
        if (room) await transport(actor,'room',{op:'leave',room}).catch(()=>{})
      }
      if (signal) throw signal
    }
  }
  try {
    await scenario('profile',[],async(a,b,offline)=>{
      const original=await transport(0,'profile',{op:'sync',since:0})
      assert.equal(original.ok,true)
      const cursor=original.cursor
      offline.add(0)
      await a.tap('edit-home')
      if (await a.key('show-lists').getAttribute('aria-pressed')==='true') await a.tap('show-lists')
      await a.tap('apply-layout')
      await a.card(0).click()
      await a.tap('play')
      await watch(a)
      await sleep(2250)
      await a.tap('pause')
      await a.page.keyboard.press('Escape')
      await a.tap('nav-home')
      await a.tap('wrapped')
      await enabled(a,'review-slide')
      await sleep(1700)
      const stillOffline=await transport(0,'profile',{op:'sync',since:cursor})
      assert.equal(stillOffline.events.length,0)
      offline.delete(0)
      await a.page.reload()
      await a.tap('trip')
      await a.tap('trip-build')
      await enabled(a,'trip-save')
      await a.tap('trip-save')
      await visible(a,'Im Hauptprofil gespeichert')
      const synced=await transport(0,'profile',{op:'sync',since:cursor})
      assert.equal(synced.ok,true)
      assert.ok(synced.home.hidden.includes('lists'))
      assert.equal(synced.trip.minutes,360)
      assert.equal(synced.trip.bytes,15000000000)
      assert.ok(synced.trip.items.length>0)
      assert.doesNotMatch(JSON.stringify(synced.trip),/https?:|catalog:|example|Welle|Inseln/i)
      assert.equal(synced.events.length,1)
      assert.ok(synced.events[0].seconds>=1 && synced.events[0].seconds<4)
      const replay=await transport(0,'profile',{op:'sync',since:synced.cursor,events:synced.events})
      assert.equal(replay.ok,true)
      assert.equal(replay.events.length,0)
      const other=await transport(1,'profile',{op:'sync',since:0})
      assert.ok(!other.events.some(row=>row.id===synced.events[0].id))
      await a.tap('nav-home')
      await a.tap('edit-home')
      await a.tap('reset-layout')
      await a.tap('apply-layout')
      await sleep(1700)
      const normal=await transport(0,'profile',{op:'sync',since:synced.cursor})
      assert.deepEqual(normal.home.hidden,[])
      record('Profile confirms one offline interval, duplicate ignored, separate accounts,',synced.trip.items.length,'travel items')
    })
    await scenario('watch',[],async(a,b,offline,latest)=>{
      await start(a)
      assert.equal((await transport(1,'room',{op:'state',room:latest.get(0).room})).error,'denied')
      await action(a,'room-ready')
      await join(a,b)
      await action(b,'room-ready')
      await action(a,'room-start')
      await Promise.all([watch(a),watch(b)])
      const samples=[]
      for(let i=0;i<12;i++){
        await sleep(200)
        const [x,y]=await Promise.all([time(a),time(b)])
        samples.push(Math.abs(x-y))
      }
      const max = Math.max(...samples), mean=samples.reduce((a,b)=>a+b,0)/samples.length
      record('Playback after countdown',samples.length,'samples, max',max.toFixed(3),'s, mean',mean.toFixed(3),'s')
      assert.ok(max < 1)
      await action(b,'pause')
      await Promise.all([paused(a),paused(b)])
      const from = await time(a)
      await action(a,'ahead')
      await b.page.waitForFunction(t=>document.querySelector('.player video').currentTime>t+9,from)
      assert.ok(Math.abs((await time(a))-(await time(b))) < .45)
      await action(a,'pause')
      await Promise.all([watch(a),watch(b)])
      await action(a,'room-menu')
      await action(a,'room-lock')
      await visible(b,'Nur die gastgebende Person steuert')
      await action(b,'pause')
      assert.equal(await b.page.locator('.player video').evaluate(v=>v.paused),false)
      await action(b,'room-close')
      await action(a,'room-lock')
      await action(a,'room-close')
      offline.add(1)
      await b.page.waitForFunction(()=>document.querySelector('.player video')?.paused,null,{timeout:9500})
      offline.delete(1)
      await watch(b)
      await sleep(900)
      const drift=Math.abs((await time(a))-(await time(b)))
      record('After reconnect',drift.toFixed(3),'s')
      assert.ok(drift<1)
      await b.page.reload()
      await b.tap('nav-together')
      await action(b,'room-resume')
      await watch(b)
      await sleep(1000)
      assert.ok(Math.abs((await time(a))-(await time(b)))<1)
      await action(a,'room-menu')
      await action(a,'room-leave')
      await action(b,'room-menu')
      await enabled(b,'room-lock')
      await action(b,'room-leave')
    })
    await scenario('rejoin',[],async(a,b,offline,latest)=>{
      const membership=()=>latest.get(1)?.members.find(person=>person.me)
      const checked=async()=>{
        await enabled(b,'room-ready')
        await visible(b,'Bitte bestätige deine Bereitschaft erneut.')
        assert.equal(membership().ready,false)
        assert.equal(membership().reason,'recheck')
        await a.page.waitForFunction(()=>document.querySelector('[data-focus="room-start"]')?.disabled)
        await paused(b)
      }
      const approve=async()=>{
        await action(b,'room-ready')
        await enabled(a,'room-start')
        assert.equal(membership().ready,true)
      }
      await start(a)
      await action(a,'room-ready')
      await join(a,b)
      await approve()
      await b.page.reload()
      await b.tap('nav-together')
      await action(b,'room-resume')
      await checked()
      await sleep(1600)
      assert.equal(b.calls.filter(p=>p.rejoin===true).length,1)
      assert.equal(b.calls.filter(p=>p.op==='ready' && p.ready).length,1)
      assert.equal(b.calls.at(-1).op,'state')
      assert.equal(b.calls.at(-1).rejoin,undefined)
      await approve()
      await b.page.reload()
      await join(a,b)
      await checked()
      assert.equal(b.calls.filter(p=>p.op==='ready' && p.ready).length,2)
      await approve()
      const loads=b.requests.filter(file=>file==='main-0.webm').length
      offline.add(1)
      await sleep(16500)
      offline.delete(1)
      await checked()
      assert.ok(b.requests.filter(file=>file==='main-0.webm').length>loads)
      assert.equal(b.calls.filter(p=>p.op==='ready' && p.ready).length,3)
      assert.equal(b.calls.filter(p=>p.rejoin!==undefined).length,1)
      await approve()
      // The room ID survives a restart. A source may have disappeared while
      // this TV was away. It must not advertise its previous confirmation.
      await b.page.reload()
      await b.page.evaluate(()=>{KinoProvider.playableDetail=async()=>{throw Error('missing')}})
      await b.tap('nav-together')
      await action(b,'room-resume')
      await visible(a,'Quelle fehlt')
      assert.equal(membership().ready,false)
      assert.equal(membership().reason,'missing')
      assert.equal(b.calls.filter(p=>p.op==='ready' && p.ready).length,4)
      assert.equal(b.calls.filter(p=>p.rejoin===true).length,2)
      assert.equal(await a.key('room-start').isDisabled(),true)
    })
    await scenario('episode',[],async(a,b)=>{
      await start(a,3)
      await action(a,'room-ready')
      await join(a,b)
      await action(b,'room-ready')
      await action(a,'room-start')
      await Promise.all([watch(a),watch(b)])
      await action(b,'next-episode')
      await Promise.all([visible(a,'S1 F2'),visible(b,'S1 F2')])
      await action(a,'room-ready')
      await action(b,'room-ready')
      await action(a,'room-start')
      await Promise.all([watch(a),watch(b)])
      await action(a,'pause')
      await paused(b)
    })
    await scenario('buffer',[],async(a,b,_,latest)=>{
      await interruptMovie(b)
      await start(a)
      await action(a,'room-ready')
      await join(a,b)
      await action(b,'room-ready')
      await action(a,'room-start')
      await Promise.all([watch(a),watch(b)])
      const first=await starved(b)
      await paused(a)
      // The safety pause can precede the authoritative server notification
      // on a slow network. Wait for the room's explicit buffering state.
      await visible(a,'Eine Quelle lädt. Der Raum wartet')
      assert.ok(latest.get(0).members.some(member=>member.buffering))
      await assertStationary(b)
      const pause=b.calls.find(row=>row.op==='buffer'&&row.buffering)
      assert.ok(Number.isInteger(pause?.revision)&&Math.abs(pause.sample-first.position)<.08)
      const elapsed=pause.sentAt-first.stamp
      const offset=Math.abs(pause.anchor-pause.sample)
      record('Stall after',elapsed,'ms, RPC',pause.receivedAt-pause.sentAt,'ms, anchor difference',offset.toFixed(3),'s')
      assert.ok(elapsed>=500)
      if(process.env.KT_TEST_STALL_ANCHOR==='1')assert.ok(offset<.08)
      await resumeMovie(b)
      await Promise.all([watch(a),watch(b)])
      await sleep(1400)
      const difference=Math.abs((await time(a))-(await time(b)))
      assert.ok(b.calls.some(row=>row.op==='buffer'&&!row.buffering&&row.sample===undefined))
      record('After buffering',difference.toFixed(3),'s')
      assert.ok(difference<1)
      await action(b,'room-menu')
      await action(b,'room-leave')
      await enabled(b,'room-match')
      await sleep(1800)
      await action(a,'room-menu')
      await join(a,b)
      await action(b,'room-ready')
      await watch(b)
      await sleep(1100)
      const gap=Math.abs((await time(a))-(await time(b)))
      record('Fresh join during playback',gap.toFixed(3),'s')
      assert.ok(gap<1)
      await action(a,'room-close')
      await Promise.all([action(a,'pause'),action(b,'pause')])
      await Promise.all([paused(a),paused(b)])
      await sleep(1200)
      assert.equal(latest.get(0).rev,latest.get(1).rev)
    })
    await scenario('version',[{}, {duration:56}], async(a,b)=>{
      await start(a)
      await action(a,'room-ready')
      await join(a,b)
      await action(b,'room-ready')
      await visible(b,'Die Laufzeit oder Fassung passt nicht zum Raum.')
      await visible(a,'Andere Fassung')
      assert.equal(await a.key('room-start').isDisabled(),true)
      assert.equal(await time(b),0)
    })
    let guestCut='Director’s Cut'
    const listing=html=>html().replace('<a href','<a data-edition="Kinofassung" href')
    await scenario('edition',[
      {catalogPage:(_url,html)=>listing(html)},
      {catalogPage:(_url,html)=>listing(html).replace('<button data-source','<button data-edition="'+guestCut+'" data-source')}
    ], async(a,b)=>{
      // Same card and duration. Only the guest's selected video names a
      // different cut. Then correct that video and explicitly verify again.
      await start(a)
      await action(a,'room-ready')
      await join(a,b)
      await action(b,'room-ready')
      await visible(b,'Die Laufzeit oder Fassung passt nicht zum Raum.')
      await visible(a,'Andere Fassung')
      assert.equal(await a.key('room-start').isDisabled(),true)
      const duration=env=>env.page.locator('.player video').evaluate(v=>v.duration)
      assert.equal(await duration(a),await duration(b))
      guestCut='Kino-Fassung'
      await action(b,'room-resolve')
      await action(b,'room-ready')
      await enabled(a,'room-start')
      assert.equal(await time(b),0)
    })
    await scenario('missing',[{}, {noSource:true}],async(a,b)=>{
      await start(a)
      await action(a,'room-ready')
      await join(a,b)
      await visible(a,'Quelle fehlt')
      assert.equal(await a.key('room-start').isDisabled(),true)
    })
    await scenario('audio',[{}, {catalogPage:(_url,html)=>html().replaceAll('/main-0.webm','/audio.mp4')}],
      async(a,b,offline,latest)=>{
        const requests=[]
        // Same media ID and exact same duration as the host's 45-second movie.
        await serve(b.page,new Map([['audio.mp4',generate('audio',45)]]),requests)
        await start(a)
        await action(a,'room-ready')
        await join(a,b)
        await visible(b,'Keine Videospur erkannt')
        await visible(a,'Quelle fehlt')
        assert.ok(requests.includes('audio.mp4'))
        assert.ok(b.calls.some(call=>call.op==='ready'&&call.ready===false))
        assert.ok(!b.calls.some(call=>call.op==='ready'&&call.ready))
        assert.equal(latest.get(1).members.find(person=>person.me).ready,false)
        assert.equal(await b.key('room-ready').isDisabled(),true)
        assert.equal(await a.key('room-start').isDisabled(),true)
      })
    await scenario('match',[],async(a,b,offline,latest)=>{
      await a.tap('nav-together')
      await action(a,'room-match')
      await join(a,b)
      await Promise.all([enabled(a,'room-film'),enabled(b,'room-film')])
      assert.ok(latest.get(0).items.every(id=>/^tt\d+$/.test(id)))
      await action(a,'room-later')
      await visible(a,'Die zweite Welle')
      await sleep(1400)
      assert.deepEqual(latest.get(1).votes,{})
      await action(b,'room-later')
      await visible(b,'Die zweite Welle')
      await Promise.all([action(a,'room-yes'),action(b,'room-yes')])
      await Promise.all([enabled(a,'room-watch-0'),enabled(b,'room-watch-0')])
      await b.page.reload()
      await b.tap('nav-together')
      await action(b,'room-resume')
      await enabled(b,'room-watch-0')
      await action(a,'room-watch-0')
      await action(a,'room-ready')
      await action(b,'room-ready')
      await action(a,'room-start')
      await Promise.all([watch(a),watch(b)])
    })
    await scenario('no-overlap',[{}, {films:fixture().map((row,i)=>({...row,name:'Alternativer Titel '+i,
      imdb:'tt4410000'+i}))}],async(a,b)=>{
      await a.tap('nav-together')
      await action(a,'room-match')
      await join(a,b)
      await Promise.all([visible(a,'Keine gemeinsamen Filme'),visible(b,'Keine gemeinsamen Filme')])
      assert.equal(await a.key('room-yes').count(),0)
      assert.equal(await b.key('room-yes').count(),0)
    })
    await scenario('later',[],async(a,b)=>{
      await a.tap('nav-together')
      await action(a,'room-match')
      await join(a,b)
      await Promise.all([enabled(a,'room-film'),enabled(b,'room-film')])
      for(const label of ['Die zweite Welle','Das Rätsel','Unter dem Nordlicht','Die zweite Welle']) {
        await action(a,'room-later')
        await visible(a,label)
      }
      for (const label of ['Das Rätsel','Unter dem Nordlicht','Noch kein gemeinsames Ja']) {
        await a.key('room-film').focus()
        await a.page.keyboard.press('ArrowLeft')
        await visible(a,label)
      }
      await action(b,'room-leave')
      await visible(a,'Raum beendet')
    })
  } finally { await browser.close() }
  return result
}

module.exports = {run}
