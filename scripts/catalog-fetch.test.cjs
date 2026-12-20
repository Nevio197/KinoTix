const {test} = require('node:test')
const assert = require('node:assert/strict')
const {EventEmitter, getEventListeners, once} = require('node:events')
const {PassThrough} = require('node:stream')
const {catalogFetch} = require('../app/catalog-fetch.cjs')
const {request} = require('../app/source-check.cjs')

const start = new URL('https://player.example.org/watch')
const hosts = [start.hostname, 'media.example.org']

function fixture(handle) {
  const calls = []
  const net = {
    request(options) {
      calls.push(options)
      const req = new EventEmitter()
      req.end = () => queueMicrotask(() => {
        req.emit('close') // Electron 45 closes the writable side before receiving headers.
        handle(req, options.url)
      })
      req.abort = () => { req.emit('abort'); req.emit('close') }
      return req
    },
  }
  const fetcher = (url, options) => catalogFetch(net, url, options)
  return {calls, fetcher, run:(signal, check = () => false) => request(start, fetcher, signal, check, hosts)}
}

function redirect(req, url, headers = {}, status = 301) {
  req.emit('redirect', status, 'GET', url, headers)
  // Electron cancels the original request when followRedirect isn't called.
  req.emit('error', Error('Redirect was cancelled'))
  req.emit('close')
}

function respond(req, statusCode = 200) {
  const body = Object.assign(new PassThrough(), {statusCode, headers:{'content-type':'text/html'}})
  body.once('end', () => req.emit('close'))
  req.emit('response', body)
  return body
}

test('Electron manual redirect rechecks every host and streams the final player page', async () => {
  const target = 'https://media.example.org/player'
  const {run, calls} = fixture((req, url) => {
    if (url === start.href) return redirect(req, target)
    if (url === target) return redirect(req, '/player2', {}, 307)
    const body = respond(req)
    body.write('<video>')
    body.end('</video>')
  })
  const dns = []
  const {response, target:final} = await run(undefined, host => { dns.push(host); return false })
  assert.equal(final.href, target+'2')
  assert.equal(await response.text(), '<video></video>')
  assert.deepEqual(dns, [hosts[0],hosts[1],hosts[1]])
  assert.deepEqual(calls, [start.href,target,target+'2'].map(url => ({
    url, method:'GET', credentials:'omit', cache:'no-store', redirect:'manual',
  })))
})

test('unsafe redirect destinations, browser checks and DNS blocks stop before the next request', async () => {
  for (const [url, code, headers, blocked] of [
    ['https://outside.example.org/', 'redirect'],
    ['http://media.example.org/', 'redirect'],
    ['https://u:p@media.example.org/', 'redirect'],
    ['https://media.example.org/', 'browser-check', {'CF-Mitigated':['challenge']}],
    ['https://media.example.org/', 'dns-blocked', {}, true],
  ]) {
    const {run, calls} = fixture(req => redirect(req, url, headers))
    const {issue} = await run(undefined, host => blocked && host===hosts[1])
    assert.equal(issue.code, code)
    assert.equal(calls.length, 1)
  }
})

test('redirect loops are bounded and remove the abort listener for each hop', async () => {
  const {run,calls} = fixture(req => redirect(req, start.href))
  const {signal} = new AbortController()
  assert.equal((await run(signal)).issue.code, 'redirect')
  assert.equal(calls.length, 6)
  assert.equal(getEventListeners(signal,'abort').length, 0)
})

test('cancelling a video probe stops the transfer without buffering the rest', async () => {
  let aborted
  const {run} = fixture(req => {
    aborted = once(req, 'abort')
    respond(req).write('first chunk')
  })
  const {response} = await run()
  await response.body.cancel()
  await aborted
})

test('timeout stops an in-flight response and already aborted signals start no requests', async () => {
  const {run, calls, fetcher} = fixture(req => respond(req).write('incomplete'))
  const controller = new AbortController()
  const {response} = await run(controller.signal)
  const text = response.text()
  controller.abort(new Error('timeout'))
  await assert.rejects(text, /timeout/)
  await assert.rejects(fetcher(start.href, {redirect:'manual',signal:controller.signal}), /timeout/)
  assert.equal(calls.length, 1)
})

test('timeout remains active between sending the request and receiving headers', async () => {
  const controller = new AbortController()
  let aborted = false
  const {run} = fixture(req => {
    req.once('abort', () => { aborted=true })
    controller.abort(new Error('timeout'))
  })
  assert.equal((await run(controller.signal)).issue.code,'timeout')
  assert.ok(aborted)
})

test('ordinary failures are preserved and index requests keep their strict redirect policy', async () => {
  const {run} = fixture(req => req.emit('error', Error('net::ERR_CERT_DATE_INVALID')))
  assert.equal((await run()).issue.code,'certificate')
  const options = {redirect:'error', credentials:'omit'}
  const net = {fetch:(url,opts) => ({url,opts})}
  assert.deepEqual(await catalogFetch(net, start.href, options), {url:start.href, opts:options})
})
