// Check the packaged Windows player before publishing. On macOS use an
// existing Electron binary and optionally point KT_PACKAGE at the app.asar.
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const {execFileSync} = require('node:child_process')
const assert = require('node:assert/strict')
const root = path.resolve(__dirname, '..')
const windows = process.platform === 'win32'
const {electronVersion} = require('../windows/build-config.cjs')

async function check(qa) {
  const tests = fs.readdirSync(__dirname)
    .filter(file => file.endsWith('.test.cjs') && (!windows || !file.startsWith('mac-')))
    .map(file => path.join(__dirname, file))
  execFileSync(process.execPath, ['--test', ...tests], {cwd:root, stdio:'inherit'})

  let electron = process.env.ELECTRON
  const env = {...process.env, QA_VIDEO:path.join(root,'assets','startup-intro.mp4')}
  delete env.QA_RESTART
  delete env.QA_OUT
  if (windows) {
    const resources = path.join(root,'dist','win-unpacked','resources')
    env.KT_PACKAGE = path.join(resources,'app.asar')
    env.QA_VIDEO = path.join(resources,'assets','startup-intro.mp4')
    const {extractFile} = require('../windows/node_modules/@electron/asar')
    assert.equal(JSON.parse(extractFile(env.KT_PACKAGE,'package.json')).version,require('../app/package.json').version)
    if (process.env.GITHUB_ACTIONS === 'true') {
      const embedded = JSON.parse(extractFile(env.KT_PACKAGE,'windows-update.json'))
      assert.deepEqual(embedded, require('../app/windows-update.json'))
      require('../app/windows-update-format.cjs').updateConfig(embedded)
    }
    const {downloadArtifact} = require('../windows/node_modules/@electron/get')
    const zip = await downloadArtifact({version:electronVersion,artifactName:'electron',arch:'x64'})
    const runtime = path.join(qa,'runtime')
    fs.mkdirSync(runtime)
    // Git Bash also provides GNU tar, which treats a drive letter as a remote host.
    const tar = path.join(process.env.SystemRoot, 'System32', 'tar.exe')
    execFileSync(tar,['-xf',zip],{cwd:runtime,stdio:'inherit'})
    electron = path.join(runtime,'electron.exe')
  }
  assert(electron, 'Set ELECTRON to the matching Electron executable.')
  function run(script, profile, expected) {
    env.QA_RESULT = path.join(qa,script+(env.QA_RESTART ? '-restart' : '')+'.txt')
    execFileSync(electron, [
      '--user-data-dir='+path.join(qa,profile),'--mute-audio','--disable-gpu',
      path.join(__dirname,script+'.electron.cjs'),
    ],{cwd:root,env,timeout:script==='quality'?210000:110000,stdio:'inherit'})
    const result = fs.readFileSync(env.QA_RESULT,'utf8')
    assert.equal(result,expected+' '+process.platform+' '+electronVersion)
    console.log('Verified',script,env.QA_RESTART ? 'after restart' : 'first run',result)
  }
  run('catalog-fetch','network','Katalogtest bestanden')
  run('experience','features','Erlebnis OK')
  run('room-picture','room-picture-player','OK')
  if (env.KT_STREAMS) run('quality','qual-test-player','OK')
  run('downloads','profile','OK')
  env.QA_RESTART = '1'
  run('downloads','profile','OK')
}
const qa = fs.mkdtempSync(path.join(os.tmpdir(),'kt-'))
check(qa).catch(error => {
  console.error(error.stdout || '', error.message)
  process.exitCode = 1
}).finally(()=>fs.rmSync(qa,{recursive:true,force:true,maxRetries:5}))
