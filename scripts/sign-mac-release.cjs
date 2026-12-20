const fs = require('node:fs')
const path = require('node:path')
const { createHash, createPrivateKey, createPublicKey, sign } = require('node:crypto')
const { APP_ID, MANIFEST, SIGNATURE, archiveName, updateConfig, validateManifest } = require('../app/mac-update-format.cjs')

async function main() {
  const [archive, privateKeyFile, extra] = process.argv.slice(2)
  if (!archive || !privateKeyFile || extra) throw Error('Usage: node scripts/sign-mac-release.cjs <archive.zip> <private-key.pem>')
  const { version } = require('../app/package.json')
  const file = archiveName(version)
  const entry = fs.lstatSync(archive)
  if (path.basename(archive) !== file || !entry.isFile()) throw Error('Archive name does not match the app version.')
  const config = updateConfig(require('../app/mac-update.json'))
  const privateKey = createPrivateKey(fs.readFileSync(privateKeyFile))
  if (privateKey.asymmetricKeyType !== 'ed25519' || !createPublicKey(privateKey).equals(config.key)) {
    throw Error('Release key does not match the update key configured for the build.')
  }

  const fields = { schema:1, appId:APP_ID, platform:'darwin', arch:'universal', version, file }
  // Reject empty or oversized input before reading it, then detect growth during hashing.
  validateManifest({ ...fields, size:entry.size, sha256:'0'.repeat(64) }, version)
  const hash = createHash('sha256')
  let size = 0
  for await (const chunk of fs.createReadStream(archive)) {
    size += chunk.length
    if (size > entry.size) throw Error('Archive changed while signing.')
    hash.update(chunk)
  }
  if (size !== entry.size) throw Error('Archive changed while signing.')
  const manifest = validateManifest({ ...fields, size, sha256:hash.digest('hex') }, version)
  const bytes = Buffer.from(JSON.stringify(manifest, null, 2) + '\n')
  const signature = sign(null, bytes, privateKey).toString('base64') + '\n'
  const directory = path.dirname(archive)
  fs.writeFileSync(path.join(directory, MANIFEST), bytes)
  fs.writeFileSync(path.join(directory, SIGNATURE), signature)
  console.log('Signed macOS update manifest for ' + version)
}

main().catch(error => {
  console.error(error.message)
  process.exitCode = 1
})
