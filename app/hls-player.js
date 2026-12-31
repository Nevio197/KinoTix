// HLS.js owns adaptive buffering and level selection for VOD playlists.
// Progressive-file switching stays disabled for the lifetime of this element.
function hlsPlayer(url,video,render,input={}) {
  if((!input.hls && !/\.m3u8$/i.test(url.pathname)) || url.protocol!=='https:')return null
  if(!window.Hls?.isSupported())return null
  video.dataset.adaptive='true'
  const hls=new Hls({enableWorker:false,autoStartLoad:false,lowLatencyMode:false,maxBufferLength:32,maxMaxBufferLength:60,
    abrBandWidthFactor:.84,abrBandWidthUpFactor:.65,backBufferLength:35,debug:false,
    xhrSetup(xhr,address){
      const target=new URL(address)
      if(target.protocol!=='https:' || target.username || target.password) throw Error('Ungültiger Stream.')
      xhr.withCredentials=false
    }})
  let manual=-1
  hls.on(Hls.Events.MANIFEST_PARSED,()=>{
    if (input.height>0) {
      manual=hls.levels.findIndex(level=>level.height===input.height)
      if (manual<0) {video.dataset.streamError='true';return}
      hls.startLevel=manual
      hls.loadLevel=manual
    }
    // Start near the target segment instead of downloading the beginning
    // and discarding it on every late join, source switch or resume.
    const position=Number.isFinite(input.resumePosition)?input.resumePosition:0
    const length=hls.levels[manual<0?0:manual]?.details?.totalduration
    hls.startLoad(position>0 && (!length || position<length)?position:-1)
  })
  const redraw=()=>{video.dataset.bandwidth=String(hls.bandwidthEstimate||0);render()}
  for(const name of ['MANIFEST_PARSED','LEVEL_SWITCHED','AUDIO_TRACKS_UPDATED','SUBTITLE_TRACKS_UPDATED',
    'AUDIO_TRACK_SWITCHED','SUBTITLE_TRACK_SWITCH','FRAG_BUFFERED']) hls.on(Hls.Events[name],redraw)
  hls.on(Hls.Events.ERROR,(_,data)=>{if(data.fatal) video.dataset.streamError='true'})
  hls.on(Hls.Events.MEDIA_ATTACHED,()=>hls.loadSource(url.href))
  hls.attachMedia(video)
  window.addEventListener('pagehide',()=>hls.destroy(),{once:true})
  const labels=tracks=>tracks.map((t,i)=>({language:t.lang || '',label:t.name || '',index:i}))
  return {
    get heights(){return hls.levels.map(l=>l.height || 0)},
    get current(){return hls.currentLevel},
    get manual(){return manual},
    choose(value){
      if(!Number.isInteger(value) || value<-1 || value>=hls.levels.length)return false
      manual=value
      hls.nextLevel=value
      redraw()
      return true
    },
    get audio(){return labels(hls.audioTracks)},
    get selected(){return hls.audioTrack},
    audioIndex(i){if(hls.audioTracks[i]) hls.audioTrack=i},
    get subtitles(){return labels(hls.subtitleTracks)},
    get subtitleIndex(){return hls.subtitleTrack},
    caption(i){hls.subtitleTrack=i;hls.subtitleDisplay=i>=0}
  }
}
