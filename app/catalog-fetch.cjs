const {Readable} = require('node:stream')

// Electron's net.fetch rejects manual redirects. Surface a single hop so that
// source-check can validate HTTPS, catalog hosts and DNS before the next GET.
function catalogFetch(net, url, options) {
  if (options.redirect !== 'manual') return net.fetch(url, options)
  const {signal, method = 'GET', headers, download} = options
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const request = net.request({url, method, redirect:'manual', credentials:'omit', cache:'no-store'})
    for (const [name, value] of Object.entries(headers || {})) request.setHeader(name, value)
    let response
    // The writable request can close as soon as the GET has been sent.
    // Keep the timeout active until the response body has finished too.
    const cleanup = () => signal?.removeEventListener('abort', abort)
    const fail = error => {
      cleanup()
      if (response) response.destroy(error)
      reject(error)
    }
    const abort = () => {
      fail(signal.reason)
      request.abort()
    }
    signal?.addEventListener('abort', abort, {once:true})
    request.on('error', fail)
    request.once('redirect', (status, _method, location, headers) => {
      // Do not call followRedirect. Electron cancels this hop after the event.
      cleanup()
      try {
        const fields = new Headers(headers)
        fields.set('location', location)
        resolve(new Response(null, {status, headers:fields}))
      } catch (error) { reject(error) }
    })
    request.once('response', message => {
      response = message
      message.once('aborted', () => message.destroy(new Error('Die Verbindung wurde unterbrochen.')))
      message.once('close', () => {
        cleanup()
        if (!message.readableEnded) request.abort()
      })
      try {
        const status = message.statusCode
        const body = method === 'HEAD' || [204, 205, 304].includes(status) ? null :
          download ? downloadBody(message) : Readable.toWeb(message)
        if (!body) {
          message.on('error', cleanup)
          message.resume()
        }
        resolve(new Response(body, {status, headers:message.headers}))
      } catch (error) {
        cleanup()
        reject(error)
        request.abort()
      }
    })
    request.end()
  })
}

// Read one incoming buffer at a time. Readable.toWeb would copy each
// Buffer and size its default queue in chunks rather than bytes.
function downloadBody(message) {
  const iterator=message[Symbol.asyncIterator]()
  return new ReadableStream({
    async pull(controller) {
      const {value,done}=await iterator.next()
      if (done) controller.close()
      else controller.enqueue(value)
    },
    cancel() { message.destroy() },
  })
}

module.exports = {catalogFetch}
