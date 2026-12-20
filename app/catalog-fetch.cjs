const {Readable} = require('node:stream')

// Electron's net.fetch rejects manual redirects. Surface a single hop so that
// source-check can validate HTTPS, catalog hosts and DNS before the next GET.
function catalogFetch(net, url, options) {
  if (options.redirect !== 'manual') return net.fetch(url, options)
  const {signal} = options
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted()
    const request = net.request({url, method:'GET', redirect:'manual', credentials:'omit', cache:'no-store'})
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
        const body = [204, 205, 304].includes(status) ? null : Readable.toWeb(message)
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

module.exports = {catalogFetch}
