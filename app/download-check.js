// Decode locally with the same media stack as the player. Keep only a small still.
async function inspectVideo(url) {
  const video = document.createElement('video')
  video.muted=true
  video.preload='auto'
  const wait = event=>new Promise((resolve,reject)=>{
    video.onerror=()=>reject(Error('Video nicht lesbar'))
    video.addEventListener(event,resolve,{once:true})
  })
  try {
    const ready=wait('loadeddata')
    video.src=url
    await ready
    const {duration,videoWidth:width,videoHeight:height}=video
    if (!height || !width || !Number.isFinite(duration) || duration<=0) throw Error('Videodaten fehlen')
    const result={duration,height}
    try {
      const frame=wait('seeked')
      video.currentTime=Math.min(75,duration*.15)
      await frame
      const canvas=document.createElement('canvas')
      canvas.width=288
      canvas.height=162
      const scale=Math.max(canvas.width/width,canvas.height/height)
      const w=width*scale, h=height*scale
      canvas.getContext('2d').drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h)
      result.still=canvas.toDataURL('image/jpeg',.74)
    } catch { /* Playback is independent of preview availability. */ }
    return result
  } finally { video.removeAttribute('src'); video.load() }
}
