# Working on SeatScout London

- Run npm commands from this directory with Node.js 24.
- Preserve the demo/live boundary. Demo reports use browser storage. Live reports use server-validated TfL arrivals and Supabase.
- Keep all provider credentials server-only. Avoid logging provider credentials, traffic identifiers or coordinates.
- Do not treat TfL's generic crowding objects, vehicle IDs, bearing or free-form location text as seat occupancy or live vehicle coordinates.
- Keep missing and stale data visible. Only render individually occupied or available seats from a verified seat-level feed.
- Deliver SQL changes as new migrations and exercise database policies and production paths.
- Run lint, type checking, Vitest, a production build and Playwright before changes to the passenger journey. Update TESTING.md when execution status matters.
