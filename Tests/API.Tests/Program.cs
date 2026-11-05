// Executable service-level checks: instantiate the real services with an isolated in-memory store.
// These tests bypass HTTP/model binding to exercise business rules directly; http_smoke.py covers HTTP.
// Run with: dotnet run --project Tests/API.Tests/API.Tests.csproj
using System.Collections.Concurrent;
using System.Text.Json;
using API.Data;
using API.DTOs.Requests;
using API.Models;
using API.Services;
using Microsoft.AspNetCore.Identity;

// Arrange shared dependencies. The controllable clock makes date-sensitive tests repeatable.
var store = new InMemoryAppDataStore();
var hasher = new PasswordHasher<Customer>();
var clock = new TestClock(new DateTimeOffset(2035, 1, 1, 12, 0, 0, TimeSpan.Zero));
var accounts = new AccountService(store, hasher);
var rentals = new RentalService(store, clock);
var bookings = new BookingService(store, clock);
var community = new CommunityService(store);
var checks = 0;

// Fail immediately on a false assertion; otherwise count and print the successful check.
void Check(bool condition, string name)
{
    if (!condition)
        throw new Exception("FAIL: " + name);
    checks++;
    Console.WriteLine("PASS: " + name);
}

// Expect an ApiException with a particular status. Returning normally is a test failure.
void Reject(int status, Action action, string name)
{
    try
    {
        action();
        throw new Exception("Expected rejection: " + name);
    }
    catch (ApiException e)
    {
        Check(e.StatusCode == status, name);
    }
}

// Create disposable users through the real registration service; this password is only a test fixture.
Guid Register(string email) => accounts.Register(new CustomerRegistrationRequest { FirstName = "Test", LastName = "User", Email = email, Password = "Test-password-123!" }).CustomerId;

// Use separate host, booking guest, and unrelated customer identities to test ownership boundaries.
var host = Register("host@example.test");
var guest = Register("guest@example.test");
var other = Register("other@example.test");

// Inspect storage only in this test to verify hashing, then test login and safe response mapping.
Check(
    store.Execute(db =>
{
    var c = db.Find<Customer>(guest)!;
    return c.PasswordHash != "Test-password-123!"
        && hasher.VerifyHashedPassword(c, c.PasswordHash, "Test-password-123!") != PasswordVerificationResult.Failed;
}),
    "password is hashed and verifiable");
Check(
    accounts.Login(new LoginRequest { Email = "GUEST@example.test", Password = "Test-password-123!" }) == guest,
    "normalized login");
Reject(
    401,
    () => accounts.Login(new LoginRequest { Email = "guest@example.test", Password = "wrong" }),
    "wrong password");
Reject(409, () => Register("GUEST@example.test"), "duplicate normalized email");
Check(
    !JsonSerializer.Serialize(accounts.Me(guest)).Contains("Password", StringComparison.OrdinalIgnoreCase),
    "profile has no credentials");
accounts.CreateHost(host, new HostCreateRequest { FirstName = "Host", LastName = "User", Email = "host@example.test" });

// Account queries must preserve normalization, ownership, and partial-update behavior.
var emptyProfile = accounts.Me(other);
Check(emptyProfile.TotalBookings == 0 && emptyProfile.TotalAmountSpent == 0, "new customer totals are zero");
var updatedProfile = accounts.Update(other, new() { FirstName = "Updated" });
Check(updatedProfile.FirstName == "Updated" && updatedProfile.LastName == emptyProfile.LastName
    && updatedProfile.Email == emptyProfile.Email && accounts.Me(other) == updatedProfile,
    "profile update persists and preserves omitted fields");
Reject(401, () => accounts.Login(new() { Email = "missing@example.test", Password = "Test-password-123!" }), "unknown login rejected");
Reject(403, () => accounts.MyHost(other), "customer without host profile rejected");
Reject(409, () => accounts.CreateHost(host, new() { Email = "different@example.test" }), "one host profile per customer");
Reject(409, () => accounts.CreateHost(other, new() { Email = " HOST@example.test " }), "host email normalized for duplicates");
var hostProfile = accounts.MyHost(host);
var otherHost = accounts.CreateHost(other, new() { FirstName = "Other", Email = "other-host@example.test" });
Reject(403, () => accounts.UpdateHost(guest, hostProfile.HostId, new() { FirstName = "Unauthorized" }), "host profile ownership enforced");
Reject(409, () => accounts.UpdateHost(other, otherHost.HostId, new() { Email = " HOST@example.test ", FirstName = "Rejected" }), "duplicate host email update rejected");
Check(accounts.MyHost(other).FirstName == "Other", "rejected host update leaves profile unchanged");
var updatedHost = accounts.UpdateHost(host, hostProfile.HostId, new() { Email = " HOST@example.test ", HostDescription = "Updated description" });
Check(updatedHost.Email == "HOST@EXAMPLE.TEST" && updatedHost.FirstName == hostProfile.FirstName
    && updatedHost.HostDescription == "Updated description" && accounts.MyHost(host) == updatedHost,
    "host update accepts own email and preserves omitted fields");
Check(!JsonSerializer.Serialize(accounts.GetHost(hostProfile.HostId)).Contains("Email"), "public host excludes contact email");
Reject(404, () => accounts.GetHost(Guid.NewGuid()), "missing host returns not found");

var inactive = Register("inactive@example.test");
store.Execute(db => db.Find<Customer>(inactive)!.AccountStatus = AccountStatus.Suspended);
Reject(401, () => accounts.Login(new() { Email = "inactive@example.test", Password = "Test-password-123!" }), "inactive login rejected");
Reject(403, () => accounts.Me(inactive), "inactive profile read rejected");
Reject(403, () => accounts.Update(inactive, new() { FirstName = "Rejected" }), "inactive profile update rejected");

var registrationResults = new ConcurrentBag<int>();
Parallel.For(0, 8, attempt =>
{
    try
    {
        Register(attempt % 2 == 0 ? "race@example.test" : " RACE@example.test ");
        registrationResults.Add(201);
    }
    catch (ApiException error)
    {
        registrationResults.Add(error.StatusCode);
    }
});
Check(registrationResults.Count(status => status == 201) == 1
    && registrationResults.Count(status => status == 409) == 7, "concurrent normalized registrations create one account");

// Build a reusable active listing fixture with fees, private text, and known seasonal rates.
Guid Rental(bool instant = true, CancellationPolicy policy = CancellationPolicy.Flexible) => rentals.Create(
    host,
    new RentalCreateRequest { ListingTitle = "Test house", Description = "Test listing", PropertyType = "House", PropertyStatus = PropertyStatus.Active, StreetAddress = "1 Test St", City = "Tuscaloosa", State = "AL", ZipCode = "35401", MaximumGuests = 4, NightlyRate = 100.25m, WeekendRate = 150.25m, CleaningFee = 20.10m, SecurityDeposit = 50m, LocalTaxRate = .1m, AccessInstructions = "private-door-code", InsuranceInformation = "private-policy", SecurityFeatures = "private-camera", InstantBookingEnabled = instant, CancellationPolicy = policy, SeasonalRates = [new SeasonalRateRequest { StartDate = new(2035, 1, 10), EndDate = new(2035, 1, 12), NightlyRate = 200.25m }] }).RentalId;
var rental = Rental();

// Serialize the public response to confirm restricted operational fields cannot leak.
var publicJson = JsonSerializer.Serialize(rentals.Get(rental, null));
Check(
    !publicJson.Contains("private-")
    && !publicJson.Contains("AccessInstructions")
    && !publicJson.Contains("InsuranceInformation")
    && !publicJson.Contains("SecurityFeatures"),
    "public rental excludes private details");
Reject(403, () => rentals.Private(guest, rental), "unbooked guest denied private details");
Reject(
    403,
    () => rentals.Update(other, rental, new RentalUpdateRequest { NightlyRate = 1 }),
    "rental ownership enforced");

// Factory for consistent booking date/party input; all dates use the injected test clock's year.
BookingCreateRequest Request(Guid id, int start = 10, int end = 12) => new()
{
    RentalId = id,
    CheckInDate = new(2035, 1, start),
    CheckOutDate = new(2035, 1, end),
    NumberOfAdults = 2,
    GuestConfirmation = true
};

// Check exact decimal pricing, conflicts, permissions, and review eligibility.
var booking = bookings.Create(guest, Request(rental));
Check(
    booking.AccommodationTotal == 400.50m
    && booking.Taxes == 42.06m
    && booking.TotalBookingAmount == 512.66m,
    "seasonal price, decimal tax rounding, deposit");
Reject(409, () => bookings.Create(other, Request(rental)), "overlapping reservation rejected");
Reject(403, () => bookings.Get(other, booking.BookingId), "unrelated customer cannot read booking");
Reject(403, () => bookings.Pay(other, booking.BookingId, new()), "unrelated customer cannot pay booking");
Reject(
    403,
    () => bookings.Transition(guest, booking.BookingId, new() { Action = "Complete" }),
    "guest cannot make host decisions");
Reject(409, () => community.Review(guest, booking.BookingId, new()), "uncompleted stay cannot be reviewed");

// Changing the listing must not rewrite the already-created booking's price snapshot.
rentals.Update(host, rental, new RentalUpdateRequest { NightlyRate = 999m, SeasonalRates = [] });
Check(
    bookings.Get(guest, booking.BookingId).TotalBookingAmount == 512.66m,
    "listing edits preserve price snapshot");

// Exercise failed/successful simulated payments, duplicate-payment rejection, and cancellation refunds.
var failed = bookings.Pay(guest, booking.BookingId, new() { SimulateFailure = true });
Check(
    failed.PaymentStatus == PaymentStatus.Failed && accounts.Me(guest).TotalAmountSpent == 0,
    "failed mock payment does not count as spending");
var payment = bookings.Pay(guest, booking.BookingId, new());
Check(
    payment.PaymentAmount == 512.66m
    && payment.IsSimulated
    && payment.PaymentStatus == PaymentStatus.Succeeded,
    "mock payment charges server total");
Check(accounts.Me(guest).TotalBookings == 1 && accounts.Me(guest).TotalAmountSpent == 512.66m
    && accounts.Me(other).TotalAmountSpent == 0, "customer totals count own bookings and successful payments");
Check(accounts.Update(guest, new() { PhoneNumber = "555-0100" }).TotalAmountSpent == 512.66m,
    "profile update returns calculated spending");
Reject(409, () => bookings.Pay(guest, booking.BookingId, new()), "duplicate payment prevented");
bookings.Cancel(guest, booking.BookingId, new() { Reason = "Plans changed" });
Check(
    bookings.Payments(guest, booking.BookingId, new()).Items.Last().PaymentStatus == PaymentStatus.Refunded
    && accounts.Me(guest).TotalAmountSpent == 0,
    "flexible cancellation fully refunds");
Check(bookings.Get(guest, booking.BookingId).BookingStatus == BookingStatus.Cancelled, "cancelled history remains");
Check(accounts.Me(guest).TotalBookings == 1, "cancelled bookings remain in customer totals");
Reject(
    409,
    () => bookings.Transition(host, booking.BookingId, new() { Action = "Confirm" }),
    "cancelled booking cannot be confirmed");
bookings.Create(other, Request(rental));
Check(true, "cancellation releases dates");

// Checkout-exclusive intervals allow another stay to start on the previous stay's checkout date.
var adjacent = bookings.Create(guest, Request(rental, 12, 13));
Check(adjacent.NumberOfNights == 1, "exclusive checkout permits adjacent stays");

// Check manual blocks and invalid date/party/pet requests before testing archived-listing visibility.
rentals.SetAvailability(host, rental, new(2035, 1, 20), new() { IsBlocked = true });
Reject(409, () => bookings.Create(guest, Request(rental, 20, 21)), "manual block prevents booking");
Reject(
    409,
    () => rentals.SetAvailability(host, rental, new(2035, 1, 10), new() { IsBlocked = true }),
    "reserved day cannot be manually blocked");
Reject(400, () => bookings.Create(guest, Request(rental, 22, 21)), "reversed dates rejected");
var oversized = Request(rental, 22, 23);
oversized.NumberOfInfants = 3;
Reject(400, () => bookings.Create(guest, oversized), "infants count toward capacity");
var pets = Request(rental, 22, 23);
pets.NumberOfPets = 1;
Reject(400, () => bookings.Create(guest, pets), "pet restriction enforced");
rentals.Archive(host, rental);
Reject(409, () => bookings.Create(guest, Request(rental, 22, 23)), "inactive rental rejected");
Reject(404, () => rentals.Get(rental, null), "archived rental hidden publicly");

// Run 24 simultaneous requests for one interval: the store lock must allow exactly one booking.
var raceRental = Rental();
var results = new ConcurrentBag<int>();
Parallel.For(
    0,
    24,
    _ =>
{
    try
    {
        bookings.Create(guest, Request(raceRental));
        results.Add(201);
    }
    catch (ApiException e)
    {
        results.Add(e.StatusCode);
    }
});
Check(
    results.Count(x => x == 201) == 1 && results.Count(x => x == 409) == 23,
    "24 simultaneous booking attempts produce one reservation");

// Test host-confirmed bookings, held dates, lifecycle timing, and customer-scoped favorites.
var pendingRental = Rental(false);
var pending = bookings.Create(guest, Request(pendingRental));
Check(pending.BookingStatus == BookingStatus.Pending, "non-instant rental requires host confirmation");
Reject(409, () => bookings.Create(other, Request(pendingRental)), "pending booking holds dates");
bookings.Transition(host, pending.BookingId, new() { Action = "Confirm" });
bookings.Pay(guest, pending.BookingId, new());
Reject(
    409,
    () => bookings.Transition(host, pending.BookingId, new() { Action = "Complete" }),
    "premature completion rejected");
community.AddFavorite(guest, new() { RentalId = pendingRental });
Reject(409, () => community.AddFavorite(guest, new() { RentalId = pendingRental }), "duplicate favorite rejected");
Reject(404, () => community.DeleteFavorite(other, pendingRental), "other customer cannot remove favorite");
Check(
    community.Favorites(guest, new()).TotalCount == 1
    && community.Favorites(other, new()).TotalCount == 0,
    "favorites are account scoped");

// NonRefundable guest cancellation should return only the security deposit.
var nonrefundRental = Rental(policy: CancellationPolicy.NonRefundable);
var nonrefund = bookings.Create(guest, Request(nonrefundRental));
bookings.Pay(guest, nonrefund.BookingId, new());
bookings.Cancel(guest, nonrefund.BookingId, new() { Reason = "Cancel" });
var partial = bookings.Payments(guest, nonrefund.BookingId, new()).Items.Single();
Check(
    partial.PaymentStatus == PaymentStatus.PartiallyRefunded && partial.RefundAmount == 50m,
    "nonrefundable cancellation returns only deposit");
Check(accounts.Me(guest).TotalAmountSpent == pending.TotalBookingAmount + nonrefund.TotalBookingAmount - 50m,
    "customer spending includes successful charges net of partial refunds");

// Advance the clock to the stay, verify guest access boundaries, and record check-in.
clock.Utc = new(2035, 1, 10, 16, 0, 0, TimeSpan.Zero);
Check(
    rentals.Private(guest, pendingRental).AccessInstructions == "private-door-code",
    "confirmed guest can access instructions during stay");
Check(rentals.Private(guest, pendingRental).InsuranceInformation is null, "guest cannot access host insurance");
bookings.Transition(host, pending.BookingId, new() { Action = "CheckIn" });

// Advance to checkout so completion/deposit-refund and completed-stay review checks can run.
clock.Utc = new(2035, 1, 12, 12, 0, 0, TimeSpan.Zero);
bookings.Transition(host, pending.BookingId, new() { Action = "Complete" });
Check(
    bookings.Payments(guest, pending.BookingId, new()).Items.Single().RefundAmount == 50m,
    "completion returns deposit");

// Supply all six valid ratings to isolate ownership/duplicate-review rules from rating validation.
ReviewCreateRequest Rating() => new()
{
    OverallRating = 5,
    CleanlinessRating = 4,
    AccuracyRating = 5,
    CommunicationRating = 5,
    LocationRating = 4,
    ValueRating = 5
};
Reject(403, () => community.Review(other, pending.BookingId, Rating()), "cannot review another customer's stay");
community.Review(guest, pending.BookingId, Rating());
Reject(409, () => community.Review(guest, pending.BookingId, Rating()), "one review per booking");
Check(rentals.Get(pendingRental, null).AverageRating == 5m, "ratings derived from reviews");
Check(
    community.Notifications(guest, new()).Items.All(n => n.SentDate is null && n.DeliveryStatus == "RecordedOnly"),
    "notifications do not claim delivery");

// Pricing uses each occupied night's rate and never taxes the security deposit.
var pricingRental = new Rental
{
    NightlyRate = 100.25m, WeekendRate = 150.25m,
    CleaningFee = 20.10m, SecurityDeposit = 50m, LocalTaxRate = .1m
};
var mixedPrice = BookingPriceCalculator.Calculate(pricingRental,
    [new RentalSeasonalRate { StartDate = new(2035, 1, 6), EndDate = new(2035, 1, 7), NightlyRate = 200.25m }],
    new(2035, 1, 4), new(2035, 1, 8));
Check(mixedPrice.Accommodation == 551m && mixedPrice.NightlyRate == 137.75m
    && mixedPrice.Taxes == 57.11m && mixedPrice.Total == 678.21m,
    "pricing combines weekday, weekend and seasonal nights with exclusive checkout");
pricingRental.WeekendRate = null;
Check(BookingPriceCalculator.Calculate(pricingRental, [], new(2035, 1, 5), new(2035, 1, 8)).Accommodation == 300.75m,
    "weekends fall back to the base rate when no override exists");

// Related data is assembled by the rental service before mapping either response shape.
var amenityId = rentals.Amenities(new()).Items.First().AmenityId;
var summaryRental = Rental();
rentals.Update(host, summaryRental, new() { AmenityIds = [amenityId] });
store.Execute(db =>
{
    db.Add(new Review { RentalId = summaryRental, OverallRating = 4 });
    db.Add(new Review { RentalId = summaryRental, OverallRating = 5 });
    db.Add(new Review { RentalId = summaryRental, OverallRating = 1, IsHidden = true });
    db.Add(new Booking { RentalId = summaryRental, CustomerId = guest, BookingStatus = BookingStatus.Cancelled });
});
var rentalSummary = rentals.Search(new() { AmenityIds = [amenityId] }).Items.Single();
var rentalDetail = rentals.Get(summaryRental, null);
Check(rentalSummary.RentalId == summaryRental && rentalSummary.AverageRating == 4.5m && rentalSummary.TotalReviews == 2
    && rentalSummary.Amenities.Single().AmenityId == amenityId, "rental search includes amenities and excludes hidden ratings");
Check(rentalDetail.AverageRating == rentalSummary.AverageRating && rentalDetail.TotalReviews == rentalSummary.TotalReviews
    && rentalDetail.TotalBookings == 1 && rentalDetail.SeasonalRates.Count == 1,
    "rental detail includes related rates and cancelled booking history");
Reject(400, () => rentals.Update(host, summaryRental, new() { AmenityIds = [Guid.NewGuid()], ListingTitle = "Rejected" }),
    "invalid rental relationship update rejected");
Check(rentals.Get(summaryRental, host).ListingTitle == rentalDetail.ListingTitle
    && rentals.Get(summaryRental, host).Amenities.Single().AmenityId == amenityId,
    "rejected rental update preserves original fields and relationships");
rentals.Update(host, summaryRental, new() { AmenityIds = [], SeasonalRates = [] });
Check(rentals.Get(summaryRental, host).Amenities.Count == 0 && rentals.Get(summaryRental, host).SeasonalRates.Count == 0,
    "empty related collections clear amenities and rates");
rentals.Archive(host, summaryRental);
Check(rentals.Mine(host, new()).Items.Any(rental => rental.RentalId == summaryRental)
    && !rentals.Search(new()).Items.Any(rental => rental.RentalId == summaryRental), "archive retains owner access and hides public search results");

// A fresh store simulates restarting: prior account/booking data must be absent.
Check(
    new InMemoryAppDataStore().Execute(db => !db.All<Customer>().Any() && !db.All<Booking>().Any()),
    "new store has no prior account or booking data");
Console.WriteLine($"All {checks} service checks passed.");

// Replace the real clock with a mutable UTC instant; services still call the TimeProvider interface.
sealed class TestClock(DateTimeOffset utc) : TimeProvider
{
    public DateTimeOffset Utc { get; set; } = utc;

    public override DateTimeOffset GetUtcNow() => Utc;
}
