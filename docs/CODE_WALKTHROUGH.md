# Reading the project

The source comments explain each file's role, its major methods, and the less obvious statements inside them. Start with one request and follow its calls; you do not need to understand every file at once.

## Follow a host profile request

1. [API/Program.cs](../API/Program.cs) registers controllers and their dependencies. `MapControllers()` connects the route attributes to incoming requests.
2. [HostsController.cs](../API/Controllers/HostsController.cs), `Get`, matches `GET /api/hosts/{id}`. ASP.NET Core converts the route ID to a `Guid` and supplies `AccountService` to the controller.
3. [AccountService.cs](../API/Services/AccountService.cs), `GetHost`, asks the store to run an operation. The callback variable `db` is an `IDataSession`, not a MySQL connection.
4. [Rules.cs](../API/Services/Rules.cs), `Find<Host>`, calls `db.Find<Host>(id)` and throws a 404 error if the host is absent.
5. [InMemoryAppDataStore.cs](../API/Data/InMemoryAppDataStore.cs), `Session.Find`, looks up the ID in the host dictionary. `Execute` holds a shared lock while the operation runs.
6. [Mapping.cs](../API/Services/Mapping.cs), `Host`, copies public fields into the `HostResponse` defined in [Responses.cs](../API/DTOs/Responses/Responses.cs).
7. The DTO returns through the service and controller. ASP.NET Core serializes it as JSON with a successful HTTP status. [ApiException.cs](../API/Services/ApiException.cs) handles the error path instead.

For `GET /api/hosts/me`, follow `HostsController.Me` instead. `[Authorize]` requires a login, [ApiControllerBase.cs](../API/Controllers/ApiControllerBase.cs) reads the customer's identity from the token, and `MyHost` finds that customer's host profile. `Mapping.PrivateHost` includes contact fields in the owner-facing response.

## Follow an account operation

`AccountService` follows the same sequence for each operation: load data, check business rules, make changes, and return a response. Local variables such as `customer`, `host`, and `request` describe their purpose.

[AccountQueries.cs](../API/Data/AccountQueries.cs) gives account lookups and totals clear names, such as `FindCustomerByEmail`, `FindHostByCustomer`, and `CountCustomerBookings`. These are extension methods on the existing `IDataSession`: `db.FindCustomerByEmail(email)` calls a helper with `db` as its first argument. They require no additional dependency-injection registration and must run inside `store.Execute`. Keep duplicate checks and inserts together under that lock.

For customer responses, `AccountService.BuildCustomerResponse` obtains booking and spending totals before calling `Mapping.Customer(customer, totalBookings, totalAmountSpent)`. The customer mapper only formats supplied data; it no longer reads the store. Booking counts include cancelled history, while spending excludes failed/pending payments and subtracts refunds from settled charges.

For host updates, `Rules.OwnedHost` checks ownership before any changes. Public host responses still omit contact details. The service's public methods and controller routes are unchanged.

## Service and data responsibilities

The services keep each operation in a `store.Execute` callback: load records, authorize and validate, make changes, then build a response. Callbacks returning no data use the `Action` overload, so delete/archive operations do not need a dummy return value. Both overloads hold the same lock. The lock prevents concurrent access but does not roll back changes after an exception; validate before mutating shared records.

| File | Responsibility |
| --- | --- |
| [AccountQueries.cs](../API/Data/AccountQueries.cs) | Customer/host lookup and customer totals. |
| [BookingQueries.cs](../API/Data/BookingQueries.cs) | Bookings by customer or rental, payment history, and net payments. |
| [RentalQueries.cs](../API/Data/RentalQueries.cs) | Amenities, seasonal rates, photos, and manual date blocks. |
| [CommunityQueries.cs](../API/Data/CommunityQueries.cs) | Visible reviews, favorites, and notification records. |
| [Rules.cs](../API/Services/Rules.cs) | Shared authorization, date, and availability rules. |
| [RentalValidation.cs](../API/Services/RentalValidation.cs) | Cross-field listing validation and related-record checks. |
| [BookingPriceCalculator.cs](../API/Services/BookingPriceCalculator.cs) | Nightly rate selection, rounded taxes, and total price from supplied data. |
| [Mapping.cs](../API/Services/Mapping.cs) and [RentalMapping.cs](../API/Services/RentalMapping.cs) | Convert supplied values into entities or response DTOs, without reading the store. |

`RentalService.BuildSummary` gathers visible ratings and amenities. `BuildDetail` adds booking counts and seasonal rates. The mappers receive these values explicitly, so a mapping call no longer hides additional queries. Query results and entities must be used inside the store callback; the helpers are still in-memory queries, not a database adapter.

## Follow a browser reservation

1. [index.html](../Client/index.html) loads the single deferred [app.js](../Client/Resources/Scripts/app.js) script. The `#/booking?id=<rentalId>` route selects the rental details view.
2. `createBookingPage` loads the listing and constructs the reservation form. Shared `bindForm` and `values` helpers validate the form and convert its inputs into an object.
3. The `api` helper serializes that object as JSON, adds the bearer token, and uses `fetch` to send `POST /api/bookings`.
4. [BookingsController.cs](../API/Controllers/BookingsController.cs), `Create`, receives a validated `BookingCreateRequest` from [Requests.cs](../API/DTOs/Requests/Requests.cs).
5. [BookingService.cs](../API/Services/BookingService.cs), `Create`, verifies the account, dates, guest count, and availability. It supplies seasonal rates to `BookingPriceCalculator`, stores the calculated price snapshot, and maps a `BookingResponse`.
6. The controller returns `201 Created` with the DTO. The client parses the JSON and navigates to `#/stays?booking=<bookingId>` in the same document.
7. `bookingRecord` renders the stored price breakdown, status, and eligible action buttons. The server still checks every action independently.

## Client structure

The frontend has one HTML shell, `Client/index.html`, and one JavaScript file, `Client/Resources/Scripts/app.js`. All helpers and page factories are scoped inside the script's enclosing function; no frontend build step is needed. View markup and event handlers live in each page factory; the home hero template lives in index.html.

- `createApiClient`: HTTP requests, session storage, server configuration, and cancellation tied to the active route.
- `createUI`: shared form conversion, feedback, navigation, and duplicate-submission protection.
- `createAccountPage`: sign-in, registration, profile, favorites, and notifications.
- `createBookingPage`: rental details, price estimates, and reservation actions.
- `createOwnerPage`: host profile, listing editor, photos, availability, and guest reservations.
- `createStaysPage`: reservation cards, payments, cancellations, reviews, and shared host controls.
- `createSearchPage`: search forms, filters, AI matches, and paginated results for home and search views.
- `createCalendar` and `createAddressAutocomplete`: shared date selection and host address suggestions.
- `pages`, `navigate`, and `renderRoute`: hash routes, back/forward navigation, unknown-route recovery, and cancellation of pending requests when leaving a view.

Routes work both from `file://` and over HTTP. The API remains authoritative for prices, permissions, and booking state changes. Rendering escapes user-provided text.

## File roles

| Location | Responsibility |
| --- | --- |
| `API/Controllers` | Match URLs/verbs, receive DTOs and IDs, call services, select HTTP responses. |
| `API/DTOs/Requests` | Define accepted JSON/query input and individual-field validation. |
| `API/Services` | Apply business rules, check permissions, calculate prices, and map results. |
| `API/Models` | Define mutable internal records and their ID relationships. |
| `API/Data` | Implement storage access and authentication-key storage. |
| `API/DTOs/Responses` | Define the fields the client receives. |
| `Client/Resources/Scripts` | Fetch data, render HTML, and handle page interactions. |
| `Client/Resources/Styles` | Shared design, application layouts, and responsive rules. |
| `database` | MySQL schema SQL. |
| `docs` | Project overview, client guide, code walkthrough, and MySQL driver guide. |
| `Tests/API.Tests` | Direct service checks and real HTTP acceptance checks. |
| `Tests/Client.Tests` | Browser workflows against an isolated API process. |

The current `Program.cs` registers **both** the in-memory application store and MySQL's data source/`AmenityRepository`. These registrations are separate: controllers still reach the in-memory store through services. The repository's `ListAsync` method demonstrates SQL reads, but is not called by the current amenities endpoint. Registering it does not switch the application to MySQL. `Program.cs` nevertheless requires a `RealtorDb` connection-string setting at startup.

## Syntax used throughout the code

| Syntax | How to read it here |
| --- | --- |
| `=>` | An expression-bodied method's result, or the body of a function passed to another method. |
| `db => ...` | A function accepting a data session named `db`; `Execute` calls it under the store's lock. |
| `x ?? oldValue` | Use `oldValue` when `x` is null; used for partial edits. |
| `value?.Property` | Read the property only if `value` is not null. |
| `condition ? a : b` | Choose `a` if true, otherwise `b`. |
| `Guid?`, `decimal?` | A value that can also be null, often meaning optional input or no update. |
| `Find<Host>`, `PageResponse<T>` | Generic code specialized for a particular type. |
| `Where`, `OrderBy`, `Select` | Filter, sort, and transform a collection. |
| `Any`, `All`, `SingleOrDefault` | Ask whether any/all records match, or retrieve one match (null if none). |
| `async` / `await` | Wait for I/O without blocking the executing thread while it is pending. |
| C# `new(...)` | Construct an object whose type can be inferred from context. |
| JavaScript `...data` | Copy object properties or expand array values, depending on context. |

## Configuration files

JSON files remain valid JSON; their explanations belong here because strict JSON does not support comments.

- `API/appsettings.json`: application defaults, including logging/host settings. `Program.cs` reads `ConnectionStrings:RealtorDb` from the merged configuration; development secrets or environment variables may supply it.
- `API/appsettings.Development.json`: overrides applied when the environment is Development.
- `API/Properties/launchSettings.json`: local launch profiles, addresses, and environment settings used by IDEs and `dotnet run --launch-profile ...`.
- `Tests/Client.Tests/package.json`: defines the Node-based browser-test command and Playwright development dependency. The website itself has no npm build step.
- `Tests/Client.Tests/package-lock.json`: generated record of the exact dependency versions used by npm.

The `.csproj` files have inline XML comments explaining build settings and references. `bin`, `obj`, `node_modules`, and test artifacts are generated output; study the source files above rather than modifying generated copies.
