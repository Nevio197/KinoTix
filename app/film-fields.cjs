// Only factual title fields are imported. Never treat a page's main video,
// og:video or a link supplied with a media list as an identified trailer.
const text=(v,max)=>typeof v==='string' ? v.replace(/[\u0000-\u001f\u007f]+/g,' ').trim().slice(0,max) : ''
const runtime=v=>Number.isFinite(Number(v)) && +v>0 && +v<=1440 ? +v : undefined
function trackData(row) {
  const fields={}
  const language=text(Array.isArray(row?.language)?row.language.join(', '):row?.language,90)
  const edition=text(row?.edition,80)
  if(language) fields.language=language
  if(edition) fields.edition=edition
  return fields
}
function filmFields(row) {
  const fields=trackData(row)
  if(row?.identityConflict===true) fields.identityConflict=true
  if(Number.isInteger(+row?.year) && +row.year>=1888 && +row.year<=2100) fields.year=+row.year
  if(runtime(row?.runtime)) fields.runtime=runtime(row.runtime)
  const description=text(row?.description,700)
  if(description) fields.description=description
  const genres=(Array.isArray(row?.genres)?row.genres:String(row?.genres||'').split(/[,;/|]/))
    .map(x=>text(x,40)).filter(x=>/^[\p{L}0-9 &+–-]+$/u.test(x)).slice(0,6)
  if(genres.length) fields.genres=genres
  if(typeof row?.poster==='string' && /^https:\/\/[^\s@/?#]+\/[^\s]{1,1800}$/.test(row.poster)) {
    try {
      const url=new URL(row.poster)
      if (!url.username && !url.password && url.protocol==='https:') fields.poster=url.href
    } catch {}
  }
  return fields
}
module.exports={filmFields,trackData,runtime}
