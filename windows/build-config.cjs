const localMac = process.platform === 'darwin' && process.env.KINOTIX_MAC_LOCAL === '1'
const privateMac = process.platform === 'darwin' && process.env.KINOTIX_MAC_GITHUB === '1'
const repository = localMac || privateMac ? undefined : process.env.KINOTIX_PUBLIC_REPOSITORY
if (privateMac) {
  require('../app/mac-update-format.cjs').updateConfig(require('../app/mac-update.json'))
}
if (repository && !/^[\w.-]+\/[\w.-]+$/.test(repository)) {
  throw Error('KINOTIX_PUBLIC_REPOSITORY muss OWNER/REPO enthalten.')
}
const [owner,repo] = repository?.split('/') ?? []
const publisher = process.env.KINOTIX_WINDOWS_PUBLISHER?.trim()
if (repository && process.platform==='win32' && !publisher) throw Error('KINOTIX_WINDOWS_PUBLISHER fehlt.')

module.exports = {
  appId:'de.kinotix.desktop',
  protocols:[{name:'KinoTix Together',schemes:['kinotix']}],
  productName:'KinoTix',
  electronVersion:'45.3.2',
  directories:{app:'../app',output:'../dist'},
  forceCodeSigning:Boolean(repository),
  files:privateMac ? ['**/*','!**/*.{pem,key,p8,p12,pfx}'] : ['**/*','!mac-update.json'],
  publish:repository ? [{provider:'github',owner,repo,private:false}] : null,
  extraResources:[{from:'../assets/startup-intro.mp4',to:'assets/startup-intro.mp4'}],
  win:{
    icon:'../assets/KinoTix.png',
    target:'nsis',
    artifactName:'KinoTix-${version}-Windows-${arch}-Setup.${ext}',
    ...(publisher ? {signtoolOptions:{publisherName:[publisher]}} : {}),
  },
  nsis:{oneClick:false,allowElevation:false,createDesktopShortcut:false,deleteAppDataOnUninstall:false},
  mac:{
    icon:'../assets/KinoTix.icns',
    target:['dmg','zip'],
    category:'public.app-category.entertainment',
    extendInfo:{NSLocalNetworkUsageDescription:'KinoTix sucht auf Wunsch nach Fernsehern in deinem lokalen Netzwerk, um Videos dort abzuspielen.'},
    hardenedRuntime:Boolean(repository || privateMac),
    notarize:Boolean(repository),
    ...(!repository ? {identity:'-'} : {}),
    artifactName:'KinoTix-${version}-macOS-${arch}.${ext}',
  },
}
