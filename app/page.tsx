import { midlandsFeedConfigured } from '../lib/midlands-config'
import Dashboard from './dashboard'
export const dynamic = 'force-dynamic'

export default function Page() {
  return (
    <Dashboard
      midlandsLive={midlandsFeedConfigured()}
      initialMode={process.env.APP_MODE === 'demo' || process.env.APP_MODE === 'auto' ? 'demo' : 'live'}
    />
  )
}
