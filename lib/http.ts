const buckets = new Map<string, { count: number; expires: number }>()
export function allow(key: string, max: number, now = Date.now()) {
  const current = buckets.get(key)
  if (current && current.expires > now) {
    if (current.count >= max) return false
    current.count++
    return true
  }
  if (buckets.size >= 3000) {
    for (const [id, value] of buckets) if (value.expires <= now) buckets.delete(id)
    if (buckets.size >= 3000) return false
  }
  buckets.set(key, { count: 1, expires: now + 60_000 })
  return true
}
export function clientKey(request: Request) {
  return request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'local'
}
