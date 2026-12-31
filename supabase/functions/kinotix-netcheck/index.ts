// No media address, account identifiers or playback data are needed to check
// connectivity. Validate user JWTs through Auth (including asymmetric tokens).
Deno.serve(async request => {
  const headers = {'Cache-Control':'no-store'}
  if (request.method !== 'GET') return new Response(null, {status:405,headers})
  const Authorization = request.headers.get('authorization')
  if (!Authorization?.startsWith('Bearer ')) return new Response(null,{status:401,headers})
  try {
    const auth = await fetch(Deno.env.get('SUPABASE_URL') + '/auth/v1/user', {
      headers: {Authorization,apikey:Deno.env.get('SUPABASE_ANON_KEY')!},
      signal:AbortSignal.timeout(2300),redirect:'error',
    })
    await auth.body?.cancel()
    if (!auth.ok) return new Response(null,{status:401,headers})
    return Response.json({now:Date.now()},{headers})
  } catch {
    return new Response(null,{status:503,headers})
  }
})
