const {https,decodeTitle}=require('./catalog-format.cjs')

// Keep hosts learned from an explicit CDN response scoped to this playback.
function approvedHandoff(from,to,status) {
  if (status!==302) return false
  try {
    const source=https(from),target=https(to)
    return !source.port && !target.port && /^(?:www\.)?incvideo1\.online$/.test(source.hostname) &&
      /^[a-z]\d{1,4}\.filevideo1\.com$/.test(target.hostname)
  } catch {return false}
}
function playbackNetwork(info,catalog) {
  const id=info.title.playbackCatalogId || decodeTitle(info.title.url)?.id
  const hosts=new Set(id && catalog.records().find(r=>r.id===id)?.source.mediaHosts || [])
  const original=new URL(info.mediaURL)
  function allowed(d) {
    if ((d.webContentsId ?? d.webContents?.id)!==info.contents.id || original.protocol!=='https:') return false
    try {
      const target=https(d.url)
      if (target.origin===original.origin || !target.port && hosts.has(target.hostname)) return true
      // Direct library links are user-selected, outside a catalog. Keep
      // their HTTPS byte redirects, but never arbitrary HLS XHR origins.
      return !id && d.resourceType==='media'
    } catch { return false }
  }
  function redirect(d) {
    if(allowed(d) && approvedHandoff(d.url,d.redirectURL,d.statusCode)) hosts.add(https(d.redirectURL).hostname)
  }
  return {allowed,redirect}
}
module.exports={playbackNetwork,approvedHandoff}
