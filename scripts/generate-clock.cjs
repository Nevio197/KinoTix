// Deterministic picture labels for local playback tests. The top strip contains
// 14 binary digits (little endian) and white/black check patches. No user media.
const {execFileSync}=require('node:child_process')
const path=require('node:path')
execFileSync('ffmpeg',['-v','error','-threads','1','-filter_threads','1','-f','lavfi','-i','anullsrc=r=44100:cl=mono',
  '-t','660','-vn','-c:a','aac','-b:a','32k','-map_metadata','-1','-movflags','+faststart',
  '-n',path.join(__dirname,'clock-audio.mp4')],{stdio:'inherit'})
const filter=['drawbox=x=570:y=10:w=30:h=30:color=white:t=fill']
for (let i=0;i<14;i++) filter.push("drawbox=x="+(10+i*40)+":y=10:w=30:h=30:color=white:t=fill:enable='mod(floor(n/"+(2**i)+"),2)'")
execFileSync("ffmpeg",['-v','error','-threads','1','-filter_threads','1','-f','lavfi','-i','color=color=black:s=640x360:r=24:d=660',
  '-vf',filter.join(','),'-an','-c:v','libx264','-preset','veryfast','-threads','1','-g','48','-crf','16','-pix_fmt','yuv420p',
  '-movflags','+faststart','-n',path.join(__dirname,'clock-24.mp4')],{stdio:'inherit'})

execFileSync('ffmpeg',['-v','error','-threads','1','-i','clock-24.mp4','-c','copy','-hls_time','2',
  '-hls_playlist_type','vod','-hls_list_size','0','-hls_flags','single_file','-hls_segment_filename',
  'clock-hls.mpegts','-n','clock-hls.m3u8'],{cwd:__dirname,stdio:'inherit'})
