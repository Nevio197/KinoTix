const fs = require('node:fs')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { Transform } = require('node:stream')
const { pipeline } = require('node:stream/promises')
const { MANIFEST, SIGNATURE, archiveName, newerVersion, verifiedManifest } = require('./mac-update-format.cjs')
const { prepareInstall } = require('./mac-install.cjs')

const REDIRECTS = new Set([301, 302, 303, 307, 308])
const ASSET_HOSTS = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com'])

async function request(fetcher, source, { asset = false, signal } = {}) {
  const origin = new URL(source)
  if (origin.protocol !== 'https:' || origin.username || origin.password || origin.port || origin.hash ||
      origin.hostname !== (asset ? 'github.com' : 'api.github.com')) {
    throw Error('Die Update-Adresse befindet sich außerhalb von GitHub.')
  }
  let url = origin
  for (let count = 0; count <= 4; count++) {
    if (url.protocol !== 'https:' || url.username || url.password || url.port || url.hash ||
        (url.href !== origin.href && (!asset || !ASSET_HOSTS.has(url.hostname)))) {
      throw Error('Die Weiterleitung des Mac-Updates befindet sich außerhalb von GitHub.')
    }
    let response
    try {
      response = await fetcher(url, {
        signal, redirect: 'manual',
        headers: { Accept: asset ? 'application/octet-stream' : 'application/vnd.github+json' },
      })
    } catch {
      throw Error('GitHub ist für das Mac-Update gerade nicht erreichbar.')
    }
    if (response.ok && response.body) return response
    await response.body?.cancel()
    if (!REDIRECTS.has(response.status)) throw Error('GitHub antwortet beim Mac-Update mit HTTP ' + response.status + '.')
    const location = response.headers.get('location')
    if (!location) throw Error('Die GitHub-Weiterleitung des Mac-Updates ist unvollständig.')
    try { url = new URL(location, url) }
    catch { throw Error('Die GitHub-Weiterleitung des Mac-Updates ist ungültig.') }
  }
  throw Error('Zu viele GitHub-Weiterleitungen beim Mac-Update.')
}

async function limitedBytes(response, maximum) {
  const chunks = []
  let length = 0
  for await (const chunk of response.body) {
    length += chunk.length
    if (length > maximum) throw Error('Die Mac-Update-Metadaten sind zu groß.')
    chunks.push(chunk)
  }
  return Buffer.concat(chunks, length)
}

function correctArchive(file, manifest) {
  let descriptor
  try {
    const entry = fs.lstatSync(file)
    if (!entry.isFile() || entry.size !== manifest.size) return false
    descriptor = fs.openSync(file, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    const opened = fs.fstatSync(descriptor)
    if (!opened.isFile() || opened.size !== manifest.size) return false
    const hash = createHash('sha256')
    const data = Buffer.allocUnsafe(1024 * 1024)
    let length = 0
    for (let count; (count = fs.readSync(descriptor, data, 0, data.length, null)) > 0;) {
      length += count
      if (length > manifest.size) return false
      hash.update(data.subarray(0, count))
    }
    return length === manifest.size && hash.digest('hex') === manifest.sha256
  } catch {
    return false
  } finally {
    if (descriptor !== undefined) fs.closeSync(descriptor)
  }
}

async function downloadArchive(fetcher, url, file, manifest, progress) {
  const folder = await fs.promises.mkdtemp(path.join(path.dirname(file), 'transfer-'))
  const temporary = path.join(folder, manifest.file)
  try {
    const signal = AbortSignal.timeout(15 * 60 * 1000)
    const response = await request(fetcher, url, { asset: true, signal })
    const declared = response.headers.get('content-length')
    if (declared && (!/^\d+$/.test(declared) || Number(declared) !== manifest.size)) {
      await response.body.cancel()
      throw Error('Die angegebene Größe des Mac-Updates stimmt nicht.')
    }
    let length = 0
    const hash = createHash('sha256')
    const checked = new Transform({
      transform(chunk, _encoding, done) {
        length += chunk.length
        if (length > manifest.size) return done(Error('Das Mac-Update überschreitet die signierte Größe.'))
        hash.update(chunk)
        progress(Math.floor(length * 100 / manifest.size))
        done(null, chunk)
      },
    })
    await pipeline(response.body, checked, fs.createWriteStream(temporary, { flags: 'wx', mode: 0o600 }), { signal })
    if (length !== manifest.size || hash.digest('hex') !== manifest.sha256) {
      throw Error('Größe oder Prüfsumme des Mac-Updates stimmen nicht.')
    }
    await fs.promises.rename(temporary, file)
  } finally {
    await fs.promises.rm(temporary, { force: true }).catch(() => {})
    await fs.promises.rmdir(folder).catch(() => {})
  }
}

function releaseVersion(release) {
  const tag = release?.tag_name
  if (typeof tag !== 'string' || tag.length > 37 || /\s/.test(tag) || release.draft !== false ||
      typeof release.prerelease !== 'boolean' ||
      !/^mac-v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(tag)) return null
  return tag.slice(5)
}

function createMacUpdater({ app, notify, config, fetcher = fetch, prepare = prepareInstall }) {
  const current = app.getVersion()
  const cache = path.join(app.getPath('userData'), 'kinotix-mac-updates')
  const appPath = path.resolve(app.getPath('exe'), '../../..')
  let state = { current, phase: 'idle' }
  let pending, flight, timer
  let installRequested = false
  let quitting = false
  const publish = (phase, extra = {}) => notify({ type: 'updater', ...(state = { current, phase, ...extra }) })
  const asset = (version, file) => 'https://github.com/' + config.repository + '/releases/download/mac-v' + version + '/' + file

  async function runCheck() {
    publish('checking')
    try {
      const endpoint = 'https://api.github.com/repos/' + config.repository + '/releases?per_page=100'
      const deadline = AbortSignal.timeout(15000)
      let version
      for (let page = 1; ; page++) {
        const response = await request(fetcher, page === 1 ? endpoint : endpoint + '&page=' + page, { signal: deadline })
        const releases = JSON.parse((await limitedBytes(response, 4 * 1024 * 1024)).toString('utf8'))
        if (!Array.isArray(releases) || releases.length > 100) throw Error('GitHub hat ungültige Mac-Update-Daten geliefert.')
        for (const release of releases) {
          const candidate = releaseVersion(release)
          if (candidate && (!version || newerVersion(candidate, version))) version = candidate
        }
        if (!/\brel="next"/i.test(response.headers.get('link') || '')) break
      }
      if (!version || !newerVersion(version, current)) {
        if (!quitting) publish(version ? 'current' : 'unpublished')
        return state
      }
      const signal = AbortSignal.timeout(15000)
      const [bytes, signature] = await Promise.all([MANIFEST, SIGNATURE].map(async name =>
        limitedBytes(await request(fetcher, asset(version, name), { asset: true, signal }), 8192)))
      const manifest = verifiedManifest(bytes, signature.toString('ascii'), config.key, version)
      if (quitting) return state
      const file = path.join(cache, archiveName(version))
      await fs.promises.mkdir(cache, { recursive: true, mode: 0o700 })
      publish('downloading', { available: version, percent: 0 })
      if (!correctArchive(file, manifest)) {
        await fs.promises.rm(file, { force: true })
        await downloadArchive(fetcher, asset(version, manifest.file), file, manifest, percent => {
          if (!quitting && state.percent !== percent) publish('downloading', { available: version, percent })
        })
      }
      if (quitting) return state
      publish('downloading', { available: version, percent: 100 })
      let prepared
      try { prepared = await prepare({ archive: file, appPath, manifest }) }
      catch { throw Error('Das Mac-Update konnte nicht für die Installation vorbereitet werden.') }
      if (!prepared || typeof prepared.launch !== 'function' || typeof prepared.dispose !== 'function') {
        throw Error('Das vorbereitete Mac-Update ist unvollständig.')
      }
      if (quitting) {
        await prepared.dispose()
        return state
      }
      pending = prepared
      publish('ready', { available: version })
    } catch (error) {
      if (pending) await Promise.resolve(pending.dispose()).catch(() => {})
      pending = undefined
      if (!quitting) {
        console.warn('KinoTix-Mac-Update:', error.message)
        publish('error', { message: error.message })
      }
    }
    return state
  }

  function check() {
    clearTimeout(timer)
    if (flight) return flight
    if (quitting || state.phase === 'ready') return Promise.resolve(state)
    flight = runCheck().finally(() => { flight = undefined })
    return flight
  }

  app.once('quit', (_event, code) => {
    quitting = true
    clearTimeout(timer)
    if (!pending) return
    if (code !== 0) {
      void Promise.resolve(pending.dispose()).catch(() => {})
      return
    }
    try { pending.launch({ pid: process.pid, relaunch: installRequested }) }
    catch { console.warn('KinoTix-Mac-Update: Die vorbereitete Installation konnte nicht gestartet werden.') }
  })

  return {
    state: () => state,
    start() {
      if (!timer && !quitting) {
        timer = setTimeout(() => void check(), 1500)
        timer.unref?.()
      }
    },
    check,
    install() {
      if (state.phase !== 'ready' || installRequested || quitting) return false
      installRequested = true
      setImmediate(() => app.quit())
      return true
    },
  }
}

module.exports = { createMacUpdater }
