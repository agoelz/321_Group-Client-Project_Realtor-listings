// Explicit conversion from internal entities to response DTOs.
// Services supply related data and totals; mapping never reads the store or authorizes access.
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public static partial class Mapping
{
    // Wrap any DTO type T in a page. Keep TotalCount for the whole matching set, not just this page.
    public static PageResponse<T> Page<T>(IEnumerable<T> items, PageRequest request)
    {
        if (request.Page < 1 || request.Page > 1000000 || request.PageSize < 1 || request.PageSize > 100)
            throw new ApiException(400, "Page must be positive; pageSize must be 1â€“100.");

        // Materialize once, skip earlier pages, and take at most PageSize items. Paging is currently in memory.
        var all = items.ToArray();
        return new(
            all.Skip((request.Page - 1) * request.PageSize)
            .Take(request.PageSize).ToArray(),
            request.Page,
            request.PageSize,
            all.Length);
    }

    // Format supplied profile data and totals; PasswordHash is never exposed.
    public static CustomerResponse Customer(Customer customer, int totalBookings, decimal totalAmountSpent) => new(
        customer.Id,
        customer.FirstName,
        customer.LastName,
        customer.Email,
        customer.PhoneNumber,
        customer.BillingAddress,
        customer.PreferredCommunicationMethod,
        customer.EmergencyContact,
        customer.AccountCreationDate,
        customer.LastLoginDate,
        customer.AccountStatus,
        totalBookings,
        totalAmountSpent);

    // Public host view: no email, phone number, or customer ownership ID.
    public static HostResponse Host(Host host) => new(host.Id, host.FirstName, host.LastName, host.HostDescription, host.DateRegistered);

    // Owner host view adds email/phone; callers must authorize this access before using the mapper.
    public static HostPrivateResponse PrivateHost(Host host) => new(host.Id, host.FirstName, host.LastName, host.Email, host.PhoneNumber, host.HostDescription, host.DateRegistered);

    public static AmenityResponse Amenity(Amenity amenity) => new(amenity.Id, amenity.Name);

    public static SeasonalRateResponse SeasonalRate(RentalSeasonalRate rate) =>
        new(rate.Id, rate.StartDate, rate.EndDate, rate.NightlyRate);

    public static NotificationResponse Notification(Notification notification) => new(
        notification.Id, notification.NotificationType, notification.DeliveryMethod,
        notification.DeliveryStatus, notification.SentDate, notification.BookingId);

    public static RentalSummaryResponse Summary(Rental rental, decimal? averageRating, int totalReviews,
        IReadOnlyList<AmenityResponse> amenities) => new(
        rental.Id,
        rental.HostId,
        rental.ListingTitle,
        rental.City,
        rental.State,
        rental.MaximumGuests,
        rental.NightlyRate,
        averageRating,
        totalReviews,
        amenities);

    // Copy the booking's stored price snapshot, current status, and computed guest/night counts.
    public static BookingResponse Booking(Booking booking) => new(
        booking.Id,
        booking.CustomerId,
        booking.RentalId,
        booking.BookingCreationDate,
        booking.CheckInDate,
        booking.CheckOutDate,
        booking.NumberOfAdults,
        booking.NumberOfChildren,
        booking.NumberOfInfants,
        booking.NumberOfPets,
        booking.NumberOfGuests,
        booking.SpecialRequests,
        booking.NightlyRateAtBooking,
        booking.NumberOfNights,
        booking.AccommodationTotal,
        booking.CleaningFee,
        booking.SecurityDeposit,
        booking.Taxes,
        booking.Discounts,
        booking.TotalBookingAmount,
        booking.CancellationPolicy,
        booking.BookingStatus,
        booking.CancellationDate,
        booking.CancellationReason,
        booking.GuestConfirmation,
        booking.CheckInCompletionStatus,
        booking.CheckOutCompletionStatus);

    // Expose payment history, including refunds. PaymentResponse labels the transaction as simulated.
    public static PaymentResponse Payment(Payment payment) => new(
        payment.Id,
        payment.BookingId,
        payment.CustomerId,
        payment.PaymentMethod,
        payment.PaymentAmount,
        payment.Currency,
        payment.PaymentDate,
        payment.PaymentStatus,
        payment.TransactionType,
        payment.InvoiceReceiptNumber,
        payment.PaymentProviderTransactionId,
        payment.RefundAmount);

    // Copy review content and the optional host reply; hidden/visibility checks happen in the service.
    public static ReviewResponse Review(Review review) => new(
        review.Id,
        review.CustomerId,
        review.RentalId,
        review.BookingId,
        review.OverallRating,
        review.CleanlinessRating,
        review.AccuracyRating,
        review.CommunicationRating,
        review.LocationRating,
        review.ValueRating,
        review.ReviewComments,
        review.ReviewSubmissionDate,
        review.HostResponse);

    // Return URL metadata; the API does not return image bytes.
    public static PhotoResponse Photo(RentalPhoto photo) => new(photo.Id, photo.RentalId, photo.ImageUrl, photo.Caption, photo.DisplayOrder);

    // Return the saved-rental ID/link/date without exposing its internal customer ownership field.
    public static FavoriteResponse Favorite(Favorite favorite) => new(favorite.Id, favorite.RentalId, favorite.DateSaved);
}
