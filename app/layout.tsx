import type { Metadata, Viewport } from 'next'
import 'leaflet/dist/leaflet.css'
import './style.css'
export const metadata: Metadata = {
  title: 'SeatScout London | Find your seat before you travel',
  description: 'London bus arrivals and seating insights.',
  manifest: '/manifest.webmanifest',
  icons: { icon: '/icon-192.png', apple: '/icon-192.png' },
  appleWebApp: { capable: true, title: 'SeatScout' },
}
export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#111e33',
  viewportFit: 'cover',
}
export default function Layout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en-GB">
      <body>{children}</body>
    </html>
  )
}
