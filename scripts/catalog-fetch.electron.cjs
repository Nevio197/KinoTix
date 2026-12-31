// Run with the Electron executable used by the desktop build. No external catalog required.
const {app, net} = require('electron')
const assert = require('node:assert/strict')
const {once} = require('node:events')
const {createServer} = require('node:http')
const {catalogFetch} = require('../app/catalog-fetch.cjs')

const visits = []
const server = createServer((req, res) => {
  visits.push(req.url)
  res.on('error', () => {})
  switch (req.url) {
    case '/redirect': return res.writeHead(301, {Location:'/player'}).end()
    case '/player': return res.end('player')
    case '/denied': return res.writeHead(403, {'cf-mitigated':'challenge'}).end()
    case '/empty': return res.writeHead(204).end()
    case '/headers': return
    case '/incomplete':
      res.writeHead(200, {'content-type':'video/mp4'})
      return res.write('partial')
    default: res.writeHead(404).end()
  }
})

async function check() {
  await app.whenReady()
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const origin = 'http://127.0.0.1:' + server.address().port
  const get = (path, ms=3000) => catalogFetch(net, origin+path, {
    redirect:'manual', signal:AbortSignal.timeout(ms),
  })
  const hop = await get('/redirect')
  assert.equal(hop.status, 301)
  assert.equal(hop.headers.get('location'), origin+'/player')
  assert.deepEqual(visits, ['/redirect'])
  assert.equal(await (await get('/player')).text(), 'player')
  const denied = await get('/denied')
  assert.equal(denied.status, 403)
  assert.equal(denied.headers.get('cf-mitigated'), 'challenge')
  await denied.body.cancel()
  assert.equal((await get('/empty')).body, null)
  await assert.rejects(get('/headers', 500), {name:'TimeoutError'})
  const incomplete = await get('/incomplete', 1000)
  await assert.rejects(incomplete.text(), {name:'TimeoutError'})
  const result = ['Katalogtest bestanden',process.platform,process.versions.electron].join(' ')
  if (process.env.QA_RESULT) require('node:fs').writeFileSync(process.env.QA_RESULT,result,{flag:'wx'})
  console.log(result)
}

app.dock?.hide()
const deadline = setTimeout(() => app.exit(2), 15000)
check().catch(error => {
  console.error(error)
  process.exitCode = 1
}).finally(() => {
  clearTimeout(deadline)
  server.close()
  server.closeAllConnections()
  app.exit(process.exitCode || 0)
})
