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
    // A decoder error on the sample frame makes this file unusable. Only
    // creation of the optional cover image may fail independently.
    async function sample(position) {
      const frame=wait('seeked')
      video.currentTime=position
      await frame
      // On a truncated local MP4 Chromium can still report the requested
      // timestamp, HAVE_ENOUGH_DATA and a complete buffered range, but
      // has already reached the actual end of the video.
      if(video.error || video.readyState<2 || !video.videoWidth || !video.videoHeight ||
          video.ended && duration-position>1) throw Error('Videobild nicht lesbar')
    }
    await sample(Math.min(75,duration*.15))
    try {
      const canvas=document.createElement('canvas')
      canvas.width=288
      canvas.height=162
      const scale=Math.max(canvas.width/width,canvas.height/height)
      const w=width*scale, h=height*scale
      canvas.getContext('2d').drawImage(video,(canvas.width-w)/2,(canvas.height-h)/2,w,h)
      result.still=canvas.toDataURL('image/jpeg',.74)
    } catch { /* Playback is independent of preview availability. */ }
    if(duration>=3) await sample(Math.min(duration-1.1,duration*.95))
    return result
  } finally { video.removeAttribute('src'); video.load() }
}
