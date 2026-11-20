# T-Town Rentals client

The existing `Client` folder is the frontend. It uses plain HTML, CSS, and one ordinary JavaScript file with no runtime npm dependencies or build step. `Resources/Styles/styles.css` is preserved; `client.css` adds responsive forms, dashboards, feedback, and layouts using the same blue-and-cream design. Asset paths match the existing capitalized `Resources/Styles` and `Resources/Scripts` directories, including on case-sensitive servers.

## Start locally

Start the API from the repository directory:

```powershell
dotnet run --project API/API.csproj --launch-profile http
```

Then double-click `Client/index.html` to open it directly in Microsoft Edge or Chrome. No frontend server, Python, Live Server, npm installation, or build step is required. The single HTML shell loads `Resources/Scripts/app.js` as a deferred classic script. Its route-scoped helpers and page renderers inject each view into `#app`; there are no separate page scripts or global `window.TTown` object. See the root [setup instructions](../README.md#setup-instructions-copy-and-paste) for copyable commands and configuration placeholders.

Keep the API running during your demonstration. The frontend still uses real API records: create an account and publish a rental through Host dashboard, then use a separate guest account to demonstrate booking. API data resets when the API stops in in-memory mode; configuring MySQL preserves it.

The default API address for locally opened pages is `http://localhost:5291`. If needed, change it using Connection settings in the footer. The API's existing permissive development CORS policy allows requests from local files. No browser security flags are required. Browser handling of local-file storage varies; direct-file account navigation is tested in Edge (Chromium). You can still serve the same files with Live Server or any static HTTP server if preferred.

For the HTTPS API profile, trust its development certificate and choose `https://localhost:7057` in Connection settings.

## Views and navigation

All navigation stays within `index.html`, including sign-in return links, search filters, and reservation links. Hash routes support bookmarks, refresh, and back/forward from disk or a static server. Pending requests are cancelled when leaving a view. Old standalone page URLs have been removed; use the routes below.

| Page | Behavior |
| --- | --- |
| `index.html`, `index.html#/search` | Live paginated rental search by city, guest capacity, date range, base nightly price, and amenities. Uses actual rental photos when available; never invents available properties. |
| `index.html#/booking?id=<rentalId>` | Rental details, photo gallery, rules, guest reviews, favorite saving, availability checks, estimated pricing, and reservation creation. The exact price comes from the booking response, not client totals. |
| `index.html#/account` | Registration, login, profile editing, favorite removal, and in-app notification records. Successful login returns to the originating page when applicable. |
| `index.html#/stays` | Paginated bookings and exact price snapshots; simulated payment and failure attempts, payment/refund history, cancellation, eligible arrival instructions, and completed-stay reviews/comment editing. |
| `index.html#/owner` | Host profile setup/editing; owned listings, publishing/drafting/archiving, all listing fields, amenities, seasonal rates, private operational details, photo uploads/previews and URLs, manual date blocks, guest reservations and decisions, and review responses. |

Create a host account/profile and at least one Active listing to populate search. Use a separate guest account to book it. The old sample-property and keyword-based “AI planner” behavior has been removed because those features are not supplied by this API.

## API behavior reflected in the UI

- Listing pages show a two-month availability calendar above the details; the host editor shows its calendar first. Click two dates (or use Tab and Enter), or drag across dates. Guests select check-in and exclusive checkout; hosts select an inclusive range and choose **Block dates** or **Reopen dates**. Date inputs remain available for exact entry and longer ranges. Month arrows reveal later dates. Blocked nights have red stripes; reservations are labeled separately and cannot be changed by the host calendar.
- Calendars load availability automatically and check selected ranges again. Guest stays cannot cross blocked or reserved nights, but checkout may fall on an unavailable night because it is not occupied. Host range updates use the existing per-date API; if an update fails partway through, the UI reports how many dates were saved and reloads availability. Booking creation still performs the final server-side availability check.
- Tokens are held in `sessionStorage`, scoped to the configured API address, and expire after the API's reported lifetime. They are never placed in URLs. Sign-out clears the local token; the API has no revocation endpoint. Changing servers clears the session. Separate browser profiles/private windows allow simultaneous guest/host sessions.
- Only the server determines identity, ownership, availability, financial totals, and allowed transitions. Booking requests never send customer IDs or prices. Unknown API errors and validation problems are displayed without hiding failed actions. Submit buttons prevent repeated submissions while a form request runs.
- Pending requests hold dates and need host confirmation before payment. Hosts can record check-in only for fully paid confirmed stays within their dates; Complete and NoShow are available only when the API's date conditions are met. The backend remains authoritative when a visible action is currently ineligible.
- Infants count toward guest capacity. Checkout and seasonal end dates are exclusive. Seasonal rates override weekend/base rates. On-screen totals before reservation are estimates; after reservation, the UI shows the immutable server snapshot.
- All payments are explicitly simulated; no card details are requested. Refunds update the existing payment record. Cancellation is permitted only before the check-in date and follows the booked policy. The arrival-instructions endpoint may reject requests outside the eligible stay dates.
- Reviews are available for completed bookings only. Existing reviews can have comments edited. Archived rentals may no longer be accessible to a guest; their bookings/payment history remain visible with an archived-rental label.
- All rental fields can be managed, but the API does not support clearing nullable numeric values back to null. Leaving those blank on edit preserves their current value. Empty seasonal/amenity collections remove their assignments. Archive preserves business history.
- No real payments, external notification delivery, admin moderation, account verification, or password recovery are implied. Notifications are recorded in-app, not delivered by email/SMS. In in-memory mode, data and authentication keys disappear when the API restarts; MySQL mode persists both.
- User-provided text is escaped before rendering. Photo URLs accept only HTTP(S), never script URLs. Labels, visible focus, keyboard-accessible forms, status/error messages, empty states, and responsive layouts are included.

## Browser acceptance tests

The tests start a separate API and static server on temporary loopback ports and stop both when finished. They exercise UI actions against real API endpoints and save ignored screenshots in `Client.Tests/artifacts/`.

From the repository directory:

```powershell
dotnet build API/API.csproj
npm.cmd ci --prefix Client.Tests
node Client.Tests/browser.test.mjs --file
node Client.Tests/browser.test.mjs
```

The test runner uses installed Microsoft Edge on Windows when available. Elsewhere, install the matching Playwright Chromium browser first:

```powershell
cd Client.Tests
npx playwright install chromium
cd ..
```

Node.js is needed for tests only. The test suite covers host/guest registration, host profile and rental creation, date blocking, search, favorites, booking and server pricing, simulated payment/refund, rejected lifecycle transitions, profile updates, escaped untrusted content, responsive viewports, and expired sessions. API service and HTTP tests remain separately available under `API.Tests`.

Photo uploads support JPEG, PNG, and WebP up to 8 MiB, 8000 pixels per side, and 24 megapixels. Use the upload form in the host listing editor. Files stay in the API computer's ignored `Uploads/rentals` folder and are removed when the uploaded photo is deleted. See the root README for persistence and backup details.

AI search is below the manual filters on Home and Explore. It respects those filters and returns up to five ranked listings with matching details, tradeoffs/unknowns, and supporting listing quotes. Natural-language text ranks results; use the manual filters for firm requirements. See the root README for OpenAI key setup, indexing, migration, and model configuration.
