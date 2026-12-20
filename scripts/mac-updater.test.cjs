const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { EventEmitter } = require('node:events')
const { createHash, generateKeyPairSync, sign } = require('node:crypto')
const { test } = require('node:test')
const { createMacUpdater } = require('../app/mac-updater.cjs')
const { APP_ID, MANIFEST, SIGNATURE, archiveName, updateConfig } = require('../app/mac-update-format.cjs')

const version = '0.4.7'
const keys = generateKeyPairSync('ed25519')
const config = updateConfig({
  repository: 'fixture/kinotix',
  publicKey: keys.publicKey.export({ type: 'spki', format: 'der' }).toString('base64'),
})
const archive = Buffer.from('Owned synthetic update archive bytes')
const manifest = {
  schema: 1, appId: APP_ID, platform: 'darwin', arch: 'universal', version,
  file: archiveName(version), size: archive.length, sha256: createHash('sha256').update(archive).digest('hex'),
}
const manifestBytes = Buffer.from(JSON.stringify(manifest))
const signature = sign(null, manifestBytes, keys.privateKey).toString('base64')
const release = (tag, values = {}) => ({ tag_name: tag, draft: false, prerelease: true, ...values })
const releases = [
  release('v99.0.0', { prerelease: false }), release('firetv-v99.0.0'), release('mac-v99.0.0', { draft: true }),
  release('mac-v99.0.1\n'), release('mac-v00.5.0'), release('mac-v0.4.4'),
  release('mac-v0.4.6', { prerelease: false }), release('mac-v' + version),
]

function fixture(t, options = {}) {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'kinotix-mac-updater-'))
  t.after(() => fs.rmSync(folder, { recursive: true, force: true }))
  const app = new EventEmitter()
  const appPath = path.join(folder, 'KinoTix.app')
  app.isPackaged = true
  app.getVersion = () => '0.4.4'
  app.getPath = name => name === 'exe' ? path.join(appPath, 'Contents', 'MacOS', 'KinoTix') : folder
  let quits = 0
  app.quit = () => { quits++; app.emit('quit', {}, 0) }
  const events = [], calls = [], prepared = [], launches = []
  let disposed = 0
  const fetcher = async (value, request) => {
    const url = new URL(value)
    calls.push(url.href)
    assert.equal(request.redirect, 'manual')
    assert.equal(url.protocol, 'https:')
    assert.equal(url.username, '')
    if (url.hostname === 'api.github.com') {
      assert.equal(url.pathname, '/repos/fixture/kinotix/releases')
      assert.equal(url.searchParams.get('per_page'), '100')
      const page = Number(url.searchParams.get('page') || 1)
      const pages = options.releasePages ?? [options.releases ?? releases]
      assert.ok(page <= pages.length)
      if (options.status) return new Response(null, {status: options.status})
      return new Response(JSON.stringify(pages[page - 1]), {
        headers: page < pages.length ? {link: '<https://api.github.com/next>; rel="next"'} : {}
      })
    }
    const base = 'https://github.com/fixture/kinotix/releases/download/mac-v' + version + '/'
    if (url.href === base + MANIFEST) {
      if (options.redirect) return new Response(null, { status: 302, headers: { location: options.redirect } })
      return new Response(manifestBytes)
    }
    if (url.href === base + SIGNATURE) return new Response(options.signature ?? signature)
    if (options.assetRedirect && url.href === base + manifest.file) {
      return new Response(null, { status: 302, headers: { location: options.assetRedirect } })
    }
    if (options.assetRedirect && url.href === options.assetRedirect) return new Response(archive)
    if (url.href === base + manifest.file) {
      return new Response(options.archive ?? archive, { headers: { 'content-length': String(manifest.size) } })
    }
    throw Error('Unexpected fixture request')
  }
  const updater = createMacUpdater({
    app, config, fetcher, notify: event => events.push(event),
    prepare: async data => {
      prepared.push(data)
      assert.equal(data.appPath, appPath)
      assert.deepEqual(fs.readFileSync(data.archive), archive)
      if (options.preparationFailure) throw Error('synthetic preparation failure')
      if (options.waitPrepare) await options.waitPrepare
      return { launch: value => launches.push(value), dispose: () => { disposed++ } }
    },
  })
  return { app, updater, folder, calls, events, prepared, launches,
    quits: () => quits, disposed: () => disposed }
}

test('chooses the newest signed Mac tag, coalesces checks and prepares before reporting ready', async t => {
  const item = fixture(t)
  const first = item.updater.check()
  assert.equal(item.updater.check(), first)
  assert.equal(item.calls.length, 1)
  await first
  assert.deepEqual(item.updater.state(), { current: '0.4.4', phase: 'ready', available: version })
  assert.equal(item.prepared.length, 1)
  assert.equal(item.events.at(-1).phase, 'ready')
  assert.equal(item.launches.length, 0)
  assert.equal(item.calls.filter(url => url.includes('api.github.com')).length, 1)
  await item.updater.check()
  assert.equal(item.prepared.length, 1)
  assert.deepEqual(fs.readdirSync(path.join(item.folder, 'kinotix-mac-updates')), [manifest.file])
})

test('normal successful quit launches once without relaunch, failure exit only disposes', async t => {
  const normal = fixture(t)
  await normal.updater.check()
  normal.app.emit('quit', {}, 0)
  normal.app.emit('quit', {}, 0)
  assert.deepEqual(normal.launches, [{ pid: process.pid, relaunch: false }])
  const failed = fixture(t)
  await failed.updater.check()
  failed.app.emit('quit', {}, 1)
  assert.equal(failed.launches.length, 0)
  assert.equal(failed.disposed(), 1)
})

test('install button requests one clean quit and relaunches the prepared version', async t => {
  const item = fixture(t)
  assert.equal(item.updater.install(), false)
  await item.updater.check()
  assert.equal(item.updater.install(), true)
  assert.equal(item.updater.install(), false)
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(item.quits(), 1)
  assert.deepEqual(item.launches, [{ pid: process.pid, relaunch: true }])
})

test('rejects a manifest with the wrong signing key before downloading or staging', async t => {
  const other = generateKeyPairSync('ed25519')
  const item = fixture(t, { signature: sign(null, manifestBytes, other.privateKey).toString('base64') })
  await item.updater.check()
  assert.equal(item.updater.state().phase, 'error')
  assert.equal(item.prepared.length, 0)
  assert.equal(item.calls.some(url => url.endsWith(manifest.file)), false)
})

test('refuses asset redirects outside GitHub before making that request', async t => {
  const item = fixture(t, { redirect: 'https://untrusted.example/update.json' })
  await item.updater.check()
  assert.equal(item.updater.state().phase, 'error')
  assert.equal(item.calls.some(url => url.startsWith('https://untrusted.example/')), false)
  assert.equal(item.prepared.length, 0)
})

test('rejects changed or truncated archives and removes incomplete transfers', async t => {
  for (const bytes of [Buffer.alloc(archive.length), archive.subarray(0, archive.length - 1)]) {
    const item = fixture(t, { archive: bytes })
    await item.updater.check()
    assert.equal(item.updater.state().phase, 'error')
    assert.equal(item.prepared.length, 0)
    assert.deepEqual(fs.readdirSync(path.join(item.folder, 'kinotix-mac-updates')), [])
  }
})

test('never offers ready when native preparation fails and revalidates cached bytes', async t => {
  const item = fixture(t, { preparationFailure: true })
  await item.updater.check()
  assert.equal(item.updater.state().phase, 'error')
  assert.equal(item.events.some(event => event.phase === 'ready'), false)
  const cached = path.join(item.folder, 'kinotix-mac-updates', manifest.file)
  fs.writeFileSync(cached, Buffer.alloc(archive.length))
  const previous = item.calls.filter(url => url.endsWith(manifest.file)).length
  await item.updater.check()
  assert.equal(item.calls.filter(url => url.endsWith(manifest.file)).length, previous + 1)
  assert.deepEqual(fs.readFileSync(cached), archive)
})

test('stable desktop and other platform releases do not enter the Mac channel', async t => {
  const item = fixture(t, { releases: [release('v99.0.0'), release('firetv-v99.0.0'), release('mac-v0.4.4')] })
  await item.updater.check()
  assert.equal(item.updater.state().phase, 'current')
  assert.equal(item.calls.length, 1)
  assert.equal(item.prepared.length, 0)
})

test('distinguishes an empty Mac channel from a failed repository request', async t => {
  const unpublished = fixture(t, {releases: [release('firetv-v0.1.8')]})
  await unpublished.updater.check()
  assert.equal(unpublished.updater.state().phase, 'unpublished')
  const missing = fixture(t, {status: 404})
  await missing.updater.check()
  assert.equal(missing.updater.state().phase, 'error')
  assert.match(missing.updater.state().message, /404/)
})

test('finds a newer Mac release after releases for other platforms', async t => {
  const item = fixture(t, {releasePages: [[release('firetv-v9.0.0')], [release('mac-v' + version)]]})
  await item.updater.check()
  assert.equal(item.updater.state().phase, 'ready')
  assert.equal(item.prepared.length, 1)
})

test('follows the GitHub asset CDN and replaces a cache symlink without changing its target', async t => {
  const target = 'https://release-assets.githubusercontent.com/owned-test-asset'
  const item = fixture(t, { assetRedirect: target })
  const cache = path.join(item.folder, 'kinotix-mac-updates')
  fs.mkdirSync(cache)
  const unrelated = path.join(item.folder, 'unrelated.txt')
  fs.writeFileSync(unrelated, archive)
  fs.symlinkSync(unrelated, path.join(cache, manifest.file))
  await item.updater.check()
  assert.equal(item.updater.state().phase, 'ready')
  assert.equal(item.calls.includes(target), true)
  assert.equal(fs.lstatSync(path.join(cache, manifest.file)).isSymbolicLink(), false)
  assert.deepEqual(fs.readFileSync(unrelated), archive)
})

test('a quit during preparation disposes the completed stage without offering or launching it', async t => {
  let finish
  const waitPrepare = new Promise(resolve => { finish = resolve })
  const item = fixture(t, { waitPrepare })
  const checking = item.updater.check()
  while (!item.prepared.length) await new Promise(resolve => setImmediate(resolve))
  item.app.emit('quit', {}, 0)
  finish()
  await checking
  assert.equal(item.disposed(), 1)
  assert.equal(item.launches.length, 0)
  assert.equal(item.events.some(event => event.phase === 'ready'), false)
})

test('startup schedules one check after 1.5 seconds', async t => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const item = fixture(t)
  item.updater.start()
  item.updater.start()
  t.mock.timers.tick(1499)
  assert.equal(item.calls.length, 0)
  t.mock.timers.tick(1)
  await item.updater.check()
  assert.equal(item.calls.filter(url => url.includes('api.github.com')).length, 1)
  item.app.emit('quit', {}, 0)
})
