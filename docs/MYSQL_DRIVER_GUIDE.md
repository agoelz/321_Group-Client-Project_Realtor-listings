# Connect the rental API to MySQL using a driver

The companion [database schema](../database/001_create_realtor_listings.sql) creates 13 tables from
`API/Models/Entities.cs` (the actual model file in this project). The API still
uses memory: this delivery adds a schema and instructions, not a persistence implementation.
The earlier memory-only phase in `API/AGENTS.md` describes the existing implementation;
these instructions describe the next phase you requested.

## 1. Create the database in Workbench

1. Start your MySQL **server** and open its connection in MySQL Workbench.
   Workbench is a client; installing it alone does not install a running server.
2. Run `SELECT VERSION();`. This script requires MySQL 8.0.16 or newer, with
   enforced CHECK constraints; MySQL 8.4 is a suitable target. It is not a MariaDB script.
3. Choose **File > Open SQL Script**, select `001_create_realtor_listings.sql`,
   and review it. It creates a schema named `realtor_listings`.
4. Enable stopping on SQL errors. Clear any text selection and execute the
   entire script using the execute-script lightning button.
5. Refresh **Schemas**, expand `realtor_listings`, and inspect its tables.
   The final results should show 13 tables and five amenities.

Use this as an initial schema for an empty database. It never drops tables, but
it intentionally fails if a table already exists. Do not repeatedly run it to
upgrade an existing database. MySQL DDL commits automatically; a failed script
may leave earlier tables created. Diagnose the first error and use a fresh,
differently named development schema if needed. Future changes belong in numbered
ALTER scripts, not edits silently applied to an existing database.

There is no live-data export here. Existing in-memory records disappear when the
old API restarts. If you need those records, export/import them separately before
stopping the process, retaining their IDs and existing password hashes.

## 2. Understand the schema conventions

| C# model value | MySQL representation | Driver convention |
| --- | --- | --- |
| `Guid` | ASCII `CHAR(36)` | Write `id.ToString("D")`; read `Guid.Parse(...)` |
| Enum | Case-sensitive `VARCHAR` plus allowed-value CHECK | Write `value.ToString()`; read `Enum.Parse<T>(...)` |
| Money | `DECIMAL(18,2)` | Read/write `decimal`; validate precision before writing |
| Tax rate | `DECIMAL(18,10)` | Fraction, e.g. `0.08`; define/validate at most ten fractional digits |
| Latitude/longitude | `DECIMAL(10,7)` | Validate/round to seven fractional digits deliberately |
| `DateOnly` | `DATE` | Pass a midnight `DateTime`; read with `DateOnly.FromDateTime(...)` |
| `TimeOnly` | `TIME(6)` | Pass `ToTimeSpan()`; read with `TimeOnly.FromTimeSpan(...)` |
| `DateTimeOffset` | `DATETIME(6)` in UTC | Write `.UtcDateTime`; read as UTC, then construct `DateTimeOffset` |
| Nullable value | SQL `NULL` | Pass `DBNull.Value`; check `reader.IsDBNull(...)` |

The original offset is not stored; UTC preserves the instant. MySQL dates start
at year 1000, so reject earlier .NET dates. Date/time fractional seconds have
microsecond precision. The database does not preserve .NET's final 100 ns digit.

All stored entity properties are represented. `NumberOfGuests` and
`NumberOfNights` remain computed C# properties. Ratings, totals, and availability
shown in responses remain queries/calculations rather than duplicated summary columns.
Booking prices are historical snapshots and must not be recalculated when a
rental's current rates change. All IDs and non-null fields must be supplied by
your INSERT statements; C# property initializers are not database defaults.

Long strings use TEXT with length CHECKs to avoid oversized MySQL rows. Email
uniqueness uses an accent-sensitive, case-insensitive collation; keep the existing
Trim/ToUpperInvariant normalization. Test non-ASCII email behavior if required;
database collation is not identical to .NET ordinal comparison.

Foreign keys restrict deletion so that deleting a customer, rental, or booking
cannot silently remove history. Archive/deactivate through existing status fields.
The payment table deliberately supports the current simulated USD charge workflow,
including refunds recorded on the original charge. A real payment processor or
separate refund transaction model needs a later schema and service change.

## 3. Create an application database user

In an administrator Workbench session, run the following after replacing the
password placeholder. These commands are intentionally not in the schema file.

```sql
CREATE USER 'realtor_api'@'localhost' IDENTIFIED BY 'REPLACE_WITH_A_UNIQUE_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE
ON realtor_listings.* TO 'realtor_api'@'localhost';
```

Use this user for local API requests. Keep schema administration separate.
For a remote database, use the host/account grants appropriate to that server
and its verified TLS connection settings; do not expose root credentials in the API.

## 4. Install the driver and configure the connection

Run these commands **from the API directory**, when you are ready to implement:

```powershell
dotnet add package MySqlConnector
dotnet user-secrets init
dotnet user-secrets set "ConnectionStrings:RealtorDb" "Server=localhost;Port=3306;Database=realtor_listings;User ID=realtor_api;Password=YOUR_PASSWORD_HERE;DateTimeKind=Utc;SslMode=Preferred"
```

MySqlConnector is the driver used throughout this guide; no EF Core package is
needed. `SslMode=Preferred` is for local development. For remote hosting, use
`SslMode=VerifyFull` with the server's trusted certificate setup.
User secrets are local development configuration, not an encrypted production
vault. Do not commit the password. Deployment can supply
`ConnectionStrings__RealtorDb` through a secret environment setting.

Add this registration to `Program.cs` before `builder.Build()`:

```csharp
using MySqlConnector;

// Alongside your existing registrations:
var connectionString = builder.Configuration.GetConnectionString("RealtorDb")
    ?? throw new InvalidOperationException("Missing RealtorDb connection string.");
builder.Services.AddMySqlDataSource(connectionString);
```

The current driver includes this DI support in its core package. A data source
manages connection pooling. Open/dispose a connection for an operation; do not
share one open connection globally or run parallel commands on the same connection.
Registration alone does not change where your services save records.

## 5. Prove the connection with a small repository

Create `Data/AmenityRepository.cs` as a first exercise. This is a complete example
using the seeded data, with no authentication data involved:

```csharp
using API.Models;
using MySqlConnector;

namespace API.Data;

public sealed class AmenityRepository(MySqlDataSource source)
{
    public async Task<IReadOnlyList<Amenity>> ListAsync(CancellationToken ct = default)
    {
        await using var connection = await source.OpenConnectionAsync(ct);
        await using var command = connection.CreateCommand();
        command.CommandText = "SELECT Id, Name FROM Amenity ORDER BY Name";
        await using var reader = await command.ExecuteReaderAsync(ct);
        var result = new List<Amenity>();
        while (await reader.ReadAsync(ct))
        {
            result.Add(new Amenity
            {
                Id = Guid.Parse(reader.GetString(0)),
                Name = reader.GetString(1)
            });
        }
        return result;
    }
}
```

Register it using `builder.Services.AddScoped<AmenityRepository>();`. First call
it from a development integration test and verify the five names. When wiring
an endpoint, map these entities to your existing response DTOs; do not expose
database entities directly. Do not mix these seeded amenity IDs with the randomly
generated amenities in the old store during real rental creation.

## 6. Replace memory-oriented access with explicit SQL operations

The current `IDataSession` has All/Find/Add/Remove and services mutate live object
references inside `store.Execute(...)`. A SQL driver does not track those changes.
Avoid implementing `All<T>()` by downloading every database table.

Introduce focused interfaces/repositories such as `ICustomerRepository`,
`IHostRepository`, `IRentalRepository`, and `IBookingRepository`. Methods should
express actual queries: `FindByEmailAsync`, `FindByIdAsync`, `InsertAsync`,
`UpdateProfileAsync`, `SearchAsync`, and `FindOverlapsAsync`.
Use a shared connection/transaction for multi-repository operations (a small
transaction session or unit-of-work abstraction can carry both). Repository
methods participating in a transaction must not open their own connections.

For example, a customer lookup command should be parameterized:

```csharp
command.CommandText = """
    SELECT Id, FirstName, LastName, Email, PhoneNumber, PasswordHash,
           BillingAddress, PreferredCommunicationMethod, EmergencyContact,
           AccountCreationDate, LastLoginDate, AccountStatus
    FROM Customer WHERE Email = @email
    """;
command.Parameters.AddWithValue("@email", email.Trim().ToUpperInvariant());
```

Map every selected property back to a `Customer`. Keep that internal: never
return PasswordHash in a response or log it. The existing password hasher stays
in `AccountService`; SQL must receive the hash, never the submitted password.

Registration needs an INSERT covering every stored customer field:

```sql
INSERT INTO Customer
    (Id, FirstName, LastName, Email, PhoneNumber, PasswordHash, BillingAddress,
     PreferredCommunicationMethod, EmergencyContact, AccountCreationDate,
     LastLoginDate, AccountStatus)
VALUES
    (@id, @firstName, @lastName, @email, @phone, @hash, @billing,
     @communication, @emergency, @createdUtc, @lastLoginUtc, @status);
```

Bind values with command parameters and call `ExecuteNonQueryAsync(ct)`.
Use `customer.Id.ToString("D")`, `customer.AccountCreationDate.UtcDateTime`,
and `customer.AccountStatus.ToString()` for the corresponding parameters.
Use `(object?)customer.LastLoginDate?.UtcDateTime ?? DBNull.Value` for the nullable timestamp.
Check affected rows for writes. Translate duplicate-key error 1062 to an
appropriate 409 conflict; a prior SELECT alone cannot prevent concurrent duplicates.
Handle other constraint failures deliberately without returning raw SQL errors.
Parameterize values, and allowlist any dynamic sort/column names.

Changes needed in your existing files:

| File/component | Required change |
| --- | --- |
| `AccountService` | Await customer/host repositories; explicitly persist profile, password rehash, and LastLoginDate updates |
| `RentalService` | Query/filter/page in SQL; use UPDATE instead of Remove/Add; save rental, amenities, and seasonal rates together |
| `BookingService` | Save bookings, notifications, payments/refunds in transactions; implement locking below |
| `CommunityService` | Query reviews/favorites/notifications and explicitly INSERT/UPDATE/DELETE |
| `Rules` | Separate pure validation from async repository lookups; keep ownership checks server-side |
| `Mapping` / `RentalMapping` | Replace in-memory statistics and relationship scans with targeted queries; preserve response DTOs |
| Controllers | Await service calls and pass cancellation tokens; preserve routes, DTOs, authorization, and status codes |
| `Program.cs` | Register repositories and the data source; remove the singleton store only after its consumers are migrated |

Start with accounts and hosts, then rentals, then bookings and community features.
Keep development migration work isolated until a complete flow uses one source
of truth. Do not route account writes to MySQL while ownership/authorization
still reads those accounts from the in-memory store.

## 7. Preserve business rules with transactions

Schema-enforced rules include required relationships, unique customer/host emails,
one host per customer, one review per booking, unique favorites/amenities/date
blocks, rating ranges, valid enum names, basic date/price ranges, and booking total
arithmetic. Composite foreign keys ensure that review customer/rental IDs and
payment customer IDs match their booking. Notification ownership also matches
its booking when BookingId is supplied.

The following still require service logic: active accounts/listings, caller
ownership, no self-booking, local-time eligibility, capacity/pets, rental stay
limits, pricing and rounding, seasonal overlap, reservation overlap, valid status
transitions, completed-booking review eligibility, payment balances, refund policy,
and restricted fields in responses. SQL CHECKs cannot query other tables.

For availability-changing writes, use this protocol consistently:

1. Open a connection; begin an InnoDB transaction at **READ COMMITTED**.
2. Lock the rental with `SELECT Id FROM Rental WHERE Id = @rentalId FOR UPDATE`.
   If it does not exist, return 404. For an existing booking, obtain its rental ID,
   lock that rental first, then re-read/lock and validate the booking.
3. Recheck eligibility, pricing inputs, date blocks, and overlapping bookings.
4. Insert/update records and any notification with the same connection and transaction.
5. Commit only after all writes succeed; roll back on failure.

Overlap SQL matching your current `Rules.Occupies` definition:

```sql
SELECT Id FROM Booking
WHERE RentalId = @rentalId
  AND BookingStatus IN ('Pending', 'Confirmed', 'Completed', 'NoShow')
  AND CheckInDate < @endDate AND @startDate < CheckOutDate
  AND (@exceptId IS NULL OR Id <> @exceptId);

SELECT Id FROM RentalDateBlock
WHERE RentalId = @rentalId AND `Date` >= @startDate AND `Date` < @endDate;
```

Checkout is exclusive. In this project pending bookings reserve dates too;
cancelled bookings do not. An ordinary date index does not prevent overlaps.
Lock the rental row even when there are no bookings to lock. Creating, confirming,
cancelling, blocking/unblocking dates, and changing rental/seasonal pricing must
coordinate through that same rental lock to avoid conflicting decisions.
This serializes writes per rental across API instances, while different rentals
can proceed independently. Direct SQL that bypasses this protocol can violate
cross-record business rules; the schema alone is not a booking engine.

Driver transaction structure (operation-specific SQL goes inside the try):

```csharp
await using var connection = await source.OpenConnectionAsync(ct);
await using var transaction = await connection.BeginTransactionAsync(
    System.Data.IsolationLevel.ReadCommitted, ct);
try
{
    await using var command = connection.CreateCommand();
    command.Transaction = transaction; // Set this on EVERY command in the operation.
    command.CommandText = "SELECT Id FROM Rental WHERE Id = @id FOR UPDATE";
    command.Parameters.AddWithValue("@id", rentalId.ToString("D"));
    var found = await command.ExecuteScalarAsync(ct);
    // Check found, validate, run availability queries, then INSERT/UPDATE.
    // Dispose each reader before executing the next command.
    await transaction.CommitAsync(ct);
}
catch
{
    await transaction.RollbackAsync(CancellationToken.None);
    throw;
}
```

Payments/refunds must also serialize balance calculations, e.g. by locking the
rental first and then the booking, in the same order in every workflow. Otherwise
two requests could both see the same unpaid balance. Keep refund changes, booking
status updates, and notifications atomic. Retry an entire rolled-back transaction
on a deadlock only with a bounded policy; do not blindly retry a write after an
ambiguous connection failure at commit.

For reviews, verify the booking is Completed inside the transaction, insert with
its actual customer/rental IDs, and rely on the unique BookingId constraint for
duplicate races. Never trust a caller-supplied CustomerId for authorization.

## 8. Persist authentication keys separately

`MemoryKeyRepository` is for ASP.NET Data Protection keys, not business records.
`UseEphemeralDataProtectionProvider()` means tokens become invalid on restart.
After persisting accounts, decide whether that logout behavior is acceptable.
To keep tokens valid, replace the ephemeral provider with a persistent, protected
Data Protection key store and consistent application name. Multiple API instances
need the same protected key ring. Do not turn the password hash into a token key.

## 9. Verify the migration

The schema received static model/relationship checks, but was not executed against
a server in this environment: no MySQL executable was available and Docker's
engine was not running. Run the following checks against your development server.

After importing:

```sql
SELECT COUNT(*) AS TableCount FROM information_schema.tables
WHERE table_schema = 'realtor_listings' AND table_type = 'BASE TABLE';
SELECT COUNT(*) AS AmenityCount FROM realtor_listings.Amenity;
SHOW CREATE TABLE realtor_listings.Booking;
SHOW CREATE TABLE realtor_listings.Review;
```

Expected counts are 13 and 5. Inspect that CHECKs and foreign keys exist.
Then test the implemented API against MySQL:

- Register and log in; restart the API and log in again with the same account.
- Create a host/rental; confirm IDs and decimals survive restart.
- Duplicate email/favorite/review writes fail with useful API responses.
- Invalid foreign keys, negative amounts, reversed dates, and ratings outside 1-5 fail.
- Another customer's booking cannot be read, modified, paid, or reviewed.
- Two concurrent overlapping reservations allow only one success; test with two
  independent API instances/connections, not just sequential calls.
- A booking racing a manual date block cannot succeed together for the same dates.
- Force failure after the booking insert but before notification insert; both roll back.
- Concurrent payments cannot exceed the amount due; cancellation/refunds remain coherent.
- Listing price changes do not change historical totals; cancelled dates become available.
- Public DTOs still exclude password hashes and private access instructions.
- Run `dotnet build` and the existing test harness; add MySQL integration tests
  separately because passing memory-backed tests does not validate database behavior.

## References

- [MySqlConnector basic commands and parameters](https://mysqlconnector.net/tutorials/basic-api/)
- [MySqlConnector dependency injection](https://mysqlconnector.net/tutorials/dependency-injection/)
- [MySQL CHECK constraints and restrictions](https://dev.mysql.com/doc/refman/8.4/en/create-table-check-constraints.html)
- [MySQL locking reads](https://dev.mysql.com/doc/refman/8.4/en/innodb-locking-reads.html)
- [Workbench execute-script toolbar](https://dev.mysql.com/doc/workbench/en/wb-sql-editor-toolbar.html)
