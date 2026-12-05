# Data sources and limits

TfL Unified API responses inspected on 2 December 2026.

| Endpoint | Verified use |
| --- | --- |
| `/StopPoint?lat=…&lon=…&stopTypes=NaptanPublicBusCoachTram&radius=650&useStopPointHierarchy=false` | Individual stops, coordinates, distance, stop letter and route IDs |
| `/StopPoint/Search/Charing%20Cross?modes=bus` | Named candidates with coordinates and IDs. Search can include station hubs, which the app filters out. |
| `/StopPoint/490013766H/Arrivals` | Arrival prediction ID, stop, route, mode, expected arrival, direction, optional registration and destination. Destination NaPTAN ID was empty in observed records. |
| `/Line/24/Route` | A line object with route sections, origins, destinations and directions |
| `/Line/24/Route/Sequence/{inbound,outbound}` | Directional stop sequences and stop coordinates |
| `/Line/24/Disruption` | A disruption array. The inspected route returned an empty array. |

Transport prediction fields do not provide individual seat states, exact current occupancy or a verified GPS position. Generic TfL crowding objects in inspected responses were empty. We use the official TfL attribution and keep TfL branding separate. [TfL Unified API](https://api.tfl.gov.uk/swagger/ui/index.html) · [TfL open data terms](https://tfl.gov.uk/info-for/open-data-users/)

Passenger reports can be delayed, sparse, biased or contradictory. Passenger-reported and estimated occupancy describe aggregates. Empty input, expired reports or major disagreement produce an unknown result. Demo fixtures are synthetic and use dedicated local storage. There is no live sensor or operator feed.

The map uses Leaflet with OpenStreetMap Standard tiles, rendered on demand with attribution. Beside route details, the overlay illustrates the order of known stops. Keep bulk downloads and offline tile caching disabled. For public traffic at scale, select a contracted tile provider or self-host. [OpenStreetMap tile usage policy](https://operations.osmfoundation.org/policies/tiles/)

## Coventry and Birmingham

The checked-in stop directory uses active `BCT` and `BCS` records in the [Department for Transport NaPTAN area 430 CSV](https://naptan.api.dft.gov.uk/v1/access-nodes?atcoAreaCodes=430&dataFormat=csv), captured on 3 December 2026 and filtered by the source's Coventry and Birmingham town fields. Contains public sector information licensed under the [Open Government Licence v3.0](https://www.nationalarchives.gov.uk/doc/open-government-licence/version/3/). The file is a dated snapshot. Search and nearby results do not establish a route or departure.

The [TfWM developer portal](https://api-portal.tfwm.org.uk/docs) documents real-time stop arrivals and requires an app ID and key. SeatScout uses only HTTPS for credentials. The uncredentialed request returned HTTP 403. Authenticated payloads have not yet been verified, and the adapter rejects data that does not match its expected schema. Coventry and Birmingham show the real stop directory, link to the [official TfWM journey planner](https://journeyplanner.tfwm.org.uk/), and keep synthetic demo journeys in a separate mode.

## Journey comparisons

Live compatibility comes from published downstream route stop sequences. Where the terminating branch is ambiguous, SeatScout restricts the comparison to common downstream stops. Destination times appear only when it finds an unambiguous arrival for the same vehicle, route and direction at that stop. No live time is extrapolated from sample data.

Historical seating patterns require paired, verified observations from the same trip at the boarding stop and a downstream stop. The past 30 days must include at least five paired trips across at least three London calendar dates, with lower crowding at the downstream stop in at least 80% of pairs. This is a descriptive pattern and does not measure the probability of finding an individual seat. No operator feed is currently connected. Passenger reports continue to drive the current boarding evidence and cannot trigger historical patterns.
