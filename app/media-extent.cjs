const {open}=require('node:fs/promises')

// A fast-start MP4 can expose its full duration and early frames even when
// the last bytes are missing. Check declared top-level box boundaries, not
// the payload. Unknown containers still go through the actual decoder.
async function checkExtent(file,signal) {
  const handle=await open(file,'r')
  try {
    const {size}=await handle.stat()
    const header=Buffer.alloc(16)
    let offset=0
    for(let i=0;i<256 && offset+8<=size;i++) {
      signal?.throwIfAborted()
      const {bytesRead}=await handle.read(header,0,16,offset)
      if(bytesRead<8) break
      const kind=header.toString('latin1',4,8)
      if(i===0 && kind!=='ftyp') break
      const length=header.readUInt32BE(0)
      if(length===0) break // extends to EOF
      const wide=length===1
      if(wide && bytesRead<16) throw Error('Videodatei unvollständig')
      const bytes=wide?Number(header.readBigUInt64BE(8)):length
      if(bytes<(wide?16:8) || bytes>size-offset) {
        if(['ftyp','moov','moof','mdat'].includes(kind)) throw Error('Videodatei unvollständig')
        break
      }
      offset+=bytes
    }
  } finally { await handle.close() }
}
module.exports={checkExtent}
