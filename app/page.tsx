import Dashboard from './dashboard'
export default function Page() {
  return <Dashboard initialMode={process.env.APP_MODE === 'live' ? 'live' : 'demo'} />
}
