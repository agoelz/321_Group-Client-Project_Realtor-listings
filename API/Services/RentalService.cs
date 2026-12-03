using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public sealed class RentalService(IAppDataStore store, TimeProvider clock)
{
    public PageResponse<RentalSummaryResponse> Search(RentalSearchRequest q) => store.Execute(db =>
    {
        Rules.Require(q.Start.HasValue == q.End.HasValue, 400, "Supply both start and end dates.");
        if (q.Start.HasValue) Rules.DateRange(q.Start.Value, q.End!.Value);
        Rules.Require(!q.MinPrice.HasValue || !q.MaxPrice.HasValue || q.MinPrice <= q.MaxPrice, 400, "Minimum price exceeds maximum price.");
        var rentals = db.All<Rental>().Where(r => r.PropertyStatus == PropertyStatus.Active)
            .Where(r => q.City == null || r.City.Equals(q.City.Trim(), StringComparison.OrdinalIgnoreCase))
            .Where(r => string.IsNullOrWhiteSpace(q.State) || r.State.Equals(q.State.Trim(), StringComparison.OrdinalIgnoreCase))
            .Where(r => !q.Guests.HasValue || r.MaximumGuests >= q.Guests)
            .Where(r => !q.MinPrice.HasValue || r.NightlyRate >= q.MinPrice)
            .Where(r => !q.MaxPrice.HasValue || r.NightlyRate <= q.MaxPrice)
            .Where(r => q.AmenityIds.All(id => db.All<RentalAmenity>().Any(a => a.RentalId == r.Id && a.AmenityId == id)))
            .Where(r => !q.Start.HasValue || (q.Start >= Rules.Today(r, clock)
                && q.End!.Value.DayNumber - q.Start.Value.DayNumber >= r.MinimumStayNights
                && q.End.Value.DayNumber - q.Start.Value.DayNumber <= r.MaximumStayNights
                && Rules.Available(db, r.Id, q.Start.Value, q.End.Value)))
            .OrderBy(r => r.ListingCreationDate).ThenBy(r => r.Id);
        return Mapping.Page(rentals.Select(r => Mapping.Summary(db, r)), q);
    });
    public PageResponse<RentalDetailResponse> Mine(Guid caller, PageRequest q) => store.Execute(db =>
        Mapping.Page(db.All<Rental>().Where(r => Rules.Owns(db, r, caller)).OrderBy(r => r.Id).Select(r => Mapping.Detail(db, r)), q));
    public RentalDetailResponse Get(Guid id, Guid? caller) => store.Execute(db => Mapping.Detail(db, Rules.VisibleRental(db, id, caller)));
    public RentalDetailResponse Create(Guid caller, RentalCreateRequest request) => store.Execute(db =>
    {
        var r = Mapping.Create(request, Rules.MyHost(db, caller).Id);
        Validate(db, r, request.AmenityIds, request.SeasonalRates);
        if (r.PropertyStatus == PropertyStatus.Active) r.PublishedDate = clock.GetUtcNow();
        db.Add(r); Assign(db, r.Id, request.AmenityIds, request.SeasonalRates);
        return Mapping.Detail(db, r);
    });
    public RentalDetailResponse Update(Guid caller, Guid id, RentalUpdateRequest request) => store.Execute(db =>
    {
        var existing = Rules.OwnedRental(db, id, caller);
        Rules.Require(existing.PropertyStatus != PropertyStatus.Suspended, 409, "Suspended listings cannot be edited by hosts.");
        var r = Mapping.Updated(existing, request);
        Validate(db, r, request.AmenityIds, request.SeasonalRates);
        r.LastUpdatedDate = clock.GetUtcNow();
        if (r.PropertyStatus == PropertyStatus.Active) r.PublishedDate ??= clock.GetUtcNow();
        db.Replace(existing, r); Assign(db, id, request.AmenityIds, request.SeasonalRates);
        return Mapping.Detail(db, r);
    });
    public void Archive(Guid caller, Guid id) => store.Execute(db =>
    {
        var r = Rules.OwnedRental(db, id, caller);
        Rules.Require(r.PropertyStatus != PropertyStatus.Suspended, 409, "Suspended listings cannot be edited by hosts.");
        r.PropertyStatus = PropertyStatus.Draft; r.LastUpdatedDate = clock.GetUtcNow(); return true;
    });
    public RentalPrivateResponse Private(Guid caller, Guid id) => store.Execute(db =>
    {
        var r = Rules.Find<Rental>(db, id);
        var owner = Rules.Owns(db, r, caller);
        var today = Rules.Today(r, clock);
        Rules.Require(owner || db.All<Booking>().Any(b => b.RentalId == id && b.CustomerId == caller
            && b.BookingStatus == BookingStatus.Confirmed && b.CheckInDate <= today && b.CheckOutDate >= today),
            403, "Private access is available to the host or a confirmed guest during their stay.");
        return new RentalPrivateResponse(id, r.AccessInstructions, owner ? r.SecurityFeatures : null, owner ? r.InsuranceInformation : null);
    });
    public PageResponse<AmenityResponse> Amenities(PageRequest q) => store.Execute(db =>
        Mapping.Page(db.All<Amenity>().OrderBy(a => a.Name).Select(a => new AmenityResponse(a.Id, a.Name)), q));
    public PageResponse<PhotoResponse> Photos(Guid id, Guid? caller, PageRequest q) => store.Execute(db =>
    {
        Rules.VisibleRental(db, id, caller);
        return Mapping.Page(db.All<RentalPhoto>().Where(p => p.RentalId == id).OrderBy(p => p.DisplayOrder).ThenBy(p => p.Id).Select(Mapping.Photo), q);
    });
    public PhotoResponse AddPhoto(Guid caller, Guid id, PhotoCreateRequest request) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller);
        Rules.Require(Uri.TryCreate(request.ImageUrl, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https", 400, "Image URL must use HTTP or HTTPS.");
        var p = new RentalPhoto { RentalId = id, ImageUrl = request.ImageUrl, Caption = request.Caption, DisplayOrder = request.DisplayOrder };
        db.Add(p); return Mapping.Photo(p);
    });
    public void RequirePhotoOwner(Guid caller, Guid id) => store.Execute(db => { Rules.OwnedRental(db, id, caller); return true; });
    public PhotoResponse AddUploadedPhoto(Guid caller, Guid id, string url, string caption, int order) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller);
        var photo = new RentalPhoto { RentalId = id, ImageUrl = url, Caption = caption, DisplayOrder = order };
        db.Add(photo); return Mapping.Photo(photo);
    });
    public string DeletePhoto(Guid caller, Guid id, Guid photoId) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller); var p = Rules.Find<RentalPhoto>(db, photoId);
        Rules.Require(p.RentalId == id, 404, "Photo not found."); db.Remove(p); return p.ImageUrl;
    });
    public IReadOnlyList<AvailabilityResponse> Availability(Guid id, Guid? caller, AvailabilityQuery q) => store.Execute(db =>
    {
        Rules.VisibleRental(db, id, caller); Rules.DateRange(q.Start, q.End);
        return Enumerable.Range(0, q.End.DayNumber - q.Start.DayNumber).Select(i => Day(db, id, q.Start.AddDays(i))).ToArray();
    });
    public AvailabilityResponse SetAvailability(Guid caller, Guid id, DateOnly date, AvailabilityUpdateRequest q) => store.Execute(db =>
    {
        var rental = Rules.OwnedRental(db, id, caller);
        Rules.Require(date >= Rules.Today(rental, clock) && date < DateOnly.MaxValue, 400, "Block date must be today or later and before the maximum date.");
        var block = db.All<RentalDateBlock>().SingleOrDefault(x => x.RentalId == id && x.Date == date);
        if (q.IsBlocked)
        {
            Rules.Require(!db.All<Booking>().Any(b => b.RentalId == id && Rules.Occupies(b) && b.CheckInDate <= date && date < b.CheckOutDate), 409, "Cannot block a reserved date.");
            if (block is null) db.Add(new RentalDateBlock { RentalId = id, Date = date, BlockedReason = q.BlockedReason });
            else block.BlockedReason = q.BlockedReason;
        }
        else if (block is not null) db.Remove(block);
        return Day(db, id, date);
    });
    private static AvailabilityResponse Day(IDataSession db, Guid id, DateOnly date) => new(date,
        db.All<RentalDateBlock>().Any(x => x.RentalId == id && x.Date == date) ? "Blocked" :
        db.All<Booking>().Any(b => b.RentalId == id && Rules.Occupies(b) && b.CheckInDate <= date && date < b.CheckOutDate) ? "Reserved" : "Available");

    private static void Validate(IDataSession db, Rental r, Guid[]? amenities, List<SeasonalRateRequest>? seasonal)
    {
        Rules.Require(!string.IsNullOrWhiteSpace(r.ListingTitle) && !string.IsNullOrWhiteSpace(r.Description)
            && !string.IsNullOrWhiteSpace(r.PropertyType) && !string.IsNullOrWhiteSpace(r.StreetAddress)
            && !string.IsNullOrWhiteSpace(r.City) && !string.IsNullOrWhiteSpace(r.State) && !string.IsNullOrWhiteSpace(r.ZipCode), 400, "Listing and address fields are required.");
        Rules.Require(r.PropertyStatus is PropertyStatus.Draft or PropertyStatus.Active, 400, "Hosts may use Draft or Active; moderation statuses are reserved.");
        Rules.Require(r.MinimumStayNights >= 1 && r.MaximumStayNights >= r.MinimumStayNights && r.MaximumStayNights <= 365, 400, "Invalid stay limits.");
        Rules.Require(r.MaximumGuests is >= 1 and <= 100 && r.NumberOfBeds > 0 && r.NumberOfBathrooms > 0, 400, "Invalid capacity.");
        Rules.Require(r.CheckInWindowStart < r.CheckInWindowEnd && r.CheckOutWindowStart < r.CheckOutWindowEnd, 400, "Time windows must be ordered within one day.");
        Rules.Require(r.NightlyRate > 0 && r.CleaningFee >= 0 && r.SecurityDeposit >= 0 && (!r.WeekendRate.HasValue || r.WeekendRate > 0)
            && r.LocalTaxRate is >= 0 and <= 1, 400, "Invalid prices or tax rate.");
        Rules.Require(new[] { r.NightlyRate, r.CleaningFee, r.SecurityDeposit, r.WeekendRate ?? 0 }.All(x => Rules.Money(x) == x), 400, "Prices must have at most two decimal places.");
        try { TimeZoneInfo.FindSystemTimeZoneById(r.PropertyTimeZone); }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException or ArgumentException)
        { throw new ApiException(400, "Unknown property time zone."); }
        if (amenities is not null)
            Rules.Require(amenities.Distinct().Count() == amenities.Length && amenities.All(id => db.Find<Amenity>(id) != null), 400, "Amenities must be unique existing IDs.");
        if (seasonal is not null)
        {
            Rules.Require(seasonal.All(x => x is not null), 400, "Seasonal rates cannot contain null entries.");
            var ordered = seasonal.OrderBy(x => x.StartDate).ToArray();
            foreach (var rate in ordered)
            {
                Rules.DateRange(rate.StartDate, rate.EndDate);
                Rules.Require(rate.NightlyRate > 0 && Rules.Money(rate.NightlyRate) == rate.NightlyRate, 400, "Seasonal rates must be positive with at most two decimals.");
            }
            for (var i = 1; i < ordered.Length; i++) Rules.Require(ordered[i - 1].EndDate <= ordered[i].StartDate, 400, "Seasonal ranges may not overlap.");
        }
    }
    private static void Assign(IDataSession db, Guid id, Guid[]? amenities, List<SeasonalRateRequest>? seasonal)
    {
        if (amenities is not null)
        {
            foreach (var a in db.All<RentalAmenity>().Where(a => a.RentalId == id).ToArray()) db.Remove(a);
            foreach (var a in amenities) db.Add(new RentalAmenity { RentalId = id, AmenityId = a });
        }
        if (seasonal is not null)
        {
            foreach (var s in db.All<RentalSeasonalRate>().Where(s => s.RentalId == id).ToArray()) db.Remove(s);
            foreach (var s in seasonal) db.Add(new RentalSeasonalRate { RentalId = id, StartDate = s.StartDate, EndDate = s.EndDate, NightlyRate = s.NightlyRate });
        }
    }
}
