const path = require('node:path')
const {WebContentsView} = require('electron')
const {checkExtent}=require('./media-extent.cjs')

async function inspect(url, signal) {
  signal.throwIfAborted()
  await checkExtent(new URL(url),signal)
  signal.throwIfAborted()
  const view=new WebContentsView({webPreferences:{
    sandbox:true,contextIsolation:true,nodeIntegration:false,backgroundThrottling:false,
    partition:'kino-download-check',
  }})
  const contents=view.webContents
  contents.setAudioMuted(true)
  contents.setWindowOpenHandler(()=>({action:'deny'}))
  contents.on('will-navigate',event=>event.preventDefault())
  const limit=AbortSignal.any([signal,AbortSignal.timeout(15000)])
  let stop
  const aborted=new Promise((_,reject)=>{
    stop=()=>reject(limit.reason)
    limit.addEventListener('abort',stop,{once:true})
  })
  try {
    limit.throwIfAborted()
    await Promise.race([contents.loadFile(path.join(__dirname,'download-check.html')),aborted])
    return await Promise.race([contents.executeJavaScript('inspectVideo('+JSON.stringify(url)+')'),aborted])
  } finally {
    limit.removeEventListener('abort',stop)
    if (!contents.isDestroyed()) contents.close()
  }
}
module.exports={inspect}
