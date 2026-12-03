import { midlandsFeedConfigured } from '../lib/midlands-config'
import Dashboard from './dashboard'
export default function Page() {
  return (
    <Dashboard
      midlandsLive={midlandsFeedConfigured()}
      initialMode={process.env.APP_MODE === 'live' ? 'live' : 'demo'}
    />
  )
}
