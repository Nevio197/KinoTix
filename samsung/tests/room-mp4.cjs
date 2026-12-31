'use strict'
const assert=require('node:assert/strict')
const fs=require('node:fs')
const path=require('node:path')
const {tmpdir}=require('node:os')
const {execFileSync}=require('node:child_process')

// Use ordinary MP4 containers and verify the actual streams independently.
function generate(name,seconds){
  const dir=fs.mkdtempSync(path.join(tmpdir(),'kinotix-room-video-'))
  try{
    const audio=name==='audio'
    const source=audio?'sine=frequency=660:sample_rate=48000':'testsrc2=size=128x72:rate=5'
    const options=audio?['-vn','-c:a','aac','-b:a','32k']:['-an','-c:v','libx264','-preset','ultrafast','-g','5']
    const file=path.join(dir,name+'.mp4')
    execFileSync('ffmpeg',['-v','error','-nostdin','-f','lavfi','-i',source+':duration='+seconds,
      '-threads','1',...options,'-movflags','+faststart',file])
    const info=JSON.parse(execFileSync('ffprobe',['-v','error','-show_entries','stream=codec_type:format=duration',
      '-of','json',file]))
    assert.deepEqual(info.streams.map(row=>row.codec_type),[name])
    assert.ok(Math.abs(Number(info.format.duration)-seconds)<.05)
    return fs.readFileSync(file)
  }finally{fs.rmSync(dir,{recursive:true,force:true})}
}

async function serve(page,movies,requests=[]){
  await page.route('https://media.example.org/*.mp4',route=>{
    const file=path.basename(new URL(route.request().url()).pathname)
    const bytes=movies.get(file)
    requests.push(file)
    const range=/^bytes=(\d+)-(\d*)$/.exec(route.request().headers().range||'')
    const start=Number(range?.[1]||0),end=Math.min(bytes.length-1,Number(range?.[2]||bytes.length-1))
    const headers={'content-type':'video/mp4','accept-ranges':'bytes'}
    if(range)headers['content-range']='bytes '+start+'-'+end+'/'+bytes.length
    return route.fulfill({status:range?206:200,headers,body:bytes.subarray(start,end+1)})
  })
}

module.exports={generate,serve}
