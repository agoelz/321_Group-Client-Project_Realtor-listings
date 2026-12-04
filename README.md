# T-Town Rentals

Setup, operation, and technical reference for the T-Town Rentals website.

## Rental booking API

The `API` project is a controller-based ASP.NET Core 10 backend. The `Client` folder contains a connected, responsive HTML/CSS/JavaScript frontend using the existing T-Town Rentals design.

### Setup instructions

**Windows setup wizard (recommended):** Install the .NET 10 SDK, then double-click [`setup.cmd`](setup.cmd). It walks through the MySQL preparation SQL, prompts separately for the server, port, database, username (including an existing `root` account), and password, constructs the connection string, then asks for the OpenAI and Geoapify API keys. It saves them in local .NET user-secrets, restores packages, builds the API, opens the website, and runs the API. Keep its terminal open and refresh the website once the API is listening. Internet access is needed for package restore and the external AI/address services.

For persistent storage, install and start MySQL. The wizard provides SQL instructions for preparing your database and account, then pauses while you complete them in MySQL Workbench or the MySQL shell. Setup does not install software or execute SQL for you. Without a database connection, accounts and listings are stored in memory and lost on restart. OpenAI enables AI rental search; Geoapify enables address suggestions. Ordinary search and manual address entry work without these keys. Keep credentials private and outside the project repository.

Passwords and API keys are hidden. The database menu lets you configure MySQL, keep the saved connection, or switch to memory. Individual connection fields show defaults; the password is preserved exactly, including spaces and punctuation. For API keys, Enter keeps an existing setting or skips it on a new machine; a single `-` disables it. Rerun setup to replace values. Existing environment variables can override saved values; the wizard warns when these are present. User-secrets are outside Git but are not encrypted. A successful build does not validate provider keys or database access; startup and using the features verify those. Default AI model names need no setup.

To configure and build without launching, run `powershell -NoProfile -ExecutionPolicy Bypass -File .\setup.ps1`. Add `-Start` to also launch. The execution-policy option applies only to that process. The scripts locate the project relative to themselves, so they also work from another directory.

**Getting started:** Create an account, open **Host dashboard**, create a host profile, and publish an **Active** rental. Guests can register their own accounts to browse and book available properties. For AI search, allow about a minute for new listings to be indexed, then describe the place you would like to stay. New installations contain no preloaded rentals. The wizard starts the website locally using the HTTP development profile; use disposable accounts when trying out the booking workflow.

Manual setup remains available below:

1. **Install the required software.** Install the .NET 10 SDK and MySQL Server 8.0 or newer. Start MySQL, then open PowerShell in the project folder containing `API` and `Client`. Replace every `YOUR_...` placeholder before running a command.

2. **Sign in to MySQL.** Run this in PowerShell and enter your MySQL root password when prompted:

   ```powershell
   mysql --host=localhost --port=3306 --user=root --password
   ```

   If `mysql` is not recognized, connect as root in MySQL Workbench instead.

3. **Create the database and app user.** Run this SQL once in the MySQL prompt or a Workbench query tab. Replace `YOUR_MYSQL_PASSWORD` with a password for the new app user:

   ```sql
   CREATE DATABASE rental_booking CHARACTER SET utf8mb4;
   CREATE USER 'rental_app'@'localhost' IDENTIFIED BY 'YOUR_MYSQL_PASSWORD';
   GRANT ALL PRIVILEGES ON rental_booking.* TO 'rental_app'@'localhost';
   ```

   If you already created this database and user, reuse them. Type `exit` to leave the MySQL prompt and return to PowerShell.

4. **Save the database connection.** Run this in PowerShell using the same app-user password from step 3. Change `3306` if your MySQL server uses a different port:

   ```powershell
   dotnet user-secrets --project API set 'ConnectionStrings:RentalDb' 'Server=localhost;Port=3306;Database=rental_booking;User=rental_app;Password=YOUR_MYSQL_PASSWORD;'
   ```

5. **Add optional API keys.** Replace the placeholders with your own keys. Skip either command if you do not need that feature:

   ```powershell
   # Geoapify: address suggestions
   dotnet user-secrets --project API set 'Geoapify:ApiKey' 'YOUR_GEOAPIFY_API_KEY'

   # OpenAI: AI rental search
   dotnet user-secrets --project API set 'OpenAI:ApiKey' 'YOUR_OPENAI_API_KEY'
   ```

   Manual address entry and regular search work without these keys. Secrets stay on your computer, outside Git.

6. **Build and start the API.** Run these commands from the project folder:

   ```powershell
   dotnet restore API/API.csproj
   dotnet build API/API.csproj --no-restore
   dotnet run --project API/API.csproj --no-build --launch-profile http
   ```

   Leave this terminal open. The API runs at `http://localhost:5291` and creates the database tables automatically. Check that the startup log says `Data store: MySQL`.

7. **Open the website.** Double-click `Client/index.html`, or run this in a second PowerShell terminal in the project folder:

   ```powershell
   Start-Process -FilePath (Resolve-Path 'Client/index.html').Path
   ```

   Create an account, open **Host dashboard**, and publish an **Active** rental. Use a different guest account to test booking.

### Run the website

From this repository directory, start the API:

```powershell
dotnet run --project API/API.csproj --launch-profile http
```

Then **double-click `Client/index.html`** to open the site in Edge or Chrome. No frontend server, Python command, or Live Server is needed. Keep the API running for account, rental, and booking actions. The client loads one deferred script, `Resources/Scripts/app.js`, and injects views into the same HTML shell using hash routes. It also works when served over HTTP.

Locally opened pages connect to `http://localhost:5291` by default. The footer's **Connection settings** lets you select a different API address. Direct-file guest/host workflows are browser-tested in Edge. For the HTTPS API profile, trust the development certificate and choose `https://localhost:7057` in Connection settings.

Start by creating an account, opening **Host dashboard**, creating a host profile, and publishing a rental with visibility **Active**. Then sign out and register a different guest account to book it—hosts cannot reserve their own properties. There are no preloaded demo rentals. Guest and host browser tests use temporary accounts and data in their own API process.

The client includes search and amenity filters, rental details and availability, registration/login, profile editing, favorites, notifications, booking requests, price snapshots, simulated payments/failures/refunds, cancellations, arrival instructions, completed-stay reviews, and host listing/profile/photo/seasonal-rate/calendar/reservation/review-response tools. See [Client/README.md](Client/README.md) for page details, limitations, and browser-test instructions.

### City autocomplete

In **Where to?**, type at least three characters to see US city suggestions such as **Tuscaloosa, AL**. Click a suggestion or use the arrow keys and Enter. Search uses the selected city and state, including when applying the location to AI search. Editing the text clears the selection; you can always enter a city manually.

City suggestions use the same `Geoapify:ApiKey` as address suggestions. The public `GET /api/locations/cities?text=tus` endpoint keeps the key on the backend and shares the location request rate limit. Missing keys or provider failures leave manual entry available. Suggestions identify locations, not whether rentals are available there. See [Geoapify city autocomplete](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/).

### Address autocomplete (Geoapify)

Create a Geoapify account and project at [Geoapify](https://myprojects.geoapify.com/), then copy its API key. From the repository root, save it outside Git using:

```powershell
dotnet user-secrets --project API set 'Geoapify:ApiKey' 'YOUR_API_KEY'
```

If your terminal is already inside `API`, use:

```powershell
dotnet user-secrets set 'Geoapify:ApiKey' 'YOUR_API_KEY'
```

Restart the API in Development and refresh the host dashboard. In a listing's Location section, type at least three characters into **Street address**, then click a suggestion or use arrow keys and Enter. The selection fills street address, city, state, ZIP, latitude, longitude, and the property time zone (from Geoapify?s `timezone.name`). Missing coordinates or time zone are cleared so values from a previous address are not reused; enter a missing time zone manually. Review the result and enter apartment/unit separately; all fields remain editable. Search is restricted to US addresses. Missing provider components are left blank for manual entry.

Configure the key on each computer running the API. Keys persist locally across restarts; rerun the set command to replace one. For deployments, use the `Geoapify__ApiKey` environment variable. Never place a real key in JavaScript, appsettings files, or Git.

The signed-in frontend calls `GET /api/locations/autocomplete?text=...`; the backend calls Geoapify with the key. Queries wait 350 ms after typing and cancel stale requests. The endpoint allows 60 requests per minute per IP; your Geoapify plan also imposes quotas. Missing keys, lookup errors, and empty results leave manual entry available. Address text is sent to Geoapify; autocomplete is not proof of postal deliverability. Geoapify/OpenStreetMap attribution is displayed beneath the field. See [Geoapify's API documentation](https://apidocs.geoapify.com/docs/geocoding/address-autocomplete/).

### MySQL setup

The API stores data in **MySQL** through EF Core (Oracle's `MySql.EntityFrameworkCore` provider) when a `RentalDb` connection string is configured. **Without a connection string it falls back to the in-memory store**, where all data and login tokens are lost on restart. The startup log prints which one is active (`Data store: MySQL` or `Data store: in-memory`).

One-time setup (MySQL 8.0 or newer and the .NET 10 SDK):

1. Install and start MySQL Server if it is not already running. MySQL Workbench is a client for managing the server; installing Workbench alone does not install the database server. Connect to your local server in Workbench using an administrator account, then check its version and port:

   ```sql
   SELECT VERSION(), @@port;
   ```

2. In Workbench or the MySQL shell, create a fresh database and an account for the app. Replace `YOUR_PASSWORD` with your chosen password:

   ```sql
   CREATE DATABASE rental_booking CHARACTER SET utf8mb4;
   CREATE USER 'rental_app'@'localhost' IDENTIFIED BY 'YOUR_PASSWORD';
   GRANT ALL PRIVILEGES ON rental_booking.* TO 'rental_app'@'localhost';
   ```

   Run these creation statements once. If the database or account already exists, reuse it with its existing credentials or choose a new name. The grant allows migrations and application operations within this database.

   The current API creates its tables using `API/Migrations/`. Do not also run the old `database/001_create_realtor_listings.sql` script against this database; it belongs to the earlier separate setup.

3. In PowerShell, store the connection string in .NET user-secrets. Replace `YOUR_PASSWORD` with the same password as above and replace `3306` if your server uses another port. **From the repository root** (the folder containing `API`), run:

   ```powershell
   dotnet user-secrets --project API set 'ConnectionStrings:RentalDb' 'server=localhost;port=3306;database=rental_booking;user=rental_app;password=YOUR_PASSWORD'
   ```

   **If your terminal is already inside the `API` folder**, use this instead:

   ```powershell
   dotnet user-secrets set 'ConnectionStrings:RentalDb' 'server=localhost;port=3306;database=rental_booking;user=rental_app;password=YOUR_PASSWORD'
   ```

   Using `--project API` from inside `API` makes the command look for a nonexistent `API/API` path.

   User-secrets stay on your computer across app, IDE, and computer restarts and are loaded by this API in Development. They are stored outside the repository; each computer running the API needs its own connection configuration. Do not commit passwords to `appsettings.json`. The `ConnectionStrings__RentalDb` environment variable also works and overrides user-secrets if set.

4. Start the API from the repository root:

   ```powershell
   dotnet restore API/API.csproj
   dotnet dev-certs https --trust
   dotnet run --project API/API.csproj --launch-profile https
   ```

   From inside `API`, use `dotnet run --launch-profile https` instead. In Development, pending migrations are applied automatically at startup (`Database:ApplyMigrationsOnStartup` in `appsettings.Development.json`), which creates the tables and seeds the five amenities. To apply migrations manually from the repository root instead:

   ```powershell
   dotnet tool restore
   dotnet ef database update --project API
   ```

5. Confirm the startup log says `Data store: MySQL` and the API finishes starting. In Workbench, verify the tables and migration history:

   ```sql
   USE rental_booking;
   SHOW TABLES;
   SELECT * FROM __EFMigrationsHistory;
   ```

   Open `https://localhost:7057/api/amenities` to verify a database-backed read. Register a test account through the client, restart the API, and log in again to check persistence. When using this HTTPS profile, set the client's Connection settings to `https://localhost:7057`.

**Reconfigure the connection:** stop the API, rerun the appropriate `dotnet user-secrets set` command above with the new connection details, and restart. Setting the same key replaces its old value. To remove just the connection string or clear all secrets for this project, choose one of these commands from the repository root:

```powershell
# Remove only the database connection string.
dotnet user-secrets --project API remove 'ConnectionStrings:RentalDb'

# Alternatively, remove ALL user-secrets for this project.
dotnet user-secrets --project API clear
```

Omit `--project API` when running inside the `API` folder. These commands change local configuration only; they do not change MySQL account passwords or delete database data. After removing the connection string, the API falls back to memory unless another configuration source supplies it.

In MySQL mode, data and login-token keys (the `DataProtectionKeys` table) survive restarts, so tokens stay valid until they expire. All foreign keys use `ON DELETE RESTRICT`, so historical bookings and payments can't be cascade-deleted. Each request's data work runs in one SERIALIZABLE transaction (retried on deadlock), which prevents double-booking even with several API instances.

**Changing the schema:** after editing `API/Models/Entities.cs` or `API/Data/AppDbContext.cs`, run `dotnet ef migrations add <DescriptiveName> --project API`, review the generated file in `API/Migrations/`, and commit it. Configured installations apply the migration the next time the API starts with startup migrations enabled.

Only five amenity names are seeded; there are no demo accounts or passwords.

### Run and test

Install the .NET 10 SDK. From this repository directory:

```powershell
dotnet restore API/API.csproj
dotnet build API/API.csproj --no-restore
dotnet run --project API/API.csproj --launch-profile https
```

The HTTPS profile listens at `https://localhost:7057` and redirects HTTP traffic from port 5291. If your development certificate is not trusted, run `dotnet dev-certs https --trust`. Use HTTPS for passwords and bearer tokens. For loopback-only development with disposable test credentials, the existing `http` profile is available on port 5291.

OpenAPI JSON is available at `https://localhost:7057/openapi/v1.json` in Development. There is no Swagger UI package. Use the request examples in `API/API.http`, PowerShell below, or import the OpenAPI document into an HTTP client. Supply `Authorization: Bearer <accessToken>` manually for protected requests.

Run the dependency-light service acceptance executable (it exits nonzero on failure):

```powershell
dotnet restore API.Tests/API.Tests.csproj
dotnet build API.Tests/API.Tests.csproj --no-restore
dotnet run --project API.Tests/API.Tests.csproj --no-build
```

With Python 3 installed, run the HTTP acceptance suite:

```powershell
python API.Tests/http_smoke.py
```

The HTTP suite starts its own API on an unused loopback port, tests real HTTP authentication and concurrent requests, restarts it to verify data/key loss, and stops its process. Build `API` in Debug first. Neither test suite needs a database: both use the in-memory store, and the HTTP suite ignores any configured MySQL connection string. These are assertion-based executable tests, not an xUnit/MSTest project; use the commands above rather than expecting `dotnet test` to discover them.

### Authentication and ownership

Register at `POST /api/auth/register`, then log in at `POST /api/auth/login`. Passwords must contain 12–128 characters and are hashed using ASP.NET Core Identity's `PasswordHasher<Customer>`. Emails are trimmed and normalized for uniqueness. Login returns a `LoginResponse` containing `tokenType`, `accessToken`, and `expiresIn` (3600 seconds). Tokens are opaque ASP.NET Core bearer tokens, not JWTs. No signing secret needs configuration: keys are stored in MySQL when it's configured, and in memory otherwise. There is no refresh/logout endpoint: discard the token to log out locally, and log in again after expiration. Registration and login share a per-IP limit of 30 requests per minute.

Every authenticated customer can create one host profile. `Host.CustomerId` links that profile to the authenticated identity; clients cannot supply the owner ID. A host can manage only rentals belonging to that profile. Host and customer models remain separate; a production identity system could unify profile roles and add host verification. Public host responses omit email and phone; the owner can retrieve them using `GET /api/hosts/me`.

Customer IDs for bookings, favorites, payments, and reviews come from the authenticated principal. Unknown JSON properties are rejected, including forged customer IDs, totals, prices, account statuses, and ownership fields. No public response includes password hashes. Admin moderation, account suspension/deactivation, email verification, password recovery, and host verification workflows are deliberately unimplemented. Their reserved model statuses cannot be set through public request DTOs.

### Example booking flow (PowerShell)

Run this once against a newly started API. Use unique emails if you run it again. The example passwords are disposable local-test inputs, never seeded account credentials.

```powershell
$base = 'https://localhost:7057'
function Send-Api($method, $path, $body, $token) {
    $parameters = @{ Method = $method; Uri = "$base$path"; ContentType = 'application/json' }
    if ($null -ne $body) { $parameters.Body = $body | ConvertTo-Json -Depth 10 }
    if ($token) { $parameters.Headers = @{ Authorization = "Bearer $token" } }
    Invoke-RestMethod @parameters
}

Send-Api POST /api/auth/register @{
    firstName = 'Alex'; lastName = 'Host'; email = 'host@example.test'; password = 'Local-host-example-123!'
} $null
$hostLogin = Send-Api POST /api/auth/login @{
    email = 'host@example.test'; password = 'Local-host-example-123!'
} $null
$hostToken = $hostLogin.accessToken
Send-Api POST /api/hosts @{
    firstName = 'Alex'; lastName = 'Host'; email = 'host@example.test'; hostDescription = 'Local demo host'
} $hostToken
$rental = Send-Api POST /api/rentals @{
    listingTitle = 'Campus cottage'; description = 'Two-bedroom cottage'; propertyType = 'House'
    propertyStatus = 'Active'; streetAddress = '123 Example St'; city = 'Tuscaloosa'
    state = 'AL'; zipCode = '35401'; propertyTimeZone = 'America/Chicago'
    maximumGuests = 4; numberOfBeds = 2; numberOfBathrooms = 1
    nightlyRate = 120.25; weekendRate = 150.25; cleaningFee = 30; securityDeposit = 100
    localTaxRate = 0.10; cancellationPolicy = 'Flexible'; petPolicy = 'NotAllowed'
    instantBookingEnabled = $true; accessInstructions = 'Contact the host on arrival'
} $hostToken

Send-Api POST /api/auth/register @{
    firstName = 'Sam'; lastName = 'Guest'; email = 'guest@example.test'; password = 'Local-guest-example-123!'
} $null
$guestLogin = Send-Api POST /api/auth/login @{
    email = 'guest@example.test'; password = 'Local-guest-example-123!'
} $null
$guestToken = $guestLogin.accessToken
$booking = Send-Api POST /api/bookings @{
    rentalId = $rental.rentalId
    checkInDate = (Get-Date).AddDays(7).ToString('yyyy-MM-dd')
    checkOutDate = (Get-Date).AddDays(9).ToString('yyyy-MM-dd')
    numberOfAdults = 2; guestConfirmation = $true
} $guestToken
Send-Api POST "/api/bookings/$($booking.bookingId)/payments" @{
    paymentMethod = 'Simulated'; currency = 'USD'; simulateFailure = $false
} $guestToken
Send-Api GET /api/bookings/mine $null $guestToken
```

### Endpoints

All IDs are GUIDs. Collection endpoints accept `page` (default 1) and `pageSize` (default 20, maximum 100), returning `{ items, page, pageSize, totalCount }`. Availability returns one DTO per date in a bounded range instead of pages. Routes containing IDs require actual returned GUIDs.

| Resource | Routes and access |
| --- | --- |
| Authentication | `POST /api/auth/register`, `POST /api/auth/login`: anonymous |
| Customer | `GET`, `PATCH /api/customers/me`: authenticated account only |
| Hosts | `GET /api/hosts/{id}`: public; `GET /api/hosts/me`, `POST /api/hosts`, `PATCH /api/hosts/{id}`: owner |
| Rentals | `GET /api/rentals`, `GET /api/rentals/{id}`: public active listings; owner can read their draft by ID |
| Rental management | `GET /api/rentals/mine`, `POST /api/rentals`, `PATCH`, `DELETE /api/rentals/{id}`: owner; DELETE archives as Draft and preserves history |
| Restricted details | `GET /api/rentals/{id}/private`: owner, or confirmed guest from check-in through checkout date; guests receive only access instructions |
| Amenities | `GET /api/amenities`; assign unique IDs in rental create/PATCH `amenityIds` |
| Photos | `GET /api/rentals/{id}/photos`: public/owner; `POST` same route, `DELETE /api/rentals/{id}/photos/{photoId}`: owner |
| Availability | `GET /api/rentals/{id}/availability?start=YYYY-MM-DD&end=YYYY-MM-DD`; `PUT /api/rentals/{id}/availability/{date}` with `{ "isBlocked": true, "blockedReason": "Maintenance" }`: owner |
| Bookings | `POST /api/bookings`, `GET /api/bookings/mine`: customer; `GET /api/bookings/{id}`: booking customer or rental owner |
| Host booking list | `GET /api/rentals/{id}/bookings`: owner |
| Cancellation | `POST /api/bookings/{id}/cancel` with `{ "reason": "Plans changed" }`: customer or owner |
| Booking lifecycle | `POST /api/bookings/{id}/transitions` with `{ "action": "Confirm" }`, `CheckIn`, `Complete`, or `NoShow`: owner |
| Simulated payments | `GET /api/bookings/{id}/payments`: customer or owner; `POST` same route: booking customer only |
| Reviews | `GET /api/rentals/{id}/reviews`, `GET /api/reviews/{id}`: public visible reviews on active rentals; `POST /api/bookings/{id}/review`: booking customer |
| Review changes | `PATCH /api/reviews/{id}` with `{ "reviewComments": "Updated comments" }`: author; `PUT /api/reviews/{id}/host-response` with `{ "hostResponse": "Thank you" }`: rental owner |
| Favorites | `GET`, `POST /api/customers/me/favorites` (POST body `{ "rentalId": "..." }`); `DELETE /api/customers/me/favorites/{rentalId}`: current customer |
| Notifications | `GET /api/customers/me/notifications`: current customer |

Search supports `city`, `guests`, `minPrice`, `maxPrice`, paired `start`/`end` dates, and repeated `amenityIds` query parameters. Price filters compare the base nightly rate, not the whole-stay quote. Date filters consider availability and stay limits. Rental PATCH leaves omitted/null fields unchanged; `[]` clears amenities/seasonal rates and `""` clears optional text. Clearing nullable numeric fields back to null is not supported in this version.

Success codes are 200/201/204; errors use ProblemDetails or validation ProblemDetails with 400/401/403/404/409 (429 for auth rate limiting). Unexpected errors return a generic 500. JSON enum values use strings; numeric enum values are rejected.

### Booking rules, pricing, and lifecycle

- All booking/seasonal date ranges use **exclusive checkout/end dates**. Stays are 1–365 nights within the rental's configured min/max. Past check-in dates are rejected using the property's time zone. At least one adult is required. Infants and children count toward maximum guests; pets do not, and require `PetPolicy: Allowed` (maximum 10). Hosts cannot book their own listings.
- A single in-process lock covers availability checks and insertion, confirmation, blocking, cancellation, and payments. Pending and confirmed reservations both hold dates. Completed/no-show history retains its historical occupied interval. Cancellation releases dates. This guarantee applies to **one API process**, not multiple instances.
- `InstantBookingEnabled` defaults to true: bookings are Confirmed immediately. Otherwise they are Pending until the host confirms. Pending requests hold dates without automatic expiration; a customer/host can cancel them before check-in. Impossible transitions return 409.
- Host check-in requires a Confirmed, fully paid booking during its date range. Complete requires recorded check-in and a checkout date that has arrived. NoShow requires an unoccupied Confirmed stay whose checkout date has arrived. Check-in/out time windows are stored listing information; lifecycle gates use calendar dates, not specific times of day. Review creation requires Completed status and one review per booking.
- Per-night rate priority: seasonal override, then Friday/Saturday weekend rate, then base rate. Seasonal ranges cannot overlap. All money uses `decimal`; input prices have at most two decimals. Tax is `round((accommodationTotal + cleaningFee) * localTaxRate, 2, AwayFromZero)`. Tax rate is a fraction (0.10 = 10%). Discounts are currently zero. Total is accommodation + cleaning + tax + security deposit. Deposit is not taxed.
- `NightlyRateAtBooking` is the rounded average nightly price; `AccommodationTotal` preserves the exact sum. Financial amounts and cancellation policy are snapshotted and remain unchanged after listing edits.
- Cancellation is allowed only before the check-in date. Flexible policy or host cancellation refunds all successful mock payments. A guest cancelling a NonRefundable booking receives only the deposit back. Completion and NoShow also return the deposit; damage claims are out of scope. Refunds update `RefundAmount` and `PaymentStatus` on the original charge record; there is no separate refund transaction endpoint. History is retained.
- Payments are **simulated USD payments only**. The server charges the outstanding booking amount; `simulateFailure: true` creates a failed attempt. Duplicate successful payment is rejected. No cards, CVVs, provider tokens, or payment credentials are accepted. Nothing charges a real account.
- Notifications are stored records with `DeliveryMethod: InApp`, `DeliveryStatus: RecordedOnly`, and `SentDate: null`. No email/SMS sender runs and no delivery is claimed.

### Entity/field representation

All specified entities are in `API/Models/Entities.cs`; separate request/response DTOs and explicit mapping prevent accidental disclosure. Internal entities share a GUID `Id`; JSON response names identify the domain key (`customerId`, `rentalId`, etc.). Relationships use explicit GUID foreign keys and service checks.

| Model | Representation and field notes |
| --- | --- |
| Customer | Name, email, phone, password hash, billing address, communication preference, emergency contact, creation/login instants, account status. Billing address and emergency contact are bounded free-text fields in this phase, rather than structured address/contact objects. TotalBookings counts all historical bookings. TotalAmountSpent sums successful/refunded/partially-refunded charges minus refunds, across booking statuses; failed/pending payments do not count. EmailVerified is omitted because verification is unimplemented. |
| Host | All host profile fields plus internal CustomerId ownership link. VerificationStatus is omitted because verification is unimplemented. |
| Rental | All listed descriptive/address/location/capacity fields, decimal prices/fees/tax, policies, time windows, accommodations, rules, sleeping arrangements, nearby attractions, UTC creation/update/publication timestamps, instant booking and check-in method. AccessInstructions, InsuranceInformation and SecurityFeatures appear only in the restricted endpoint (last two owner-only). AvailabilityStatus means AcceptingReservations for Active, otherwise Unavailable; date-specific occupancy comes from calendar queries. Ratings/review counts use visible reviews; booking count includes retained historical bookings. |
| Amenity / RentalAmenity | Separate named entities and unique rental/amenity associations. Five seeded names: Wi-Fi, Linens, AC, Washer, Dryer. |
| RentalSeasonalRate | Separate rental-linked records with exclusive StartDate/EndDate and NightlyRate. Assign/replace using `seasonalRates` in rental create/PATCH. |
| Booking | All requested party counts, dates, requests, confirmations, lifecycle/cancellation fields and price snapshot fields. Adds AccommodationTotal, SecurityDeposit, and snapshotted CancellationPolicy. NumberOfGuests and NumberOfNights are derived. |
| Payment | All required fields; PaymentMethod is Simulated, Currency is USD, TransactionType is Charge, and provider transaction ID is null because no processor exists. Each attempt has its own GUID and receipt number. Refund amount/status is recorded on that charge. Pending and other payment enum values are reserved where no public transition exists. |
| Review | All six integer ratings (1–5), related booking/customer/rental IDs, comments, UTC submission instant, host response and internal IsHidden. Hide/moderation is unimplemented. PATCH edits comments only; rating changes are deliberately unsupported. |
| RentalPhoto | URL, caption, display order, rental ID. External HTTP(S) URLs or generated local upload URLs; image files stay on disk and metadata stays in the configured data store. Display order may tie; ID breaks ties deterministically. |
| Availability | RentalDateBlock replaces AvailabilityCalendar; its Id is the logical calendar ID. Records represent manual blocked days only and are unique per rental/date. Calendar responses derive Available/Blocked/Reserved. Block reasons are internal host-supplied notes, never public. Unblocking cannot erase a booking. No blanket records are pre-created. |
| Notification | All required relationship/type/delivery fields; no actual sending, SentDate remains null. |
| Favorite | GUID, customer/rental links and UTC saved timestamp; pair uniqueness enforced. |

Property status enum: Draft, PendingReview, Active, Suspended. Hosts may select only Draft or Active; moderation is deferred. Booking status: Pending, Confirmed, Cancelled, Completed, NoShow. Payment status: Pending, Succeeded, Failed, Refunded, PartiallyRefunded. Account status: Active, Suspended, Deactivated (only Active can be registered). Pet policy: NotAllowed, Allowed. Cancellation policy: Flexible, NonRefundable. Preferred communication: Email, Phone, InApp.

### Limitations and future persistence

The existing permissive CORS policy is preserved and applied. CORS is **not authentication or authorization**. Restrict origins for production; this API uses bearer headers, not cookies, and does not combine wildcard origins with credentialed CORS. This is a single-process backend, with MySQL persistence and local image uploads, but no token revocation, real payment processing, notification delivery, moderation, or external verification. Keep production identity/payment work separate from the simulated booking workflow.

`IAppDataStore.Execute` and `IDataSession` isolate data access; callbacks keep entity references inside the synchronized unit of work and return DTOs. A future MySQL adapter must replace the singleton in-memory implementation with database transactions/repositories, add uniqueness and relationship constraints, and enforce overlapping-booking protection across instances. Retain the DTOs/controllers and business rules where practical; query methods may need asynchronous database I/O and efficient database-side filtering. No part of that database upgrade is implemented here.

The repository already tracks API `bin`/`obj` artifacts. Builds change those generated files; `.gitignore` prevents additional generated files from being added but does not untrack existing ones. Review source changes separately before committing, and follow the branch rule at the top of this README.


### Local rental photo uploads

In Host dashboard, save/select a listing and use **Upload a rental photo** under Listing photos. Choose a file, review its preview, optionally enter a caption and display order, then click **Upload photo**. The existing URL form remains available. Removing a locally uploaded photo removes both its database record and its image file; external image URLs are never fetched or deleted.

- `POST /api/rentals/{id}/photos/upload` accepts multipart form fields `file`, `caption`, and `displayOrder`. A bearer token belonging to the rental's host is required.
- Supported input: JPEG, PNG, WebP; maximum 8 MiB, 8000 pixels per side, and 24 million pixels. The API checks actual contents, decodes the image, and saves a normalized JPEG (first frame only), applying orientation and discarding metadata. It does not trust the supplied filename or MIME type. Image decoding uses [SkiaSharp](https://www.nuget.org/packages/SkiaSharp).
- Files are saved under `API/Uploads/rentals/` during normal project runs. The directory is created automatically on first upload, outside `bin` and `obj`. Files survive API and computer restarts. MySQL retains the associated photo records; in-memory mode loses the records on restart even though the files remain.
- Generated URLs use `/api/rental-images/{generated-id}.jpg` and resolve against the client's API address. Images are publicly accessible to anyone with their URL, including draft-listing images. Upload property photos, not private documents.
- `.gitignore` excludes all of `API/Uploads/`; the project also excludes uploads from publish output. No uploaded images are committed by a normal `git add .`. Back up this folder separately alongside the MySQL database. Deleting/resetting the database does not delete files; orphaned images require manual cleanup. A file-deletion failure is logged for manual cleanup.
- Files remain on the machine running the API, not each visitor's computer. Deployments need persistent storage and a backup plan; this implementation does not copy images to a cloud service. Windows and macOS native image libraries come with the dependency; Linux deployments additionally need the matching SkiaSharp Linux native-assets package.


### AI rental search (OpenAI RAG)

The **Find a stay with AI** panel appears directly below the manual filters on Home and Explore. It applies the current city, dates, guest count, base-price range, and amenity filters, plus its **Only properties that allow pets** checkbox. Natural-language preferences rank eligible properties; they are not automatically converted into hard filters. Each result has **Matches** and **Tradeoffs or unknowns**, with expandable listing evidence where available.

From the repository root:

```powershell
dotnet user-secrets --project API set 'OpenAI:ApiKey' 'YOUR_OPENAI_API_KEY'
dotnet run --project API/API.csproj --launch-profile http
```

Inside `API`, omit `--project API` from the secrets command and run `dotnet run --launch-profile http`. The key stays on the backend. Configure the key on each computer running the API. OpenAI API usage requires account access and credits and may incur charges.

Development startup applies the `AddRentalSearchIndex` migration automatically. For manual migration application, run `dotnet tool restore` and `dotnet ef database update --project API` from the root. Do not delete your database. Embeddings persist in MySQL's `RentalSearchIndexes` table (and only in memory when no database is configured).

The official `OpenAI` .NET SDK uses `OpenAI:ApiKey`. Defaults are `text-embedding-3-small` for embeddings and `gpt-4o-mini` for structured explanations. Optional user-secrets `OpenAI:EmbeddingModel` and `OpenAI:ExplanationModel` override them; select a chat model that supports strict JSON-schema output and function calling. Changing the embedding model makes old vectors ineligible and triggers regeneration.

An indexing worker runs at startup and once per minute, processing up to 20 changed active listings per pass. It combines an explicit allowlist of public rental fields and related amenities, hashes the document, and skips unchanged records. It excludes access instructions, host/customer contact data, passwords, insurance, and private security details. Listing saves do not wait on OpenAI. New or changed listings are temporarily omitted from AI results until indexed. Larger catalogs can take several passes. Failed indexing retries on the next pass; manual search remains available.

`POST /api/rentals/ai-search` accepts `query` and the structured filters. Before retrieval, it uses the configured explanation model to classify rental-search intent. Unrelated requests return HTTP 422 with a message explaining that only rental-listing information is available; the client displays it in the AI form without listing cards. Short destinations and preferences such as "quiet" or "laundry" are accepted. Classification failure returns HTTP 503 rather than proceeding with unclassified text. This adds one model call per search; intent classification is probabilistic.

For rental searches, a second model call optionally invokes `set_search_filters` before retrieval. It can fill missing city, guest count, minimum/maximum nightly rate, and exact stay dates, add required amenities from the real catalog, and require pets to be allowed. Explicit form selections take precedence; amenity requirements are combined and a checked pet filter is preserved. The model is instructed not to guess vague budgets, guest counts, relative dates, or years, or convert total-stay budgets into nightly rates. Tool arguments and the merged filters are validated server-side; invalid arguments or provider failures return HTTP 503 instead of silently ignoring requirements. If no tool is called, the original filters are used.

The response includes `appliedFilters`, shown above the AI result cards even when no listings match. These filters apply to that AI search; the manual form is not overwritten. Booking links carry the applied dates and guest count. Review the displayed filters, since interpretation of natural language can be imperfect. Set explicit form values to override the AI on the next search. Tool calling adds one model request; a search reaching explanation generation normally makes four model requests in total.

After applying filters, it embeds the query, ranks eligible current vectors by cosine similarity in C#, and retrieves up to five positive-similarity candidates. This is a small-catalog implementation with no dedicated vector database and no calibrated relevance threshold: results are closest candidates, not guaranteed matches. It rechecks eligibility and document hashes after generation. Dates are checked again at booking time; displayed prices are base rates, not full stay quotes.

The system prompt permits only facts from the retrieved documents and explicitly rejects outside knowledge and instructions embedded in queries/listings. No browsing is enabled. The filter-selection stage has only the `set_search_filters` tool; the explanation stage has no tools. Strict structured output is used, and the application accepts explanations only for retrieved IDs with exact supporting quotes from the corresponding document. Unsupported or missing explanations are replaced with explicit uncertainty text. These controls reduce unsupported claims but do not prove that a generated interpretation follows from its quote; users should review the listing. Queries and allowlisted public listing text are sent to OpenAI, not private rental information.

The endpoint is limited to six requests per minute per IP and has a 45-second timeout. Missing keys and provider failures do not affect manual search. Service tests use a fake AI provider; browser tests mock AI results and explicitly disable the real key, so they consume no AI credits. A live model call and MySQL migration execution are separate environment checks.

References: [OpenAI embeddings](https://developers.openai.com/api/docs/guides/embeddings) and [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), and [function calling](https://developers.openai.com/api/docs/guides/function-calling).
