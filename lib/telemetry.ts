type Metric = { at: number; route?: string; ok?: boolean; covered?: boolean }
const recent: Metric[] = []
export function capture(metrics: Omit<Metric, 'at'>[]) {
  const at = Date.now()
  recent.push(...metrics.map((item) => ({ ...item, at })))
  if (recent.length > 5000) recent.splice(0, recent.length - 5000)
}
export function telemetry(start: number, end: number, route: string) {
  const matching = recent.filter(
    (item) => item.at >= start && item.at < end && (!route || item.route === route),
  )
  const attempts = matching.filter((item) => item.ok !== undefined)
  const samples = matching.filter((item) => item.covered !== undefined)
  return {
    attempts: attempts.length,
    success: attempts.filter((item) => item.ok).length,
    samples: samples.length,
    covered: samples.filter((item) => item.covered).length,
  }
}
