using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public static partial class Mapping
{
    public static PageResponse<T> Page<T>(IEnumerable<T> items, PageRequest request)
    {
        if (request.Page < 1 || request.Page > 1000000 || request.PageSize < 1 || request.PageSize > 100)
            throw new ApiException(400, "Page must be positive; pageSize must be 1–100.");
        var all = items.ToArray();
        return new(all.Skip((request.Page - 1) * request.PageSize).Take(request.PageSize).ToArray(), request.Page, request.PageSize, all.Length);
    }
    public static CustomerResponse Customer(IDataSession db, Customer c) => new(c.Id, c.FirstName, c.LastName,
        c.Email, c.PhoneNumber, c.BillingAddress, c.PreferredCommunicationMethod, c.EmergencyContact,
        c.AccountCreationDate, c.LastLoginDate, c.AccountStatus, db.All<Booking>().Count(b => b.CustomerId == c.Id),
        db.All<Payment>().Where(p => p.CustomerId == c.Id && p.PaymentStatus is PaymentStatus.Succeeded or PaymentStatus.Refunded or PaymentStatus.PartiallyRefunded)
            .Sum(p => p.PaymentAmount - p.RefundAmount));
    public static HostResponse Host(Host h) => new(h.Id, h.FirstName, h.LastName, h.HostDescription, h.DateRegistered);
    public static HostPrivateResponse PrivateHost(Host h) => new(h.Id, h.FirstName, h.LastName, h.Email, h.PhoneNumber, h.HostDescription, h.DateRegistered);
    public static IReadOnlyList<AmenityResponse> Amenities(IDataSession db, Guid rentalId) =>
        db.All<RentalAmenity>().Where(a => a.RentalId == rentalId)
            .Select(a => db.Find<Amenity>(a.AmenityId)!).Select(a => new AmenityResponse(a.Id, a.Name)).ToArray();
    public static decimal? AverageRating(IDataSession db, Guid id)
    {
        var reviews = db.All<Review>().Where(r => r.RentalId == id && !r.IsHidden).ToArray();
        return reviews.Length == 0 ? null : decimal.Round(reviews.Average(r => (decimal)r.OverallRating), 2);
    }
    public static RentalSummaryResponse Summary(IDataSession db, Rental r) => new(r.Id, r.HostId, r.ListingTitle,
        r.City, r.State, r.MaximumGuests, r.NightlyRate, AverageRating(db, r.Id),
        db.All<Review>().Count(x => x.RentalId == r.Id && !x.IsHidden), Amenities(db, r.Id));
    public static BookingResponse Booking(Booking b) => new(b.Id, b.CustomerId, b.RentalId, b.BookingCreationDate,
        b.CheckInDate, b.CheckOutDate, b.NumberOfAdults, b.NumberOfChildren, b.NumberOfInfants, b.NumberOfPets,
        b.NumberOfGuests, b.SpecialRequests, b.NightlyRateAtBooking, b.NumberOfNights, b.AccommodationTotal,
        b.CleaningFee, b.SecurityDeposit, b.Taxes, b.Discounts, b.TotalBookingAmount, b.CancellationPolicy,
        b.BookingStatus, b.CancellationDate, b.CancellationReason, b.GuestConfirmation,
        b.CheckInCompletionStatus, b.CheckOutCompletionStatus);
    public static PaymentResponse Payment(Payment p) => new(p.Id, p.BookingId, p.CustomerId, p.PaymentMethod,
        p.PaymentAmount, p.Currency, p.PaymentDate, p.PaymentStatus, p.TransactionType,
        p.InvoiceReceiptNumber, p.PaymentProviderTransactionId, p.RefundAmount);
    public static ReviewResponse Review(Review r) => new(r.Id, r.CustomerId, r.RentalId, r.BookingId, r.OverallRating,
        r.CleanlinessRating, r.AccuracyRating, r.CommunicationRating, r.LocationRating, r.ValueRating,
        r.ReviewComments, r.ReviewSubmissionDate, r.HostResponse);
    public static PhotoResponse Photo(RentalPhoto p) => new(p.Id, p.RentalId, p.ImageUrl, p.Caption, p.DisplayOrder);
    public static FavoriteResponse Favorite(Favorite f) => new(f.Id, f.RentalId, f.DateSaved);
}
