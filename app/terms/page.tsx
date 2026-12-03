import Link from 'next/link'
export default function Terms() {
  return (
    <main className="legal">
      <Link href="/">Back to SeatScout</Link>
      <h1>Terms of use</h1>
      <p>
        SeatScout is an independent application. London transport data is provided by TfL. West Midlands stop
        data is from the Department for Transport. Demo data is illustrative. Transport predictions and
        seating information can change before you board.
      </p>
      <p>
        Use passenger reports to share genuine seating observations. Follow posted guidance and instructions
        from transport staff. SeatScout cannot reserve a seat or guarantee seating or vehicle accessibility.
      </p>
    </main>
  )
}
