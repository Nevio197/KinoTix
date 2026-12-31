// Run seed and upgrade with the same temporary QA_UPGRADE_DIR. On Windows,
// install each build first. On Mac supply the extracted package's Resources.
const fs=require('node:fs')
const path=require('node:path')
const {execFileSync}=require('node:child_process')
const assert=require('node:assert/strict')
const {electronVersion}=require('../windows/build-config.cjs')
const {extractFile}=require('../windows/node_modules/@electron/asar')
const mode=process.argv[2]
const dir=process.env.QA_UPGRADE_DIR
const windows=process.platform==='win32'
const root=path.resolve(__dirname,'..')
assert(dir && path.isAbsolute(dir) && path.basename(dir).startsWith('kt-upgrade-'))
assert(['seed','upgrade','pair'].includes(mode))
const resources=windows?path.join(process.env.LOCALAPPDATA,'Programs','KinoTix','resources'):process.env.KT_RESOURCES
const asar=path.join(resources,'app.asar')
const version=JSON.parse(extractFile(asar,'package.json')).version
const previous=process.env.QA_PREVIOUS || '0.4.11'
assert(['0.4.11','0.5.0','0.5.1','0.5.2','0.5.3','0.5.4'].includes(previous))
assert.equal(version,mode==='seed'?previous:require('../app/package.json').version)
const live=mode==='pair'
const env={...process.env,QA_VIDEO:path.join(resources,'assets','startup-intro.mp4'),KT_PACKAGE:asar,
  QA_RESULT:path.join(dir,live?'windows.json':mode+'.txt')}
delete env.QA_OUT
delete env.QA_INVITE_PATH
if (live) assert(env.KINOTIX_QA_SESSION)
else {
  env.QA_UPGRADE='1'
  delete env.KINOTIX_QA_SESSION
  delete env.QA_RESTART
  if (mode==='upgrade') env.QA_RESTART='1'
}
delete process.env.KINOTIX_QA_SESSION
async function run(){
  fs.mkdirSync(dir,{recursive:true})
  const runtime=path.join(dir,'runtime')
  if (windows && mode==='seed') {
    const {downloadArtifact}=require('../windows/node_modules/@electron/get')
    const zip=await downloadArtifact({version:electronVersion,artifactName:'electron',arch:'x64'})
    fs.mkdirSync(runtime)
    execFileSync(path.join(process.env.SystemRoot,'System32','tar.exe'),['-xf',zip],{cwd:runtime})
  }
  const exe=windows?path.join(runtime,'electron.exe'):process.env.ELECTRON
  const script=live?'room-pair':'downloads'
  const profile=path.join(dir,live?'kt-pair-win':'legacy')
  console.log('Checking',process.platform,version,mode)
  execFileSync(exe,['--user-data-dir='+profile,'--mute-audio','--disable-gpu',
    path.join(__dirname,script+'.electron.cjs')],{cwd:root,env,stdio:'inherit',timeout:live?850000:160000})
  const output=fs.readFileSync(env.QA_RESULT,'utf8')
  if (live) assert(JSON.parse(output).samples.length>=100)
  else assert.equal(output,'OK '+process.platform+' '+electronVersion)
}
run().catch(error=>{console.error(error.message.slice(0,200));process.exitCode=1})
