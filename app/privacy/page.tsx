import Link from 'next/link'
export default function Privacy() {
  return (
    <main className="legal">
      <Link href="/">Back to SeatScout</Link>
      <h1>Privacy notice</h1>
      <p>
        SeatScout can ask your browser for location when you tap the location button. Your approximate
        coordinates stay in the current session and are used for nearby stop queries. Hosting services may log
        requests. The app stores favourites, preferences, recent searches, cached arrivals, and demo reports
        on your device.
      </p>
      <p>
        Live reports include the selected route, stop, available vehicle identifier and direction, timestamp,
        and seating category. A signed session cookie and keyed traffic identifiers help prevent duplicate
        reports and abuse. Raw IP addresses are not stored in the occupancy database. Reports are excluded
        from predictions after 15 minutes and scheduled for removal after 30 days.
      </p>
      <p>
        Use Clear local data in Profile to remove local preferences and history. Delete the SeatScout website
        data in your browser to remove its anonymous session cookie. OpenStreetMap, TfL, TfWM, and external
        walking directions are separate services with their own privacy terms.
      </p>
      <p>
        Saved journeys and alert choices stay on your device. If you send live journey feedback, we retain
        your city, answer and a daily pseudonymous identifier for duplicate control for up to 30 days.
      </p>
    </main>
  )
}
