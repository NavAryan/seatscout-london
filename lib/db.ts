export function databaseConfigured() {
  return Boolean(
    process.env.SUPABASE_URL && (process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY),
  )
}
export async function rpc(name: string, body: unknown) {
  const endpoint = process.env.SUPABASE_URL
  const key = process.env.SUPABASE_SECRET_KEY || process.env.SUPABASE_SERVICE_ROLE_KEY
  if (!endpoint || !key) throw new Error('Database unavailable')
  const response = await fetch(new URL('/rest/v1/rpc/' + name, endpoint), {
    method: 'POST',
    headers: {
      apikey: key,
      ...(!process.env.SUPABASE_SECRET_KEY ? { Authorization: 'Bearer ' + key } : {}),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    cache: 'no-store',
    signal: AbortSignal.timeout(5000),
  })
  if (!response.ok) throw new Error('Database request failed')
  return response.json() as Promise<unknown>
}
