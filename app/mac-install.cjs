const fs = require('node:fs')
const fsp = require('node:fs/promises')
const path = require('node:path')
const { createHash } = require('node:crypto')
const { inflateRawSync } = require('node:zlib')
const { execFile, spawn } = require('node:child_process')
const { promisify } = require('node:util')

const run = promisify(execFile)
const APP_ID = 'de.kinotix.desktop'
const ROOT = 'KinoTix.app'
const MAX_ARCHIVE = 1024 * 1024 * 1024
const MAX_EXTRACTED = 2 * 1024 * 1024 * 1024
const decoder = new TextDecoder('utf-8', { fatal: true })
const key = value => value.normalize('NFD').toLowerCase()
const invalid = () => { throw Error('Das Mac-Update enthält ungültige Archivdaten.') }

async function read(handle, length, position) {
  const buffer = Buffer.alloc(length)
  let offset = 0
  while (offset < length) {
    const { bytesRead } = await handle.read(buffer, offset, length - offset, position + offset)
    if (!bytesRead) invalid()
    offset += bytesRead
  }
  return buffer
}

function entryName(bytes) {
  let name
  try { name = decoder.decode(bytes) } catch { invalid() }
  if (!name || name.length > 4096 || /[\\\x00-\x1f\x7f:]/.test(name) ||
      !name.startsWith(ROOT + '/') || name.split('/').some(part => part === '.' || part === '..')) invalid()
  const bare = name.endsWith('/') ? name.slice(0, -1) : name
  if (bare.split('/').some(part => !part)) invalid()
  return bare
}

function checkLinks(entries) {
  const byName = new Map(entries.map(entry => [key(entry.name), entry]))
  for (const entry of entries) {
    const parts = entry.name.split('/')
    for (let count = 1; count < parts.length; count++) {
      const parent = byName.get(key(parts.slice(0, count).join('/')))
      if (parent && parent.kind !== 'directory') invalid()
    }
    if (entry.kind !== 'symlink') continue
    let pending = [...parts.slice(0, -1), ...entry.target.split('/')]
    const resolved = []
    let links = 0
    while (pending.length) {
      const part = pending.shift()
      if (!part || part === '.') continue
      if (part === '..') {
        if (resolved.length <= 1) invalid()
        resolved.pop()
        continue
      }
      resolved.push(part)
      const next = byName.get(key(resolved.join('/')))
      if (next?.kind === 'symlink') {
        if (++links > 40) invalid()
        resolved.pop()
        pending = [...next.target.split('/'), ...pending]
      }
    }
    if (resolved[0] !== ROOT) invalid()
  }
}

async function inspectArchive(handle, size) {
  if (size < 22 || size > MAX_ARCHIVE) invalid()
  const tailLength = Math.min(size, 65557)
  const tail = await read(handle, tailLength, size - tailLength)
  let end = tail.length - 22
  for (; end >= 0; end--) {
    if (tail.readUInt32LE(end) === 0x06054b50 && end + 22 + tail.readUInt16LE(end + 20) === tail.length) break
  }
  if (end < 0) invalid()
  const count = tail.readUInt16LE(end + 10)
  const centralSize = tail.readUInt32LE(end + 12)
  const centralOffset = tail.readUInt32LE(end + 16)
  if (tail.readUInt16LE(end + 4) || tail.readUInt16LE(end + 6) ||
      tail.readUInt16LE(end + 8) !== count || !count || count === 65535 ||
      count > 20000 || centralSize > 16 * 1024 * 1024 ||
      centralOffset + centralSize !== size - tailLength + end) invalid()
  const central = await read(handle, centralSize, centralOffset)
  const entries = []
  const names = new Set()
  const ranges = []
  let offset = 0
  let expanded = 0
  for (let index = 0; index < count; index++) {
    if (offset + 46 > central.length || central.readUInt32LE(offset) !== 0x02014b50) invalid()
    const flags = central.readUInt16LE(offset + 8)
    const compression = central.readUInt16LE(offset + 10)
    const compressedSize = central.readUInt32LE(offset + 20)
    const uncompressedSize = central.readUInt32LE(offset + 24)
    const nameLength = central.readUInt16LE(offset + 28)
    const extraLength = central.readUInt16LE(offset + 30)
    const commentLength = central.readUInt16LE(offset + 32)
    const localOffset = central.readUInt32LE(offset + 42)
    const next = offset + 46 + nameLength + extraLength + commentLength
    if (next > central.length || flags & 1 || ![0, 8].includes(compression) ||
        central.readUInt16LE(offset + 34) || compressedSize === 0xffffffff ||
        uncompressedSize === 0xffffffff || localOffset === 0xffffffff) invalid()
    const rawName = central.subarray(offset + 46, offset + 46 + nameLength)
    const name = entryName(rawName)
    if (names.has(key(name))) invalid()
    names.add(key(name))
    const mode = central.readUInt32LE(offset + 38) >>> 16
    const type = mode & 0xf000
    if (![0, 0x4000, 0x8000, 0xa000].includes(type) || mode & 0o6000) invalid()
    const directory = rawName[rawName.length - 1] === 47
    if (directory && ![0, 0x4000].includes(type) || !directory && type === 0x4000) invalid()
    const kind = directory ? 'directory' : type === 0xa000 ? 'symlink' : 'file'
    if (directory && uncompressedSize || (expanded += uncompressedSize) > MAX_EXTRACTED) invalid()
    const local = await read(handle, 30, localOffset)
    const localNameLength = local.readUInt16LE(26)
    const dataOffset = localOffset + 30 + localNameLength + local.readUInt16LE(28)
    if (local.readUInt32LE(0) !== 0x04034b50 || local.readUInt16LE(6) !== flags ||
        local.readUInt16LE(8) !== compression || localNameLength !== nameLength ||
        dataOffset + compressedSize > centralOffset ||
        !(await read(handle, localNameLength, localOffset + 30)).equals(rawName)) invalid()
    if (!(flags & 8) && (local.readUInt32LE(18) !== compressedSize || local.readUInt32LE(22) !== uncompressedSize)) invalid()
    ranges.push([localOffset, dataOffset + compressedSize])
    const entry = { name, kind }
    if (kind === 'symlink') {
      if (!uncompressedSize || uncompressedSize > 4096 || compressedSize > 8192) invalid()
      const body = await read(handle, compressedSize, dataOffset)
      const decoded = compression === 8 ? inflateRawSync(body, { maxOutputLength: 4096 }) : body
      try { entry.target = decoder.decode(decoded) } catch { invalid() }
      if (decoded.length !== uncompressedSize || !entry.target || entry.target.startsWith('/') ||
          /[\\\x00-\x1f\x7f:]/.test(entry.target)) invalid()
    }
    entries.push(entry)
    offset = next
  }
  if (offset !== central.length || !entries.some(entry => entry.name === ROOT + '/Contents/Info.plist')) invalid()
  ranges.sort((a, b) => a[0] - b[0])
  if (ranges.some((range, index) => index && range[0] < ranges[index - 1][1])) invalid()
  checkLinks(entries)
  return entries
}

async function verifyBundle(app, manifest) {
  await run('/usr/bin/codesign', ['--verify', '--deep', '--strict', app])
  const info = path.join(app, 'Contents', 'Info.plist')
  const identifier = (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', info])).stdout.trim()
  const version = (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleShortVersionString', info])).stdout.trim()
  const executable = (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleExecutable', info])).stdout.trim()
  if (identifier !== manifest.appId || version !== manifest.version || executable !== 'KinoTix') {
    throw Error('Das Mac-Update passt nicht zur installierten App.')
  }
  const architectures = (await run('/usr/bin/lipo', ['-archs', path.join(app, 'Contents', 'MacOS', executable)])).stdout.split(/\s+/)
  if (!architectures.includes('arm64') || !architectures.includes('x86_64')) throw Error('Das Mac-Update enthält nicht beide Prozessorarchitekturen.')
}

const helper = `#!/bin/sh
set -eu
umask 077
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
app=$1
staged=$2
backup=$3
expected=$4
version=$5
pid=$6
relaunch=$7
status=$8
moved=0
committed=0
rollback() {
  if [ "$moved" = 1 ] && [ "$committed" = 0 ]; then
    if [ -e "$app" ] || [ -L "$app" ]; then
      /bin/mv "$app" "$staged.failed" || return
    fi
    if /bin/mv "$backup" "$app"; then printf '%s\n' rolled-back > "$status"; fi
  fi
}
trap rollback EXIT
trap 'exit 1' HUP INT TERM
printf '%s\n' waiting > "$status"
attempt=0
while /bin/kill -0 "$pid" 2>/dev/null; do
  attempt=$((attempt + 1))
  if [ "$attempt" -ge 120 ]; then printf '%s\n' parent-still-running > "$status"; exit 1; fi
  /bin/sleep 1
done
test -d "$app" && test ! -L "$app"
test "$(/usr/bin/stat -f '%d:%i' "$app")" = "$expected"
test -w "$app" && test -w "$(/usr/bin/dirname "$app")"
/usr/bin/codesign --verify --deep --strict "$staged"
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleIdentifier' "$staged/Contents/Info.plist")" = '${APP_ID}'
test "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$staged/Contents/Info.plist")" = "$version"
architectures="$(/usr/bin/lipo -archs "$staged/Contents/MacOS/KinoTix")"
case " $architectures " in *" arm64 "*) ;; *) exit 1 ;; esac
case " $architectures " in *" x86_64 "*) ;; *) exit 1 ;; esac
test ! -e "$backup" && test ! -L "$backup"
/bin/mv "$app" "$backup"
moved=1
/bin/mv "$staged" "$app"
/usr/bin/codesign --verify --deep --strict "$app"
committed=1
printf '%s\n' installed > "$status"
if [ "$relaunch" = 1 ]; then /usr/bin/open "$app"; fi
`

async function prepareInstall({ archive, appPath, manifest }) {
  if (process.platform !== 'darwin') throw Error('Das Mac-Update kann nur unter macOS installiert werden.')
  if (manifest?.appId !== APP_ID || !/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.test(manifest.version ?? '') ||
      !Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > MAX_ARCHIVE ||
      !/^[a-f0-9]{64}$/.test(manifest.sha256 ?? '')) throw Error('Ungültige Mac-Updatedaten.')
  const parent = await fsp.realpath(path.dirname(appPath))
  const original = path.join(parent, path.basename(appPath))
  const originalStat = await fsp.lstat(original)
  if (!original.endsWith('.app') || !originalStat.isDirectory() || originalStat.isSymbolicLink()) throw Error('Die installierte App ist kein schreibbares Programmpaket.')
  await fsp.access(parent, fs.constants.W_OK | fs.constants.X_OK)
  await fsp.access(original, fs.constants.W_OK | fs.constants.X_OK)
  const originalID = (await run('/usr/libexec/PlistBuddy', ['-c', 'Print :CFBundleIdentifier', path.join(original, 'Contents/Info.plist')])).stdout.trim()
  if (originalID !== APP_ID) throw Error('Die installierte App hat eine andere Kennung.')
  const stage = await fsp.mkdtemp(path.join(parent, '.kinotix-update-'))
  let launched = false
  let disposed = false
  try {
    await fsp.chmod(stage, 0o700)
    if ((await fsp.stat(stage)).dev !== originalStat.dev) throw Error('Das Update liegt auf einem anderen Laufwerk.')
    const copied = path.join(stage, 'payload.zip')
    const archiveStat = await fsp.lstat(archive)
    if (!archiveStat.isFile() || archiveStat.size !== manifest.size) throw Error('Die Mac-Updatedatei hat eine falsche Größe.')
    await fsp.copyFile(archive, copied, fs.constants.COPYFILE_EXCL)
    await fsp.chmod(copied, 0o600)
    const handle = await fsp.open(copied, fs.constants.O_RDONLY | fs.constants.O_NOFOLLOW)
    try {
      const stat = await handle.stat()
      if (!stat.isFile() || stat.size !== manifest.size) throw Error('Die Mac-Updatedatei wurde verändert.')
      const hash = createHash('sha256')
      for await (const chunk of handle.createReadStream({ autoClose: false })) hash.update(chunk)
      if (hash.digest('hex') !== manifest.sha256) throw Error('Die Prüfsumme des Mac-Updates stimmt nicht.')
      await inspectArchive(handle, stat.size)
    } finally { await handle.close() }
    const extracted = path.join(stage, 'extracted')
    await fsp.mkdir(extracted, { mode: 0o700 })
    await run('/usr/bin/ditto', ['-x', '-k', copied, extracted], { timeout: 120000, maxBuffer: 1024 * 1024 })
    const staged = path.join(extracted, ROOT)
    await verifyBundle(staged, manifest)
    await fsp.unlink(copied)
    const script = path.join(stage, 'install.sh')
    await fsp.writeFile(script, helper, { mode: 0o700, flag: 'wx' })
    const backup = path.join(stage, 'previous.app')
    const status = path.join(stage, 'status')
    return {
      launch({ pid, relaunch = false }) {
        if (disposed || launched || !Number.isSafeInteger(pid) || pid < 2 || typeof relaunch !== 'boolean') throw Error('Das Mac-Update kann nicht gestartet werden.')
        const child = spawn('/bin/sh', [script, original, staged, backup, `${originalStat.dev}:${originalStat.ino}`,
          manifest.version, String(pid), relaunch ? '1' : '0', status], { detached: true, stdio: 'ignore', cwd: stage,
          env: { PATH: '/usr/bin:/bin:/usr/sbin:/sbin' } })
        child.on('error', () => {})
        child.unref()
        if (!child.pid) throw Error('Der Mac-Installationshelfer konnte nicht gestartet werden.')
        launched = true
      },
      async dispose() {
        if (launched || disposed) return
        disposed = true
        await fsp.rm(stage, { recursive: true, force: true })
      },
    }
  } catch (error) {
    await fsp.rm(stage, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}

module.exports = { prepareInstall, inspectArchive }
