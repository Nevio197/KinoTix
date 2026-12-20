const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const { spawnSync } = require('node:child_process')
const { createHash, createPrivateKey, sign } = require('node:crypto')
const { APP_ID, MANIFEST, SIGNATURE, archiveName, newerVersion, updateConfig,
  validateManifest, verifiedManifest } = require('../app/mac-update-format.cjs')

// Public RFC 8032 section 7.1 test vectors; these are never release credentials.
const publicDER = raw => Buffer.from('302a300506032b6570032100' + raw, 'hex').toString('base64')
const publicKey = publicDER('d75a980182b10ab7d54bfed3c964073a0ee172f3daa62325af021a68f707511a')
const otherPublicKey = publicDER('3d4017c3e843895a92b70aa74d1b7ebc9c982ccf2ec4968cc0cd55f12af4660c')
const privateKey = createPrivateKey({ type:'pkcs8', format:'der', key:Buffer.from(
  '302e020100300506032b657004220420' + '9d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex') })
const config = { repository:'example/KinoTix', publicKey }
const { key } = updateConfig(config)
const version = '1.2.3'
const manifest = { schema:1, appId:APP_ID, platform:'darwin', arch:'universal', version,
  file:archiveName(version), size:123, sha256:'0123456789abcdef'.repeat(4) }
const bytes = value => Buffer.from(JSON.stringify(value, null, 2) + '\n')
const signature = data => sign(null, data, privateKey).toString('base64')

test('Mac channel has exact universal archive and manifest names', () => {
  assert.equal(APP_ID, 'de.kinotix.desktop')
  assert.equal(MANIFEST, 'kinotix-macos-universal.json')
  assert.equal(SIGNATURE, MANIFEST + '.sig')
  assert.equal(archiveName('0.4.4'), 'KinoTix-0.4.4-macOS-universal.zip')
  assert.equal(archiveName('0.0.0'), 'KinoTix-0.0.0-macOS-universal.zip')
})

test('stable three-part versions compare without precision loss', () => {
  for (const [candidate, current] of [['1.2.4','1.2.3'], ['1.10.0','1.9.9'], ['2.0.0','1.99.99'],
    ['9007199254740993.0.0','9007199254740992.0.0']]) assert.equal(newerVersion(candidate, current), true)
  for (const [candidate, current] of [['1.2.3','1.2.3'], ['1.2.2','1.2.3'], ['1.99.9','2.0.0']]) {
    assert.equal(newerVersion(candidate, current), false)
  }
  const invalid = ['1.2','1.2.3.4','v1.2.3','mac-v1.2.3','01.2.3','1.02.3','1.2.03',
    '-1.2.3','1.2.3-beta.1','1.2.3+build','1.2.3\n','1.2.3/zip','9'.repeat(33)+'.0.0',null,1]
  for (const value of invalid) {
    assert.throws(() => archiveName(value))
    assert.equal(newerVersion(value, version), false)
    assert.equal(newerVersion(version, value), false)
  }
})

test('configuration pins canonical Ed25519 SPKI and one GitHub repository', () => {
  assert.equal(key.asymmetricKeyType, 'ed25519')
  assert.equal(updateConfig(config).repository, config.repository)
  assert.equal(key.export({type:'spki',format:'der'}).length, 44)
  for (const repository of ['', 'https://github.com/example/repo','/example/repo','example/repo/path',
    'example/..','example/.','example repo/test','example/repo?x','-example/repo','example-/repo',
    'example/repo#tag','example\\repo','example/repo\n','example/repo\u2028',null]) {
    assert.throws(() => updateConfig({...config, repository}))
  }
  for (const data of ['', publicKey.slice(0,-1), publicKey+'\n', publicKey.replace(/=$/,''),
    Buffer.alloc(44).toString('base64'), Buffer.from(publicKey,'base64').toString('base64url'), null]) {
    assert.throws(() => updateConfig({...config, publicKey:data}))
  }
  const x25519 = Buffer.from('302a300506032b656e032100' + '01'.repeat(32), 'hex').toString('base64')
  assert.throws(() => updateConfig({...config, publicKey:x25519}))
})

test('manifest binds exact platform, app, version, filename, digest and bounded size', () => {
  assert.equal(validateManifest(manifest, version), manifest)
  assert.equal(validateManifest({...manifest,size:1}, version).size, 1)
  assert.equal(validateManifest({...manifest,size:1024**3}, version).size, 1024**3)
  const invalid = [null, [], {}, {...manifest,extra:true}, {...manifest,schema:2}, {...manifest,schema:'1'},
    {...manifest,appId:'de.other.desktop'}, {...manifest,platform:'win32'}, {...manifest,arch:'arm64'},
    {...manifest,version:'1.2.4'}, {...manifest,version:'1.2.3-beta'}, {...manifest,file:'../'+manifest.file},
    {...manifest,file:'https://example.test/'+manifest.file}, {...manifest,file:manifest.file.toLowerCase()},
    {...manifest,file:'KinoTix-1.2.3-Windows-x64-Setup.exe'}, {...manifest,size:0}, {...manifest,size:-1},
    {...manifest,size:1024**3+1}, {...manifest,size:1.5}, {...manifest,size:'123'}, {...manifest,size:NaN},
    {...manifest,sha256:manifest.sha256.toUpperCase()}, {...manifest,sha256:'0'.repeat(63)},
    {...manifest,sha256:'g'.repeat(64)}, {...manifest,sha256:manifest.sha256+'\n'}]
  for (const value of invalid) assert.throws(() => validateManifest(value, version))
  assert.throws(() => validateManifest(manifest, '1.2.4'))
  assert.throws(() => validateManifest(manifest, 'mac-v1.2.3'))
})

test('signature authenticates full original bytes before parsing or accepting metadata', () => {
  const data = bytes(manifest)
  const signed = signature(data)
  assert.deepEqual(verifiedManifest(data, signed+'\n', key, version), manifest)
  assert.throws(() => verifiedManifest(Buffer.concat([data,Buffer.from(' ')]), signed, key, version))
  assert.throws(() => verifiedManifest(bytes({...manifest,sha256:'0'.repeat(64)}), signed, key, version))
  assert.throws(() => verifiedManifest(data, signed, updateConfig({...config,publicKey:otherPublicKey}).key, version))
  assert.throws(() => verifiedManifest(data, signed, key, '1.2.4'))
  assert.throws(() => verifiedManifest(data, signed, privateKey, version))
  for (const bad of ['', signed.slice(0,-1), signed.slice(0,-3)+'B==', Buffer.alloc(64).toString('base64'),
    signed+'x'.repeat(257), undefined]) assert.throws(() => verifiedManifest(data, bad, key, version))
  for (const bad of [Buffer.alloc(0), Buffer.alloc(65537), data.toString('utf8'), null]) {
    assert.throws(() => verifiedManifest(bad, signed, key, version))
  }
  for (const invalid of [{...manifest,platform:'win32'}, {...manifest,file:'../archive.zip'}]) {
    const payload = bytes(invalid)
    assert.throws(() => verifiedManifest(payload, signature(payload), key, version))
  }
  const invalidJSON = Buffer.from('{')
  assert.throws(() => verifiedManifest(invalidJSON, signature(invalidJSON), key, version))
})

test('release CLI signs an isolated fixture and rejects keys, paths and invalid sizes', () => {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'kinotix-mac-format-'))
  try {
    fs.mkdirSync(path.join(directory, 'app'))
    fs.mkdirSync(path.join(directory, 'scripts'))
    for (const file of ['app/mac-update-format.cjs','scripts/sign-mac-release.cjs']) {
      fs.copyFileSync(path.join(__dirname,'..',file),path.join(directory,file))
    }
    fs.writeFileSync(path.join(directory,'app/package.json'),JSON.stringify({version}))
    const settings = path.join(directory,'app/mac-update.json')
    fs.writeFileSync(settings,JSON.stringify(config))
    const pem = path.join(directory,'public-rfc8032-test-vector.pem')
    fs.writeFileSync(pem,privateKey.export({type:'pkcs8',format:'pem'}),{mode:0o600})
    const archive = path.join(directory,archiveName(version))
    const payload = Buffer.from('Synthetic archive data; installer validates ZIP independently.\n')
    fs.writeFileSync(archive,payload)
    const script = path.join(directory,'scripts/sign-mac-release.cjs')
    const run = (...args) => spawnSync(process.execPath,[script,...args],{encoding:'utf8',timeout:10000})
    const result = run(archive,pem)
    assert.equal(result.status,0,result.stderr)
    const data = fs.readFileSync(path.join(directory,MANIFEST))
    const signed = fs.readFileSync(path.join(directory,SIGNATURE),'utf8')
    const checked = verifiedManifest(data,signed,key,version)
    assert.equal(checked.size,payload.length)
    assert.equal(checked.sha256,createHash('sha256').update(payload).digest('hex'))
    assert.equal(run().status,1)
    assert.equal(run(archive,pem,'extra').status,1)
    const wrongName = path.join(directory,'wrong.zip')
    fs.writeFileSync(wrongName,payload)
    assert.equal(run(wrongName,pem).status,1)
    fs.writeFileSync(settings,JSON.stringify({...config,publicKey:otherPublicKey}))
    assert.match(run(archive,pem).stderr,/does not match/)
    fs.writeFileSync(settings,JSON.stringify(config))
    fs.truncateSync(archive,0)
    assert.equal(run(archive,pem).status,1)
    fs.truncateSync(archive,1024**3+1)
    assert.equal(run(archive,pem).status,1)
    fs.unlinkSync(archive)
    fs.symlinkSync(wrongName,archive)
    assert.equal(run(archive,pem).status,1)
  } finally { fs.rmSync(directory,{recursive:true,force:true}) }
})
