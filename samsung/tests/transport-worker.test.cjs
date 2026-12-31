'use strict'

const {test} = require('node:test')
const assert = require('node:assert/strict')
const {existsSync, readFileSync} = require('node:fs')
const {join, resolve} = require('node:path')
const {launch} = require('./harness.cjs')

const root = resolve(process.env.WIDGET_DIR || join(__dirname, '../build/transport'))
const skip = !process.env.WIDGET_DIR && !existsSync(root) && 'Build the network worker or set WIDGET_DIR'
const files = {
  'tizen-fetch.wasm': 'application/wasm',
  'tizen-fetch.data': 'application/octet-stream',
  'tizen-fetch.js': 'text/javascript'
}

test('The generated Samsung worker initializes WebAssembly and rejects unsafe or invalid URLs in curl',
  {skip}, async t => {
    const bytes = readFileSync(join(root, 'tizen-fetch.wasm'))
    assert.equal(WebAssembly.validate(bytes), true)
    const browser = await launch()
    t.after(() => browser.close())
    const page = await browser.newPage()
    const origin = 'https://widget.example.test'
    const requests = []
    const blocked = []
    await page.route('**/*', route => {
      const url = new URL(route.request().url())
      const name = url.pathname.slice(1)
      if (url.origin !== origin || (name && !Object.hasOwn(files, name))) {
        blocked.push(true)
        return route.abort()
      }
      if (!name) return route.fulfill({contentType:'text/html', body:'<!doctype html>'})
      requests.push(name)
      return route.fulfill({contentType:files[name], body:readFileSync(join(root, name))})
    })
    await page.goto(origin)
    // Invoke the unmodified C bridge, including its binary transfer path.
    // These are rejected by libcurl itself, before using Tizen-only sockets.
    const responses = await page.evaluate(() => new Promise((resolve, reject) => {
      const worker = new Worker('tizen-fetch.js')
      const timer = setTimeout(() => fail('Worker activation timed out'), 7500)
      const result = []
      function stop() {
        clearTimeout(timer)
        worker.terminate()
      }
      function fail(text) {
        stop()
        reject(new Error(text))
      }
      worker.onerror = () => fail('Samsung worker failed')
      worker.onmessage = ({data}) => {
        if (data.type === 'kinotix-transport-ready') {
          const query = {type:'kinotix-request', maxBytes:200}
          worker.postMessage({...query, id:1, url:'http://example.invalid/', method:'GET', responseType:'bytes'})
          worker.postMessage({...query, id:2, url:'https://', method:'POST', body:'{}', responseType:'text'})
        } else if (data.type === 'kinotix-response') {
          result.push([data.id, data.status, data.result, data.body instanceof Uint8Array, data.body.length])
          if (result.length === 2) {
            stop()
            resolve(result)
          }
        }
      }
    }))
    assert.deepEqual(responses, [[1,0,1,true,0], [2,0,3,false,0]])
    assert.deepEqual(blocked, [])
    assert.deepEqual(requests.sort(), Object.keys(files).sort())
  })
