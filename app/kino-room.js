// Transport-independent client. Only explicit user actions become commands.
// Responses are serialized within a room and discarded after a profile change.
;(function (root, factory) {
  const api = factory()
  if (typeof module !== 'undefined' && module.exports) module.exports = api
  else root.KinoRoom = api
})(globalThis, function () {
  'use strict'
  const revisions = new Set(['start','pause','play','seek','lock','change'])
  const messages = {
    denied: 'Raum nicht gefunden oder kein Zugang. Prüfe den Einladungscode.',
    expired: 'Diese Einladung ist abgelaufen. Bitte den Gastgeber um einen neuen Raum.',
    invalid: 'Die Raumdaten sind unvollständig.',
    waiting: 'Warte, bis der Gastgeber und alle Mitspieler bereit sind.',
    full: 'Alle Plätze in dieser Runde sind belegt.',
    forbidden: 'Diesen Schritt darf nur der Gastgeber oder ein berechtigter Teilnehmer ausführen.',
    limit: 'Zu viele Versuche. Bitte warte einen Moment.',
    conflict: 'Der Raum hat sich inzwischen geändert. Der aktuelle Stand wurde übernommen.',
    offline: 'Verbindung unterbrochen. KinoTix verbindet sich erneut.',
    closed: 'Der Raum ist geschlossen.'
  }
  const fail = (key, state) => Object.assign(Error(messages[key] || messages.offline), {code:key, state})
  function code(input) {
    const value = String(input ?? '').trim().replace(/^kinotix:\/\/join\//i, '').replace(/[-\s]/g, '').toUpperCase()
    return /^[A-F0-9]{12}$/.test(value) ? value : ''
  }
  class Client {
    constructor({rpc, onState = () => {}, onError = () => {}, clock = Date.now, poll = true}) {
      this.rpc = rpc
      this.onState = onState
      this.onError = onError
      this.clock = clock
      this.poll = poll
      this.epoch = 0
      this.stop()
    }
    now() { return this.clock() + this.offset }
    stop() {
      this.epoch++
      clearTimeout(this.timer)
      this.queue = Promise.resolve()
      this.state = null
      this.offset = 0
      this.samples = []
      this.failures = 0
      this.pending = 0
      this.online = false
    }
    async open(p) {
      this.stop()
      if (p.op === 'join') {
        p = {...p, code:code(p.code)}
        if (!p.code) throw fail('denied')
      }
      if (!['join','create','state'].includes(p.op)) throw fail('invalid')
      return this.enqueue(p)
    }
    async send(op, extra = {}) {
      if (!this.state) throw fail('closed')
      const p = {...extra, op, room:this.state.room}
      // The revision belongs to the moment of the user gesture, not execution time.
      if (revisions.has(op)) p.rev = this.state.rev
      return this.enqueue(p)
    }
    async leave() {
      const epoch = this.epoch
      try { return this.state && await this.send('leave') }
      finally { if (this.epoch === epoch) this.stop() }
    }
    enqueue(p) {
      const epoch = this.epoch
      this.pending++
      clearTimeout(this.timer)
      const result = this.queue.then(async () => {
        if (epoch !== this.epoch) throw fail('closed')
        const before = this.clock()
        let s
        try {
          s = await this.rpc(p)
          if (!s || typeof s.ok !== 'boolean') throw fail('offline')
        } catch (cause) {
          if (epoch !== this.epoch) throw fail('closed')
          this.online = false
          this.failures++
          const issue = fail('offline')
          issue.cause = cause
          this.onError(issue)
          throw issue
        }
        if (epoch !== this.epoch) throw fail('closed')
        const after = this.clock()
        this.online = true
        this.failures = 0
        if (p.op === 'leave' && s.ok) return s
        if (!s.ok && (s.error !== 'conflict' || !s.room)) {
          const issue = fail(s.error)
          if (['denied','expired'].includes(s.error)) this.stop()
          this.onError(issue)
          throw issue
        }
        if (!s.room || (this.state && s.room !== this.state.room) || !Array.isArray(s.members) ||
            !Number.isFinite(s.now) || !Number.isFinite(s.rev)) throw fail('invalid')
        if (this.state && s.rev < this.state.rev) return this.state
        // A rolling minimum RTT avoids clock drift from slow requests. Reset when
        // the device clock changes, e.g. on resume from sleep.
        const offset = s.now - (after + before) / 2
        if (!this.samples.length || Math.abs(offset - this.offset) > 4000) {
          this.samples = []
          this.offset = offset
        }
        this.samples.push({rtt:after - before, offset})
        if (this.samples.length > 14) this.samples.shift()
        const best = this.samples.reduce((a,b) => a.rtt <= b.rtt ? a : b)
        this.offset += (best.offset - this.offset) * .35
        this.state = s
        this.onState(s)
        if (!s.ok) throw fail(s.error,s)
        return s
      })
      this.queue = result.catch(() => {})
      return result.finally(() => {
        if (epoch !== this.epoch) return
        this.pending--
        if (this.state && !this.pending && this.poll && p.op !== 'leave') {
          const interval = this.failures ? Math.min(12000, 700 * 2 ** this.failures)
            : this.state.started ? 620 : this.state.mode === 'match' ? 1150 : 1050
          this.timer = setTimeout(() => { this.send('state').catch(() => {}) }, interval)
          this.timer.unref?.()
        }
      })
    }
  }
  return {Client,code,messages}
})
