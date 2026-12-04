using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using API.Data;
using API.DTOs.Requests;
using API.Models;
using API.Services;
using Microsoft.AspNetCore.Identity;

var store = new InMemoryAppDataStore();
var hasher = new PasswordHasher<Customer>();
var clock = new TestClock(new DateTimeOffset(2035, 1, 1, 12, 0, 0, TimeSpan.Zero));
var accounts = new AccountService(store, hasher);
var rentals = new RentalService(store, clock);
var bookings = new BookingService(store, clock);
var community = new CommunityService(store);
var checks = 0;
void Check(bool condition, string name)
{
    if (!condition) throw new Exception("FAIL: " + name);
    checks++; Console.WriteLine("PASS: " + name);
}
void Reject(int status, Action action, string name)
{
    try { action(); throw new Exception("Expected rejection: " + name); }
    catch (ApiException e) { Check(e.StatusCode == status, name); }
}
Guid Register(string email) => accounts.Register(new CustomerRegistrationRequest
    { FirstName = "Test", LastName = "User", Email = email, Password = "Test-password-123!" }).CustomerId;
var host = Register("host@example.test");
var guest = Register("guest@example.test");
var other = Register("other@example.test");
Check(store.Execute(db => { var c = db.Find<Customer>(guest)!; return c.PasswordHash != "Test-password-123!"
    && hasher.VerifyHashedPassword(c, c.PasswordHash, "Test-password-123!") != PasswordVerificationResult.Failed; }), "password is hashed and verifiable");
Check(accounts.Login(new LoginRequest { Email = "GUEST@example.test", Password = "Test-password-123!" }) == guest, "normalized login");
Reject(401, () => accounts.Login(new LoginRequest { Email = "guest@example.test", Password = "wrong" }), "wrong password");
Reject(409, () => Register("GUEST@example.test"), "duplicate normalized email");
Check(!JsonSerializer.Serialize(accounts.Me(guest)).Contains("Password", StringComparison.OrdinalIgnoreCase), "profile has no credentials");
accounts.CreateHost(host, new HostCreateRequest { FirstName = "Host", LastName = "User", Email = "host@example.test" });
Guid Rental(bool instant = true, CancellationPolicy policy = CancellationPolicy.Flexible) => rentals.Create(host, new RentalCreateRequest
{
    ListingTitle = "Test house", Description = "Test listing", PropertyType = "House", PropertyStatus = PropertyStatus.Active,
    StreetAddress = "1 Test St", City = "Tuscaloosa", State = "AL", ZipCode = "35401", MaximumGuests = 4,
    NightlyRate = 100.25m, WeekendRate = 150.25m, CleaningFee = 20.10m, SecurityDeposit = 50m, LocalTaxRate = .1m,
    AccessInstructions = "private-door-code", InsuranceInformation = "private-policy", SecurityFeatures = "private-camera",
    InstantBookingEnabled = instant, CancellationPolicy = policy,
    SeasonalRates = [new SeasonalRateRequest { StartDate = new(2035, 1, 10), EndDate = new(2035, 1, 12), NightlyRate = 200.25m }]
}).RentalId;
var rental = Rental();
var publicJson = JsonSerializer.Serialize(rentals.Get(rental, null));
Check(!publicJson.Contains("private-") && !publicJson.Contains("AccessInstructions") && !publicJson.Contains("InsuranceInformation") && !publicJson.Contains("SecurityFeatures"), "public rental excludes private details");
Reject(403, () => rentals.Private(guest, rental), "unbooked guest denied private details");
Reject(403, () => rentals.Update(other, rental, new RentalUpdateRequest { NightlyRate = 1 }), "rental ownership enforced");
BookingCreateRequest Request(Guid id, int start = 10, int end = 12) => new()
    { RentalId = id, CheckInDate = new(2035, 1, start), CheckOutDate = new(2035, 1, end), NumberOfAdults = 2, GuestConfirmation = true };
var booking = bookings.Create(guest, Request(rental));
Check(booking.AccommodationTotal == 400.50m && booking.Taxes == 42.06m && booking.TotalBookingAmount == 512.66m, "seasonal price, decimal tax rounding, deposit");
Reject(409, () => bookings.Create(other, Request(rental)), "overlapping reservation rejected");
Reject(403, () => bookings.Get(other, booking.BookingId), "unrelated customer cannot read booking");
Reject(403, () => bookings.Pay(other, booking.BookingId, new()), "unrelated customer cannot pay booking");
Reject(403, () => bookings.Transition(guest, booking.BookingId, new() { Action = "Complete" }), "guest cannot make host decisions");
Reject(409, () => community.Review(guest, booking.BookingId, new()), "uncompleted stay cannot be reviewed");
rentals.Update(host, rental, new RentalUpdateRequest { NightlyRate = 999m, SeasonalRates = [] });
Check(bookings.Get(guest, booking.BookingId).TotalBookingAmount == 512.66m, "listing edits preserve price snapshot");
var failed = bookings.Pay(guest, booking.BookingId, new() { SimulateFailure = true });
Check(failed.PaymentStatus == PaymentStatus.Failed && accounts.Me(guest).TotalAmountSpent == 0, "failed mock payment does not count as spending");
var payment = bookings.Pay(guest, booking.BookingId, new());
Check(payment.PaymentAmount == 512.66m && payment.IsSimulated && payment.PaymentStatus == PaymentStatus.Succeeded, "mock payment charges server total");
Reject(409, () => bookings.Pay(guest, booking.BookingId, new()), "duplicate payment prevented");
bookings.Cancel(guest, booking.BookingId, new() { Reason = "Plans changed" });
Check(bookings.Payments(guest, booking.BookingId, new()).Items.Last().PaymentStatus == PaymentStatus.Refunded && accounts.Me(guest).TotalAmountSpent == 0, "flexible cancellation fully refunds");
Check(bookings.Get(guest, booking.BookingId).BookingStatus == BookingStatus.Cancelled, "cancelled history remains");
Reject(409, () => bookings.Transition(host, booking.BookingId, new() { Action = "Confirm" }), "cancelled booking cannot be confirmed");
bookings.Create(other, Request(rental));
Check(true, "cancellation releases dates");
var adjacent = bookings.Create(guest, Request(rental, 12, 13));
Check(adjacent.NumberOfNights == 1, "exclusive checkout permits adjacent stays");
rentals.SetAvailability(host, rental, new(2035, 1, 20), new() { IsBlocked = true });
Reject(409, () => bookings.Create(guest, Request(rental, 20, 21)), "manual block prevents booking");
Reject(409, () => rentals.SetAvailability(host, rental, new(2035, 1, 10), new() { IsBlocked = true }), "reserved day cannot be manually blocked");
Reject(400, () => bookings.Create(guest, Request(rental, 22, 21)), "reversed dates rejected");
var oversized = Request(rental, 22, 23); oversized.NumberOfInfants = 3;
Reject(400, () => bookings.Create(guest, oversized), "infants count toward capacity");
var pets = Request(rental, 22, 23); pets.NumberOfPets = 1;
Reject(400, () => bookings.Create(guest, pets), "pet restriction enforced");
rentals.Archive(host, rental);
Reject(409, () => bookings.Create(guest, Request(rental, 22, 23)), "inactive rental rejected");
Reject(404, () => rentals.Get(rental, null), "archived rental hidden publicly");
var raceRental = Rental();
var results = new ConcurrentBag<int>();
Parallel.For(0, 24, _ => { try { bookings.Create(guest, Request(raceRental)); results.Add(201); } catch (ApiException e) { results.Add(e.StatusCode); } });
Check(results.Count(x => x == 201) == 1 && results.Count(x => x == 409) == 23, "24 simultaneous booking attempts produce one reservation");
var pendingRental = Rental(false);
var pending = bookings.Create(guest, Request(pendingRental));
Check(pending.BookingStatus == BookingStatus.Pending, "non-instant rental requires host confirmation");
Reject(409, () => bookings.Create(other, Request(pendingRental)), "pending booking holds dates");
bookings.Transition(host, pending.BookingId, new() { Action = "Confirm" });
bookings.Pay(guest, pending.BookingId, new());
Reject(409, () => bookings.Transition(host, pending.BookingId, new() { Action = "Complete" }), "premature completion rejected");
community.AddFavorite(guest, new() { RentalId = pendingRental });
Reject(409, () => community.AddFavorite(guest, new() { RentalId = pendingRental }), "duplicate favorite rejected");
Reject(404, () => community.DeleteFavorite(other, pendingRental), "other customer cannot remove favorite");
Check(community.Favorites(guest, new()).TotalCount == 1 && community.Favorites(other, new()).TotalCount == 0, "favorites are account scoped");
var nonrefundRental = Rental(policy: CancellationPolicy.NonRefundable);
var nonrefund = bookings.Create(guest, Request(nonrefundRental));
bookings.Pay(guest, nonrefund.BookingId, new());
bookings.Cancel(guest, nonrefund.BookingId, new() { Reason = "Cancel" });
var partial = bookings.Payments(guest, nonrefund.BookingId, new()).Items.Single();
Check(partial.PaymentStatus == PaymentStatus.PartiallyRefunded && partial.RefundAmount == 50m, "nonrefundable cancellation returns only deposit");
clock.Utc = new(2035, 1, 10, 16, 0, 0, TimeSpan.Zero);
Check(rentals.Private(guest, pendingRental).AccessInstructions == "private-door-code", "confirmed guest can access instructions during stay");
Check(rentals.Private(guest, pendingRental).InsuranceInformation is null, "guest cannot access host insurance");
bookings.Transition(host, pending.BookingId, new() { Action = "CheckIn" });
clock.Utc = new(2035, 1, 12, 12, 0, 0, TimeSpan.Zero);
bookings.Transition(host, pending.BookingId, new() { Action = "Complete" });
Check(bookings.Payments(guest, pending.BookingId, new()).Items.Single().RefundAmount == 50m, "completion returns deposit");
ReviewCreateRequest Rating() => new() { OverallRating = 5, CleanlinessRating = 4, AccuracyRating = 5, CommunicationRating = 5, LocationRating = 4, ValueRating = 5 };
Reject(403, () => community.Review(other, pending.BookingId, Rating()), "cannot review another customer's stay");
community.Review(guest, pending.BookingId, Rating());
Reject(409, () => community.Review(guest, pending.BookingId, Rating()), "one review per booking");
Check(rentals.Get(pendingRental, null).AverageRating == 5m, "ratings derived from reviews");
Check(community.Notifications(guest, new()).Items.All(n => n.SentDate is null && n.DeliveryStatus == "RecordedOnly"), "notifications do not claim delivery");
Check(new InMemoryAppDataStore().Execute(db => !db.All<Customer>().Any() && !db.All<Booking>().Any()), "new store has no prior account or booking data");
// AI retrieval uses fake model responses: no API key, network, or credits required.
var aiStore = new InMemoryAppDataStore();
var aiProvider = new TestAiProvider();
var indexedId = Guid.NewGuid();
aiStore.Execute(db => {
    db.Add(new Rental { Id = indexedId, ListingTitle = "Quiet cottage", Description = "Quiet home", City = "Tuscaloosa", State = "AL", MaximumGuests = 4, NightlyRate = 100, PropertyStatus = PropertyStatus.Active, AccessInstructions = "SECRET-DOOR", InsuranceInformation = "SECRET-INSURANCE", SecurityFeatures = "SECRET-SECURITY", PetPolicy = PetPolicy.NotAllowed });
    db.Add(new Rental { ListingTitle = "Private draft", PropertyStatus = PropertyStatus.Draft });
    var amenity = db.All<Amenity>().First(a => a.Name == "Washer");
    db.Add(new RentalAmenity { RentalId = indexedId, AmenityId = amenity.Id }); return true;
});
var aiSearch = new RentalAiSearch(aiStore, aiProvider, clock);
await aiSearch.Refresh(default);
Check(aiProvider.Inputs.Count == 1 && aiProvider.Inputs[0].Contains("Washer") && !aiProvider.Inputs[0].Contains("SECRET"), "AI document joins amenities and excludes private data and drafts");
await aiSearch.Refresh(default);
Check(aiProvider.Inputs.Count == 1, "unchanged AI index reuses stored embeddings");
aiProvider.RentalIntent = false;
foreach (var maxPrice in new decimal?[] { null, 0 })
{
    try
    {
        await aiSearch.Search(new() { Query = "Write a pancake recipe", MaxPrice = maxPrice }, default);
        Check(false, "unrelated queries must be rejected");
    }
    catch (ApiException ex) { Check(ex.StatusCode == 422 && ex.Message.Contains("I only have information about rental listings"), "unrelated query gets helpful response regardless of matching filters"); }
}
Check(aiProvider.Inputs.Count == 1 && aiProvider.ExplainCalls == 0, "unrelated queries skip embeddings and explanations");
aiProvider.RentalIntent = true;
aiProvider.FailIntent = true;
try
{
    await aiSearch.Search(new() { Query = "quiet" }, default);
    Check(false, "intent failure must not return arbitrary listings");
}
catch (ApiException ex) { Check(ex.StatusCode == 503, "intent failure reports temporary unavailability"); }
aiProvider.FailIntent = false;
var aiResult = await aiSearch.Search(new() { Query = "quiet laundry", MaxPrice = 150 }, default);
Check(aiResult.Items.Length == 1 && aiResult.Items[0].Matches[0].Evidence == "Washer", "AI retrieval returns evidence-backed listing matches");
Check(aiResult.Items[0].Caveats.All(c => !c.Text.Contains("invented")), "AI rejects unsupported evidence and supplies uncertainty fallback");
Check((await aiSearch.Search(new() { Query = "quiet", PetsAllowed = true }, default)).Items.Length == 0, "AI enforces pets filter before retrieval");
Check((await aiSearch.Search(new() { Query = "quiet", Guests = 5 }, default)).Items.Length == 0, "AI enforces guest capacity");
Check((await aiSearch.Search(new() { Query = "quiet", MaxPrice = 50 }, default)).Items.Length == 0, "AI enforces numeric price limits");
aiStore.Execute(db => { db.Add(new RentalDateBlock { RentalId = indexedId, Date = new DateOnly(2035, 2, 1) }); return true; });
Check((await aiSearch.Search(new() { Query = "quiet", Start = new(2035, 2, 1), End = new(2035, 2, 3) }, default)).Items.Length == 0, "AI excludes blocked stays");
// Tool requirements execute before retrieval, including searches with no matches.
foreach (var filters in new AiFilters[] {
    new(MaxPrice: 50), new(Guests: 5), new(City: "Birmingham"), new(PetsAllowed: true),
    new(Start: new(2035, 2, 1), End: new(2035, 2, 3)),
    new(AmenityIds: [aiStore.Execute(db => db.All<Amenity>().First(a => a.Name != "Washer").Id)]) })
{
    aiProvider.Filters = filters;
    int embedsBefore = aiProvider.Inputs.Count;
    var filtered = await aiSearch.Search(new() { Query = "find a stay" }, default);
    Check(filtered.Items.Length == 0 && aiProvider.Inputs.Count == embedsBefore,
        "AI tool filters exclude ineligible rentals before embedding and ranking");
    Check(filtered.AppliedFilters is not null, "empty results include applied filters");
}
aiProvider.Filters = new(City: "Birmingham", Guests: 8, MaxPrice: 50);
var explicitResult = await aiSearch.Search(new() { Query = "find a stay", City = "Tuscaloosa", Guests = 2, MaxPrice = 150 }, default);
Check(explicitResult.Items.Length == 1 && explicitResult.AppliedFilters.Guests == 2
    && explicitResult.AppliedFilters.MaxPrice == 150 && explicitResult.AppliedFilters.City == "Tuscaloosa",
    "manual scalar selections override AI tool proposals");
var catalog = aiStore.Execute(db => db.All<Amenity>().Select(a => new API.DTOs.Responses.AmenityResponse(a.Id, a.Name)).ToArray());
var manualFilters = new AiSearchRequest { Query = "find a stay", AmenityIds = [catalog[0].AmenityId], PetsAllowed = true };
var mergedFilters = RentalAiSearch.ApplyFilters(manualFilters, new(AmenityIds: [catalog[1].AmenityId]), catalog);
Check(mergedFilters.PetsAllowed && mergedFilters.AmenityIds.Length == 2 && manualFilters.AmenityIds.Length == 1,
    "AI filters preserve manual pets and amenities without mutating the request");
foreach (var invalid in new AiFilters[] { new(Guests: 0), new(MaxPrice: -1), new(MinPrice: 200, MaxPrice: 100),
    new(Start: new(2035, 2, 1)), new(Start: new(2035, 2, 3), End: new(2035, 2, 1)), new(AmenityIds: [Guid.NewGuid()]) })
{
    aiProvider.Filters = invalid;
    try { await aiSearch.Search(new() { Query = "find a stay" }, default); Check(false, "invalid tool filters rejected"); }
    catch (ApiException ex) { Check(ex.StatusCode == 503, "invalid tool filters never silently bypass requirements"); }
}
aiProvider.Filters = null;
aiProvider.FailFilters = true;
try { await aiSearch.Search(new() { Query = "quiet" }, default); Check(false, "filter tool failure rejected"); }
catch (ApiException ex) { Check(ex.StatusCode == 503, "filter tool failure reports unavailable"); }
aiProvider.FailFilters = false;
aiProvider.FailExplain = true;
Check((await aiSearch.Search(new() { Query = "quiet" }, default)).Items[0].Matches[0].Evidence == "", "AI explanation failure retains retrieved cards with explicit fallback");
aiStore.Execute(db => { db.Find<Rental>(indexedId)!.Description = "Updated home"; return true; });
Check((await aiSearch.Search(new() { Query = "quiet" }, default)).Items.Length == 0, "AI does not serve stale embeddings after listing edits");
await aiSearch.Refresh(default);
Check(aiStore.Execute(db => db.Find<RentalSearchIndex>(indexedId)!.SourceHash == RentalAiSearch.Document(db, db.Find<Rental>(indexedId)!).Hash), "AI refresh updates source hashes");
aiStore.Execute(db => { db.Find<Rental>(indexedId)!.PropertyStatus = PropertyStatus.Draft; return true; });
Check((await aiSearch.Search(new() { Query = "quiet" }, default)).Items.Length == 0, "AI excludes newly archived rentals");
await aiSearch.Refresh(default);
Check(aiStore.Execute(db => !db.All<RentalSearchIndex>().Any()), "AI removes archived index entries");
Check(Math.Abs(RentalAiSearch.Similarity([1, 0], [1, 0]) - 1) < .00001 && RentalAiSearch.Similarity([0, 0], [1, 0]) == -1, "AI cosine similarity handles zero vectors");
// City suggestions use the same provider key and return only distinct city/state pairs.
var cityHttp = new CityHttpFactory();
var cityConfig = new Microsoft.Extensions.Configuration.ConfigurationBuilder()
    .AddInMemoryCollection(new Dictionary<string, string?> { ["Geoapify:ApiKey"] = "test-key" }).Build();
var locations = new API.Controllers.LocationsController(cityHttp, cityConfig);
var cities = (await locations.Cities("tus", default)).Value!;
Check(cities.Count == 1 && cities[0].Label == "Tuscaloosa, AL", "city suggestions parse and deduplicate city/state labels");
Check(cityHttp.LastUri!.Query.Contains("type=city") && cityHttp.LastUri.Query.Contains("countrycode:us"), "city lookup requests US cities only");
cityHttp.Fail = true;
try { await locations.Cities("tus", default); Check(false, "city provider failure rejected"); }
catch (ApiException ex) { Check(ex.StatusCode == 503, "city provider failure supports manual-entry fallback"); }
var cityStore = new InMemoryAppDataStore();
cityStore.Execute(db => {
    db.Add(new Rental { ListingTitle = "Alabama stay", City = "Same City", State = "AL", PropertyStatus = PropertyStatus.Active });
    db.Add(new Rental { ListingTitle = "Texas stay", City = "Same City", State = "TX", PropertyStatus = PropertyStatus.Active });
    return true;
});
var citySearch = new RentalService(cityStore, clock);
Check(citySearch.Search(new() { City = "same city", State = "al" }).Items.Single().ListingTitle == "Alabama stay",
    "manual search uses selected state to distinguish same-name cities");
Check(citySearch.Search(new() { City = "same city" }).Items.Count() == 2, "manual city entry works without state");
var stateFilters = RentalAiSearch.ApplyFilters(new() { Query = "quiet stay", City = "Tuscaloosa", State = "AL" }, new(Guests: 2), catalog);
Check(stateFilters.State == "AL", "AI filter merging preserves selected city state");
Console.WriteLine($"All {checks} service checks passed.");

sealed class TestClock(DateTimeOffset utc) : TimeProvider
{
    public DateTimeOffset Utc { get; set; } = utc;
    public override DateTimeOffset GetUtcNow() => Utc;
}

sealed class TestAiProvider : IRentalAiProvider
{
    public bool Enabled => true;
    public string EmbeddingModel => "test-embedding";
    public List<string> Inputs { get; } = [];
    public AiFilters? Filters { get; set; }
    public bool FailFilters { get; set; }
    public Task<AiFilters?> SelectFilters(AiSearchRequest request, API.DTOs.Responses.AmenityResponse[] amenities, CancellationToken ct)
    {
        if (FailFilters) throw new InvalidOperationException("Test filter failure");
        return Task.FromResult(Filters);
    }
    public bool FailExplain { get; set; }
    public bool RentalIntent { get; set; } = true;
    public bool FailIntent { get; set; }
    public int ExplainCalls { get; private set; }
    public Task<bool> IsRentalSearch(string query, CancellationToken ct)
    {
        if (FailIntent) throw new InvalidOperationException("Test intent failure");
        return Task.FromResult(RentalIntent);
    }
    public Task<float[]> Embed(string text, CancellationToken ct) { Inputs.Add(text); return Task.FromResult<float[]>([1, 0]); }
    public Task<AiExplanation[]> Explain(string query, SearchDocument[] documents, CancellationToken ct)
    {
        if (FailExplain) throw new InvalidOperationException("Test failure");
        ExplainCalls++;
        return Task.FromResult(documents.Select(d => new AiExplanation(d.RentalId, [new("Laundry is listed.", "Washer")], [new("invented pool", "private infinity pool")])).ToArray());
    }
}

sealed class CityHttpFactory : HttpMessageHandler, IHttpClientFactory
{
    public Uri? LastUri { get; private set; }
    public bool Fail { get; set; }
    public HttpClient CreateClient(string name) => new(this, disposeHandler: false);
    protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken ct)
    {
        LastUri = request.RequestUri;
        return Task.FromResult(new HttpResponseMessage(Fail ? System.Net.HttpStatusCode.ServiceUnavailable : System.Net.HttpStatusCode.OK)
        { Content = new StringContent("""
            {"results":[{"city":"Tuscaloosa","state_code":"AL"},{"city":"Tuscaloosa","state_code":"AL"},{"state_code":"AL"}]}
            """) });
    }
}
