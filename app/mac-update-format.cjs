const { createPublicKey, verify } = require('node:crypto')

const APP_ID = 'de.kinotix.desktop'
const MANIFEST = 'kinotix-macos-universal.json'
const SIGNATURE = MANIFEST + '.sig'
const MAX_ARCHIVE = 1024 * 1024 * 1024
const MAX_MANIFEST = 64 * 1024
const manifestFields = ['schema', 'appId', 'platform', 'arch', 'version', 'file', 'size', 'sha256']

function versionParts(value) {
  return typeof value === 'string' && value.trim() === value && value.length <= 32
    ? /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(value)?.slice(1).map(BigInt)
    : undefined
}

function newerVersion(candidate, current) {
  const next = versionParts(candidate)
  const previous = versionParts(current)
  if (!next || !previous) return false
  const differingPart = next.findIndex((part, index) => part !== previous[index])
  return differingPart >= 0 && next[differingPart] > previous[differingPart]
}

function archiveName(version) {
  if (!versionParts(version)) throw Error('Ungültige Update-Version.')
  return 'KinoTix-' + version + '-macOS-universal.zip'
}

function decodeBase64(value, length) {
  if (typeof value !== 'string' || value.length !== Math.ceil(length / 3) * 4) throw Error('Ungültige Signaturdaten.')
  const bytes = Buffer.from(value, 'base64')
  if (bytes.length !== length || bytes.toString('base64') !== value) throw Error('Ungültige Signaturdaten.')
  return bytes
}

function updateConfig(config) {
  const { repository, publicKey } = config ?? {}
  if (typeof repository !== 'string' || repository.trim() !== repository ||
      !/^[a-z\d](?:[a-z\d-]{0,37}[a-z\d])?\/[a-z\d._-]{1,100}$/i.test(repository) ||
      /\/\.{1,2}$/.test(repository)) throw Error('Ungültiges Update-Repository.')
  const bytes = decodeBase64(publicKey, 44)
  const key = createPublicKey({ key: bytes, format: 'der', type: 'spki' })
  if (key.asymmetricKeyType !== 'ed25519' || !key.export({ format: 'der', type: 'spki' }).equals(bytes)) {
    throw Error('Ungültiger Update-Schlüssel.')
  }
  return { repository, key }
}

function validateManifest(manifest, version) {
  if (!manifest || typeof manifest !== 'object' || Array.isArray(manifest) ||
      Object.keys(manifest).length !== manifestFields.length ||
      manifestFields.some(field => !Object.hasOwn(manifest, field)) ||
      manifest.schema !== 1 || manifest.appId !== APP_ID || manifest.platform !== 'darwin' ||
      manifest.arch !== 'universal' || manifest.version !== version || manifest.file !== archiveName(version) ||
      !Number.isSafeInteger(manifest.size) || manifest.size < 1 || manifest.size > MAX_ARCHIVE ||
      typeof manifest.sha256 !== 'string' || manifest.sha256.length !== 64 || !/^[a-f0-9]{64}$/.test(manifest.sha256)) {
    throw Error('Das Update-Manifest passt nicht zur App.')
  }
  return manifest
}

function verifiedManifest(bytes, signature, key, version) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 1 || bytes.length > MAX_MANIFEST ||
      typeof signature !== 'string' || signature.length > 256 ||
      key?.type !== 'public' || key.asymmetricKeyType !== 'ed25519' ||
      !verify(null, bytes, key, decodeBase64(signature.trim(), 64))) throw Error('Ungültige Update-Signatur.')
  return validateManifest(JSON.parse(bytes.toString('utf8')), version)
}

module.exports = { APP_ID, MANIFEST, SIGNATURE, archiveName, newerVersion, updateConfig, validateManifest, verifiedManifest }
