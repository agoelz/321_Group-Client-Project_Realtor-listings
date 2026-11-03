# MIS 321 Rental Booking API — Codex Implementation Instructions

## Mission

Implement a RESTful rental-property booking API (similar in scope to a small Airbnb backend) in the **existing ASP.NET Core Web API project**. The project starts from the standard **controller-based `dotnet new webapi --use-controllers`** template. The developer will configure a permissive CORS policy initially; **preserve the existing CORS configuration** rather than replacing it. CORS is not authentication or authorization.

Use the requirements in this document as the source of truth. Prioritize a correct, compilable, testable backend over unnecessary infrastructure. Do not generate a separate frontend.

## Inspect before coding

1. Inspect the existing project, target .NET version, installed packages, `Program.cs`, and namespaces. Adapt to the actual project rather than overwriting it wholesale.
2. **Do not install or configure MySQL, Entity Framework Core, another database, migrations, connection strings, or persistent file storage in this phase.** The API must run independently without any external data service.
3. Use an **in-memory data store** registered as a singleton through dependency injection. Data is held in application memory and resets whenever the API process restarts. Keep data access behind interfaces so a later phase can swap in MySQL without rewriting controllers or business rules.
4. Preserve existing endpoints and settings unless they conflict with these requirements. Remove template/demo endpoints only if they are unused and safe to remove.
5. Build incrementally. At completion, run `dotnet build` and available tests, fix failures, and report any environmental blockers. No database server is required to build, run, or test.

## Suggested architecture

- `Models/` — plain C# entity classes with the properties and relationships below; no ORM attributes required.
- `Data/` — `IAppDataStore` (or cohesive entity-specific repository interfaces) and `InMemoryAppDataStore` implementation. Store entity collections in memory and provide thread-safe ID generation, lookup, create, update, and delete operations.
- `DTOs/Requests/` and `DTOs/Responses/` — models for inbound/outbound JSON; do **not** expose internal entity objects directly from controllers.
- `Controllers/` — attribute-routed REST endpoints and appropriate HTTP status codes.
- `Services/` — booking validation, availability, pricing, authentication, and other nontrivial business logic.
- Optionally `Enums/`, `Middleware/`, and tests as appropriate. Keep the storage abstraction simple; it exists specifically to enable later database integration.

Use dependency injection; register the in-memory store as a **singleton**, so all requests share its state. Keep controllers thin. Use proper request validation, UTC timestamps for instants, and `DateOnly` for booking dates. Use `decimal` for all monetary amounts, never `float`/`double`. Do not fake asynchronous operations: synchronous in-memory methods are fine; preserve clean interfaces that can later support async I/O.

**Memory-only lifecycle:** no saving to disk, no migrations, no external services, and no durability guarantees. Optional clearly labeled seed/demo records can make endpoints easier to test. Do not retain plaintext passwords or payment secrets in seed data. Ensure multi-step operations (especially booking creation) are atomic under concurrent requests using an appropriate lock/synchronization mechanism.

## Entities and properties

Use C# PascalCase names and integer or GUID IDs consistently. Fields tagged **derived** may be calculated from in-memory collections rather than stored; avoid synchronization bugs. Reasonable optionality/nullability, enums, defaults, and navigation properties are expected.

### 1. Customer

- `CustomerId` (PK)
- `FirstName`, `LastName`
- `Email` (unique, normalized for comparisons)
- `PhoneNumber`
- `PasswordHash` (**internal only; never returned in any response**)
- `BillingAddress` (may be an owned value object or structured columns)
- `PreferredCommunicationMethod`
- `EmergencyContact`
- `AccountCreationDate`, `LastLoginDate`
- `AccountStatus` (active/suspended/deactivated)
- `EmailVerified` (optional, if verification is actually implemented; do not imply verification occurs when it does not)
- `TotalBookings` (**derived**)
- `TotalAmountSpent` (**derived**, define which payment/booking statuses count)

**Do not store individual booking dates, guest counts, special requests, or reviews on Customer.** They belong to Booking or Review records.

### 2. Host

- `HostId` (PK)
- `FirstName`, `LastName`
- `Email` (unique)
- `PhoneNumber`
- `HostDescription`
- `DateRegistered`
- `VerificationStatus` (optional, only if meaningful)

A host can own multiple rentals. Hosts and customers can remain separate models for this class project; document that a production application could unify identities/roles.

### 3. Rental

- `RentalId` (PK), `HostId` (FK)
- `ListingTitle`, `Description`, `PropertyType`
- `PropertyStatus` (draft/pending-review/active/suspended)
- `StreetAddress`, `ApartmentNumber` (nullable), `City`, `State`, `ZipCode`
- `Latitude`, `Longitude` (nullable), `PropertyTimeZone`
- `MaximumGuests`, `SquareFootage` (nullable)
- `NumberOfBeds`, `NumberOfBathrooms`
- `NightlyRate`, `WeekendRate` (nullable), `SeasonalRates` (separate structured records if necessary; do not store unqueryable CSV strings)
- `CleaningFee`, `SecurityDeposit`, `LocalTaxRate` or a clearly documented tax representation
- `CancellationPolicy`
- `MinimumStayNights`, `MaximumStayNights`
- `CheckInWindowStart`, `CheckInWindowEnd`, `CheckOutWindowStart`, `CheckOutWindowEnd` (appropriate time-only types)
- `ParkingAvailability`, `AccessibilityAccommodations`
- `PetPolicy`, `SmokingPolicy`, `QuietHours`, `EventRestrictions`
- `AccessInstructions` (**sensitive operational detail — do not return publicly; reveal only to authorized parties when appropriate**)
- `HouseRules`, `SleepingArrangements`, `SecurityFeatures`, `NearbyAttractions`, `InsuranceInformation` (treat potentially sensitive insurance details as nonpublic)
- `ListingCreationDate`, `LastUpdatedDate`, `PublishedDate` (nullable)
- `AvailabilityStatus` (derived from blocks/bookings or explicitly define its meaning)
- `AverageRating`, `TotalReviews`, `TotalBookings` (**derived**)
- `InstantBookingEnabled` (recommended)
- `CheckInMethod` (recommended)

**Amenities/tags:** represent amenities with separate C# models using `Amenity` (`AmenityId`, `Name`) and `RentalAmenity` (`RentalId`, `AmenityId`) association records, and enforce uniqueness on the `(RentalId, AmenityId)` pair in memory. Initial amenity examples: Wi-Fi, linens, AC, washer, dryer. Return amenity names/IDs on rental responses.

**Seasonal prices:** if modeled separately, use `RentalSeasonalRate` (`Id`, `RentalId`, `StartDate`, `EndDate`, `NightlyRate`) and validate that date ranges are ordered. If business requirements around overlapping seasonal rates are undefined, document the selected priority and validation.

### 4. Booking / Reservation

- `BookingId` (PK), `CustomerId` (FK), `RentalId` (FK)
- `BookingCreationDate`
- `CheckInDate`, `CheckOutDate`
- `NumberOfAdults`, `NumberOfChildren`, `NumberOfInfants`, `NumberOfPets`
- `NumberOfGuests` (**derived or validated total; clearly define infant handling**)
- `SpecialRequests` (nullable)
- `NightlyRateAtBooking`, `NumberOfNights`
- `CleaningFee`, `Taxes`, `Discounts`, `TotalBookingAmount` (price snapshot)
- `BookingStatus` (pending/confirmed/cancelled/completed/no-show)
- `CancellationDate`, `CancellationReason`
- `GuestConfirmation`
- `CheckInCompletionStatus`, `CheckOutCompletionStatus`

Booking dates and pricing are **snapshots**: changing a rental's listing price should not rewrite historic booking totals. Define whether the check-out date is exclusive (recommended), and apply that convention everywhere.

### 5. Payment / Transaction

- `PaymentId` (PK), `BookingId` (FK), `CustomerId` (FK)
- `PaymentMethod` (**type or provider token/reference, not raw card information**)
- `PaymentAmount`, `Currency` (ISO 4217 code, e.g. USD)
- `PaymentDate`
- `PaymentStatus` (pending/succeeded/failed/refunded/partially-refunded)
- `TransactionType` (charge/refund etc.)
- `InvoiceReceiptNumber`
- `PaymentProviderTransactionId` (nullable, unique where relevant)
- `RefundAmount` (as applicable)

Do **not** store card numbers, CVVs, unencrypted payment credentials, or pretend a mock payment endpoint actually charged a card. For this course project, document and use a **simulated payment workflow** unless a real processor integration already exists; clearly label mock processing in code and API documentation.

### 6. Review / Rating

- `ReviewId` (PK), `CustomerId` (FK), `RentalId` (FK), `BookingId` (FK)
- `OverallRating`, `CleanlinessRating`, `AccuracyRating`, `CommunicationRating`, `LocationRating`, `ValueRating`
- `ReviewComments`
- `ReviewSubmissionDate`
- `HostResponse`
- `IsHidden` (or equivalent visibility status)

Validate ratings against a documented scale (e.g. integers 1–5). Confirm that the booking belongs to the customer and rental, and that only eligible completed bookings may be reviewed. Prefer one review per booking unless a different rule is documented. A separate `HostId` is unnecessary on a **rental review** because it can be reached through Rental; add it only for a distinct host-review feature.

### 7. RentalPhoto

- `PhotoId` (PK), `RentalId` (FK)
- `ImageUrl`, `Caption`, `DisplayOrder`

Store URLs/metadata, not binary images in the in-memory entity. Validate URLs and order. Actual file upload/storage can be out of scope; clearly document this.

### 8. AvailabilityCalendar

- `CalendarId` (PK), `RentalId` (FK)
- `Date`, `AvailabilityStatus`, `BlockedReason`

Enforce uniqueness of `(RentalId, Date)` if using one record per day. Clearly define the distinction between manually blocked days and days occupied by confirmed bookings; never allow accidental contradictory states. There is no requirement to pre-create an entry for every possible date. A clearer model such as `RentalDateBlock` is acceptable if endpoint semantics stay intuitive.

### 9. Notification

- `NotificationId` (PK), `CustomerId` (FK)
- `NotificationType`, `DeliveryMethod`, `DeliveryStatus`, `SentDate`
- `BookingId` (optional FK, when relevant)

Store notification records. Do not claim actual email/SMS delivery unless a sender is implemented; mock sends should be labeled as such.

### 10. Favorite / SavedRental

- `FavoriteId` (PK), `CustomerId` (FK), `RentalId` (FK), `DateSaved`
- Enforce uniqueness of `(CustomerId, RentalId)` in the in-memory store.

## Entity relationships and in-memory integrity

- Host **1-to-many** Rental.
- Customer **1-to-many** Booking; Rental **1-to-many** Booking.
- Booking **1-to-many** Payment (supports multiple attempts/refunds); Customer **1-to-many** Payment.
- Booking **0-or-1-to-1** Review (if enforcing one review per booking); Customer and Rental each **1-to-many** Review.
- Rental **1-to-many** RentalPhoto, AvailabilityCalendar, and optional RentalSeasonalRate.
- Customer **1-to-many** Notification and Favorite; Rental **1-to-many** Favorite.
- Rental **many-to-many** Amenity through RentalAmenity.

Treat the listed IDs as logical relationships, even though no database enforces foreign keys yet. Validate that referenced customers, hosts, rentals, and bookings exist before creating dependent records. Do not silently cascade-delete historical bookings/payments when a customer or rental is deleted. Prefer deactivate/archive semantics for historical business records. Enforce uniqueness and referential integrity in service/store methods, and avoid circular JSON graphs by returning DTOs only. Organize lookup methods to make replacing the in-memory store with a database straightforward.

## DTO policy — mandatory

**Every public API endpoint must accept request DTOs and return response DTOs**, not internal entity objects. Design separate DTOs for creation, update, and read as appropriate.

- `CustomerRegistrationRequest`: first/last name, email, phone, **plain password submitted over HTTPS**, etc. Hash in the authentication layer before storing in memory.
- `CustomerResponse`: allowed profile fields and identifiers; **never** `PasswordHash`, password, reset token, or other credentials.
- `LoginRequest`, `LoginResponse`: use a documented authentication flow; do not return hashes.
- `RentalCreateRequest`, `RentalUpdateRequest`, `RentalSummaryResponse`, `RentalDetailResponse`: exclude restricted access instructions from public views.
- `BookingCreateRequest`: customer/rental IDs (or derive customer from authenticated principal), dates, party size, and requests. **Do not trust client-supplied totals or rental prices.** Calculate server-side.
- `BookingResponse`: include status and server-calculated price breakdown.
- Payment, review, photo, availability, notification, and favorite DTOs should expose only fields appropriate for the caller.
- Map DTOs explicitly or with an existing mapper; avoid exposing sensitive fields via accidental future property additions.
- Validate all incoming DTOs (`[Required]`, length/range/email validation, and business checks); return useful validation errors.

`[JsonIgnore]` is acceptable as defense in depth but **is not a substitute for response DTOs**.

## Authentication, authorization, and security

Implement actual authentication/authorization before exposing customer-specific booking, payment, favorites, private listing details, or administrative mutations. ASP.NET Core Identity or a well-configured ASP.NET Core authentication scheme is preferred; use an established password hasher such as `PasswordHasher<TUser>` and verify hashes using its verification method. Never implement custom cryptographic hashing or store plaintext passwords. If the repository does not yet have auth, implement a minimal consistent authentication flow (register/login) and document token/cookie configuration; do not add insecure placeholder authentication that trusts a user-supplied `CustomerId`.

Authorization rules:

- Anonymous callers may list/view **active, public** rentals and visible reviews.
- Customers may read/change **their own** private profiles, bookings, favorites, and relevant notifications, not someone else's just by changing an ID.
- Hosts may create/manage **their own** rentals, media, blocks, and booking decisions; host ownership must be checked server-side.
- Admin-only operations (suspend listing, hide any review, etc.) must be protected or explicitly left unimplemented rather than publicly exposed.
- Private access instructions should only be revealed to authorized hosts and eligible confirmed guests when business rules permit.
- Never log passwords, hashes, tokens, payment secrets, or private access details.

Development-time CORS may allow any origin **but must not be represented as a security mechanism**. Note in the README that production CORS should be restricted; if credentials/cookies are used, don't combine wildcard origins with `AllowCredentials()`.

## REST endpoints

Use route naming consistent with `api/[controller]` or `api/<resource>`; prefer lowercase plural resources and noun-based routes. Suggested minimum surface (adapt when authentication/ownership requires a different shape):

| Resource | Suggested endpoints |
| --- | --- |
| Authentication | `POST /api/auth/register`, `POST /api/auth/login` |
| Customers | `GET /api/customers/me`, `PATCH /api/customers/me` |
| Hosts | `GET /api/hosts/{id}`, `POST /api/hosts`, `PATCH /api/hosts/{id}` (authorized) |
| Rentals | `GET /api/rentals`, `GET /api/rentals/{id}`, `POST /api/rentals`, `PATCH /api/rentals/{id}`, `DELETE /api/rentals/{id}` (archive/deactivate preferred) |
| Rental photos | `GET /api/rentals/{rentalId}/photos`, `POST /api/rentals/{rentalId}/photos`, `DELETE /api/rentals/{rentalId}/photos/{photoId}` |
| Amenities | `GET /api/amenities`; rental assignment through rental DTO or `PUT /api/rentals/{id}/amenities` |
| Availability | `GET /api/rentals/{id}/availability?start=...&end=...`, `PUT /api/rentals/{id}/availability/{date}` (host-owned) |
| Bookings | `GET /api/bookings/{id}`, `GET /api/bookings/mine`, `POST /api/bookings`, `POST /api/bookings/{id}/cancel`; host views of their rental bookings |
| Payments | `GET /api/bookings/{bookingId}/payments`, `POST /api/bookings/{bookingId}/payments` (document simulated payments) |
| Reviews | `GET /api/rentals/{id}/reviews`, `POST /api/bookings/{bookingId}/review`, `PATCH /api/reviews/{id}` (authorized), host response as appropriate |
| Favorites | `GET /api/customers/me/favorites`, `POST /api/customers/me/favorites`, `DELETE /api/customers/me/favorites/{rentalId}` |
| Notifications | `GET /api/customers/me/notifications` (delivery integration optional) |

Design consistent paging/filtering for collection endpoints (`page`, `pageSize` or equivalent); support basic rental search by city, guest capacity, dates, price range, and amenities when feasible. Include OpenAPI/Swagger if compatible with the installed template.

Use HTTP semantics:

- `200 OK` for successful reads/updates; `201 Created` with `Location`/`CreatedAtAction` for newly created resources; `204 No Content` for successful no-body deletions.
- `400 Bad Request` for malformed input; `401 Unauthorized` when unauthenticated; `403 Forbidden` when authenticated but disallowed; `404 Not Found` for missing/inaccessible resources as appropriate; `409 Conflict` for overlapping bookings/duplicate favorites/conflicting state changes.
- Use standardized error responses (`ProblemDetails` / validation problem details) without leaking internal exception details.

## Required business rules

1. **No double-booking:** before confirmation, reject overlapping active/confirmed reservations for the same rental, plus any manually blocked dates. Check date ranges using `existing.CheckInDate < requested.CheckOutDate && requested.CheckInDate < existing.CheckOutDate` (exclusive checkout). **Make the availability check plus booking insertion atomic** with appropriate in-process synchronization. A simple unsynchronized read-before-write is insufficient. Document that this only protects one running API instance; cross-instance/database guarantees belong to the later persistence phase.
2. **Booking validity:** check-in precedes check-out; stay within rental min/max nights; rental is active; guest count/pets meet rules; requested dates respect availability.
3. **Pricing:** calculate nightly/seasonal/weekend rates, cleaning, discounts, taxes and total on the server; snapshot amounts at booking. Document calculation and rounding rules. Do not let clients directly edit confirmed financial totals.
4. **Status transitions:** reject impossible transitions (e.g. cancelled -> confirmed without a defined rebooking flow). Cancellation updates state, retains historical records, and uses a coherent refund policy. Differentiate booking, payment, property, and calendar statuses.
5. **Review eligibility:** only the customer for a qualifying completed booking can post the associated review; validate rating range and one-review-per-booking rule.
6. **Data integrity:** prohibit negative fees/amounts, impossible guest counts, duplicate favorites, invalid calendar dates, invalid foreign keys, and unreasonably long input.
7. **Sensitive operations:** authorization checks must not be based solely on user IDs supplied in request bodies or routes.

## Phased implementation order

1. Define plain C# entity classes, IDs, relationships, and enums. Implement and register a singleton thread-safe in-memory data store behind an interface; no database packages or configuration.
2. Implement request/response DTOs, validation, error handling, and mapping.
3. Implement authentication + role/ownership checks (or integrate with existing authentication). Be explicit that in-memory account state disappears on restart; signing key/session configuration should follow standard ASP.NET Core practices.
4. Implement public rentals, host-owned rental management, photos, amenities, and availability.
5. Implement bookings with availability checks, pricing, lifecycle, and in-process conflict protection.
6. Implement simulated payments, reviews, favorites, notifications, and derived statistics.
7. Add tests and usage documentation. If there is too much scope to complete at once, prioritize phases 1–5 and explicitly document unfinished work rather than creating stubs that appear functional.

## Tests and acceptance criteria

Create integration or focused service tests where feasible. At minimum, cover:

- Customer registration stores a **hash**, never plaintext; login succeeds/fails appropriately.
- Customer response JSON never includes `PasswordHash`; anonymous or unrelated users cannot view private customer or booking data.
- Public rental responses exclude access instructions and private insurance/security details.
- Booking rejects overlapping dates, blocked dates, invalid party size, invalid check-in/check-out ordering, and inactive listings.
- Cancellation releases booking availability according to status rules without destroying history.
- Booking price is calculated server-side and remains stable after listing price changes.
- A customer cannot review someone else's booking; one review per booking.
- Users cannot edit another host's rentals or another customer's favorites/payments.
- Monetary data round-trips with decimal precision and correctly records payment/refund statuses.
- `dotnet build` succeeds; tests run without MySQL, EF Core, or any other database.
- Data created through one request is available through subsequent requests while the API runs, and disappears after restart.
- Concurrent requests cannot create two confirmed overlapping bookings in the same API process.

## Documentation and delivery

Update `../docs/README.md` with:

- Prerequisites and exact `dotnet restore`, `dotnet build`, and `dotnet run` commands; any configuration needed for authentication; how to test using Swagger/OpenAPI or HTTP requests.
- Clear statement: **all entity data is stored only in memory and is lost when the API restarts**. No MySQL/EF Core/database configuration is used in this version.
- A brief guide to the future upgrade path: replace the in-memory data-store implementation with a MySQL-backed one while retaining models, DTOs, controllers, and business rules where possible. **Do not implement this upgrade yet.**
- How authentication works and sample requests, including an authenticated booking flow.
- Key endpoints and DTO examples; any enum/status values and important validation constraints.
- CORS caveat and the **mock payment/notification** limitations.
- Any deliberate simplifications or requirements not yet implemented.

Do not silently drop any fields from the entity list. If a field is derived, protected, modeled as an owned object, or intentionally deferred, document where/how it is represented. Use clear comments only where the reasoning is non-obvious. **Deliver working source code, not just a design document.**
