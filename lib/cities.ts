export const cities = {
  london: { name: 'London', centre: { lat: 51.508, lon: -0.128 }, provider: 'TfL' },
  coventry: { name: 'Coventry', centre: { lat: 52.4097, lon: -1.5078 }, provider: 'TfWM' },
  birmingham: { name: 'Birmingham', centre: { lat: 52.4794, lon: -1.8983 }, provider: 'TfWM' },
} as const

export type City = keyof typeof cities
export type MidlandsCity = Exclude<City, 'london'>
export const cityIds = ['london', 'coventry', 'birmingham'] as const
export const midlandsDepartures = 'https://journeyplanner.tfwm.org.uk/'
export const isMidlandsStop = (id: string) => /^430\d{8}$/.test(id)
