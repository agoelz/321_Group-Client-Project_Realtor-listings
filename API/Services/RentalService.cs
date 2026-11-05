// Listing search, owner edits, photos, amenities, and calendar operations used by RentalsController.
// Request DTOs provide input; Rules checks permissions; Mapping produces response DTOs.
using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public sealed class RentalService(IAppDataStore store, TimeProvider clock)
{
    // Validate paired dates/price bounds, then search only active listings in the current store.
    public PageResponse<RentalSummaryResponse> Search(RentalSearchRequest request) => store.Execute(db =>
    {
        Rules.Require(request.Start.HasValue == request.End.HasValue, 400, "Supply both start and end dates.");
        if (request.Start.HasValue)
            Rules.DateRange(request.Start.Value, request.End!.Value);
        Rules.Require(
            !request.MinPrice.HasValue || !request.MaxPrice.HasValue || request.MinPrice <= request.MaxPrice,
            400,
            "Minimum price exceeds maximum price.");

        // Build the search by applying each supplied filter. Missing optional filters leave results unchanged.
        var rentals = db.All<Rental>()
            .Where(rental => rental.PropertyStatus == PropertyStatus.Active)
            .Where(rental => request.City == null || rental.City.Equals(request.City.Trim(), StringComparison.OrdinalIgnoreCase))
            .Where(rental => !request.Guests.HasValue || rental.MaximumGuests >= request.Guests)
            .Where(rental => !request.MinPrice.HasValue || rental.NightlyRate >= request.MinPrice)
            .Where(rental => !request.MaxPrice.HasValue || rental.NightlyRate <= request.MaxPrice)

        // Every requested amenity must have an association linking it to this rental.
            .Where(rental => db.HasAllAmenities(rental.Id, request.AmenityIds))

        // With dates supplied, require a future/local-valid stay length and no blocked or occupied nights.
            .Where(rental => MatchesRequestedDates(db, rental, request))
            .OrderBy(rental => rental.ListingCreationDate)
            .ThenBy(rental => rental.Id);

        // Convert matching rentals into summary DTOs before packaging the selected page and total count.
        return Mapping.Page(rentals.Select(rental => BuildSummary(db, rental)), request);
    });

    // Owners can list all their own rentals, including drafts.
    public PageResponse<RentalDetailResponse> Mine(Guid caller, PageRequest request) => store.Execute(db => Mapping.Page(
        db.All<Rental>()
        .Where(rental => Rules.Owns(db, rental, caller))
        .OrderBy(rental => rental.Id)
        .Select(rental => BuildDetail(db, rental)),
        request));

    // Check listing visibility, then map the complete public listing fields.
    public RentalDetailResponse Get(Guid id, Guid? caller) => store.Execute(db =>
    {
        var rental = Rules.VisibleRental(db, id, caller);
        return BuildDetail(db, rental);
    });

    // Resolve the caller's host profile, map request fields, validate, and add the listing and related records.
    public RentalDetailResponse Create(Guid caller, RentalCreateRequest request) => store.Execute(db =>
    {
        // Set HostId from the signed-in customer's host profile instead of trusting a client-supplied owner.
        var rental = Mapping.Create(request, Rules.MyHost(db, caller).Id);
        RentalValidation.Validate(db, rental, request.AmenityIds, request.SeasonalRates);

        // An immediately active listing gets a publication timestamp.
        if (rental.PropertyStatus == PropertyStatus.Active)
            rental.PublishedDate = clock.GetUtcNow();
        db.Add(rental);
        ReplaceRelatedRecords(db, rental.Id, request.AmenityIds, request.SeasonalRates);
        return BuildDetail(db, rental);
    });

    // Create a replacement entity with partial edits, then validate before replacing the stored object.
    public RentalDetailResponse Update(Guid caller, Guid id, RentalUpdateRequest request) => store.Execute(db =>
    {
        var existing = Rules.OwnedRental(db, id, caller);
        Rules.Require(existing.PropertyStatus != PropertyStatus.Suspended, 409, "Suspended listings cannot be edited by hosts.");

        // Mapping.Updated uses requestValue ?? existingValue so omitted/null fields keep their previous value.
        var rental = Mapping.Updated(existing, request);
        RentalValidation.Validate(db, rental, request.AmenityIds, request.SeasonalRates);

        // Track this edit and preserve the first publication time if the rental was already published.
        rental.LastUpdatedDate = clock.GetUtcNow();
        if (rental.PropertyStatus == PropertyStatus.Active)
            rental.PublishedDate ??= clock.GetUtcNow();
        db.Remove(existing);
        db.Add(rental);
        ReplaceRelatedRecords(db, id, request.AmenityIds, request.SeasonalRates);
        return BuildDetail(db, rental);
    });

    // Hide the listing by changing its status to Draft; retain the record and its booking history.
    public void Archive(Guid caller, Guid id) => store.Execute(db =>
    {
        var rental = Rules.OwnedRental(db, id, caller);
        Rules.Require(rental.PropertyStatus != PropertyStatus.Suspended, 409, "Suspended listings cannot be edited by hosts.");
        rental.PropertyStatus = PropertyStatus.Draft;
        rental.LastUpdatedDate = clock.GetUtcNow();
    });

    // Private detail access requires rental ownership or a confirmed guest whose stay dates include today.
    public RentalPrivateResponse Private(Guid caller, Guid id) => store.Execute(db =>
    {
        var rental = Rules.Find<Rental>(db, id);
        var owner = Rules.Owns(db, rental, caller);
        var today = Rules.Today(rental, clock);
        Rules.Require(
            owner
            || db.BookingsForRental(id).Any(booking => booking.CustomerId == caller
            && booking.BookingStatus == BookingStatus.Confirmed
            && booking.CheckInDate <= today
            && booking.CheckOutDate >= today),
            403,
            "Private access is available to the host or a confirmed guest during their stay.");

        // Guests receive access instructions only; security and insurance fields are present only for the owner.
        return new RentalPrivateResponse(id, rental.AccessInstructions, owner ? rental.SecurityFeatures : null, owner ? rental.InsuranceInformation : null);
    });

    // Read the seeded in-memory catalog and map IDs/names for the client's amenity controls.
    public PageResponse<AmenityResponse> Amenities(PageRequest request) => store.Execute(db => Mapping.Page(db.All<Amenity>()
        .OrderBy(amenity => amenity.Name)
        .Select(Mapping.Amenity), request));

    // Verify visibility, then return photo metadata sorted by display order and ID.
    public PageResponse<PhotoResponse> Photos(Guid id, Guid? caller, PageRequest request) => store.Execute(db =>
    {
        Rules.VisibleRental(db, id, caller);
        return Mapping.Page(
            db.PhotosForRental(id)
            .OrderBy(photo => photo.DisplayOrder)
            .ThenBy(photo => photo.Id)
            .Select(Mapping.Photo),
            request);
    });

    // Only the owner can add photo metadata. Validate HTTP(S); storing a URL does not upload/fetch its image.
    public PhotoResponse AddPhoto(Guid caller, Guid id, PhotoCreateRequest request) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller);
        Rules.Require(
            Uri.TryCreate(request.ImageUrl, UriKind.Absolute, out var uri) && uri.Scheme is "http" or "https",
            400,
            "Image URL must use HTTP or HTTPS.");
        var photo = new RentalPhoto
        {
            RentalId = id,
            ImageUrl = request.ImageUrl,
            Caption = request.Caption,
            DisplayOrder = request.DisplayOrder
        };
        db.Add(photo);
        return Mapping.Photo(photo);
    });

    // Check both rental ownership and the photo's rental ID before deleting it.
    public void DeletePhoto(Guid caller, Guid id, Guid photoId) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller);
        var photo = Rules.Find<RentalPhoto>(db, photoId);
        Rules.Require(photo.RentalId == id, 404, "Photo not found.");
        db.Remove(photo);
    });

    // Generate one response per occupied-date candidate in [start, end), rather than storing a row for every day.
    public IReadOnlyList<AvailabilityResponse> Availability(Guid id, Guid? caller, AvailabilityQuery request) => store.Execute(db =>
    {
        Rules.VisibleRental(db, id, caller);
        Rules.DateRange(request.Start, request.End);
        return Enumerable.Range(0, request.End.DayNumber - request.Start.DayNumber)
            .Select(i => Day(db, id, request.Start.AddDays(i))).ToArray();
    });

    // The owner can add/remove future manual blocks. A reserved date cannot be blocked over.
    public AvailabilityResponse SetAvailability(Guid caller, Guid id, DateOnly date, AvailabilityUpdateRequest request) => store.Execute(db =>
    {
        var rental = Rules.OwnedRental(db, id, caller);
        Rules.Require(
            date >= Rules.Today(rental, clock) && date < DateOnly.MaxValue,
            400,
            "Block date must be today or later and before the maximum date.");

        // Look up the optional manual block for this rental/date; there is at most one.
        var block = db.FindDateBlock(id, date);
        if (request.IsBlocked)
        {
            Rules.Require(
                !Rules.IsReserved(db, id, date),
                409,
                "Cannot block a reserved date.");
            if (block is null)
                db.Add(new RentalDateBlock { RentalId = id, Date = date, BlockedReason = request.BlockedReason });
            else
                block.BlockedReason = request.BlockedReason;
        }

        // Removing a manual block does not remove bookings; Day recalculates the resulting state.
        else if (block is not null)
            db.Remove(block);
        return Day(db, id, date);
    });

    private bool MatchesRequestedDates(IDataSession db, Rental rental, RentalSearchRequest request)
    {
        if (!request.Start.HasValue)
            return true;

        var start = request.Start.Value;
        var end = request.End!.Value;
        var nights = end.DayNumber - start.DayNumber;
        return start >= Rules.Today(rental, clock)
            && nights >= rental.MinimumStayNights
            && nights <= rental.MaximumStayNights
            && Rules.Available(db, rental.Id, start, end);
    }

    private static AvailabilityResponse Day(IDataSession db, Guid id, DateOnly date)
    {
        if (db.FindDateBlock(id, date) is not null)
            return new(date, "Blocked");
        return new(date, Rules.IsReserved(db, id, date) ? "Reserved" : "Available");
    }

    private static RentalSummaryResponse BuildSummary(IDataSession db, Rental rental)
    {
        var reviews = db.VisibleReviewsForRental(rental.Id).ToArray();
        decimal? averageRating = reviews.Length == 0
            ? null : decimal.Round(reviews.Average(review => (decimal)review.OverallRating), 2);
        var amenities = db.AmenitiesForRental(rental.Id).Select(Mapping.Amenity).ToArray();
        return Mapping.Summary(rental, averageRating, reviews.Length, amenities);
    }

    private static RentalDetailResponse BuildDetail(IDataSession db, Rental rental)
    {
        var summary = BuildSummary(db, rental);
        var totalBookings = db.BookingsForRental(rental.Id).Count();
        var seasonalRates = db.SeasonalRatesForRental(rental.Id).Select(Mapping.SeasonalRate).ToArray();
        return Mapping.Detail(rental, summary, totalBookings, seasonalRates);
    }

    // Replace supplied related collections. null means leave unchanged; an empty list clears all entries.
    // These records model rental-to-amenity links and per-rental seasonal rates separately.
    private static void ReplaceRelatedRecords(IDataSession db, Guid id, Guid[]? amenities, List<SeasonalRateRequest>? seasonal)
    {
        if (amenities is not null)
        {
            foreach (var amenity in db.AmenityLinksForRental(id).ToArray())
                db.Remove(amenity);
            foreach (var amenity in amenities)
                db.Add(new RentalAmenity { RentalId = id, AmenityId = amenity });
        }

        if (seasonal is not null)
        {
            foreach (var seasonalRate in db.SeasonalRatesForRental(id).ToArray())
                db.Remove(seasonalRate);
            foreach (var seasonalRate in seasonal)
                db.Add(new RentalSeasonalRate { RentalId = id, StartDate = seasonalRate.StartDate, EndDate = seasonalRate.EndDate, NightlyRate = seasonalRate.NightlyRate });
        }
    }
}
