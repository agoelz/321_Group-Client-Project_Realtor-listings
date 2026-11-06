using API.Models;

namespace API.DTOs.Responses;

public sealed record PageResponse<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount);
public sealed record CustomerResponse(Guid CustomerId, string FirstName, string LastName, string Email,
    string PhoneNumber, string BillingAddress, string PreferredCommunicationMethod, string EmergencyContact,
    DateTimeOffset AccountCreationDate, DateTimeOffset? LastLoginDate, AccountStatus AccountStatus,
    int TotalBookings, decimal TotalAmountSpent);
public sealed record LoginResponse(string TokenType, string AccessToken, int ExpiresIn);
public sealed record HostResponse(Guid HostId, string FirstName, string LastName, string HostDescription, DateTimeOffset DateRegistered);
public sealed record HostPrivateResponse(Guid HostId, string FirstName, string LastName, string Email, string PhoneNumber, string HostDescription, DateTimeOffset DateRegistered);
public sealed record AmenityResponse(Guid AmenityId, string Name);
public sealed record SeasonalRateResponse(Guid Id, DateOnly StartDate, DateOnly EndDate, decimal NightlyRate);
public sealed record RentalSummaryResponse(Guid RentalId, Guid HostId, string ListingTitle, string City, string State,
    int MaximumGuests, decimal NightlyRate, decimal? AverageRating, int TotalReviews, IReadOnlyList<AmenityResponse> Amenities);
public sealed record RentalPrivateResponse(Guid RentalId, string AccessInstructions, string? SecurityFeatures, string? InsuranceInformation);
public sealed record BookingResponse(Guid BookingId, Guid CustomerId, Guid RentalId, DateTimeOffset BookingCreationDate,
    DateOnly CheckInDate, DateOnly CheckOutDate, int NumberOfAdults, int NumberOfChildren, int NumberOfInfants,
    int NumberOfPets, int NumberOfGuests, string? SpecialRequests, decimal NightlyRateAtBooking, int NumberOfNights,
    decimal AccommodationTotal, decimal CleaningFee, decimal SecurityDeposit, decimal Taxes, decimal Discounts,
    decimal TotalBookingAmount, CancellationPolicy CancellationPolicy, BookingStatus BookingStatus,
    DateTimeOffset? CancellationDate, string? CancellationReason, bool GuestConfirmation,
    bool CheckInCompletionStatus, bool CheckOutCompletionStatus);
public sealed record PaymentResponse(Guid PaymentId, Guid BookingId, Guid CustomerId, string PaymentMethod,
    decimal PaymentAmount, string Currency, DateTimeOffset PaymentDate, PaymentStatus PaymentStatus,
    string TransactionType, string InvoiceReceiptNumber, string? PaymentProviderTransactionId, decimal RefundAmount, bool IsSimulated = true);
public sealed record ReviewResponse(Guid ReviewId, Guid CustomerId, Guid RentalId, Guid BookingId, int OverallRating,
    int CleanlinessRating, int AccuracyRating, int CommunicationRating, int LocationRating, int ValueRating,
    string ReviewComments, DateTimeOffset ReviewSubmissionDate, string? HostResponse);
public sealed record PhotoResponse(Guid PhotoId, Guid RentalId, string ImageUrl, string Caption, int DisplayOrder);
public sealed record AvailabilityResponse(DateOnly Date, string AvailabilityStatus);
public sealed record NotificationResponse(Guid NotificationId, string NotificationType, string DeliveryMethod,
    string DeliveryStatus, DateTimeOffset? SentDate, Guid? BookingId);
public sealed record FavoriteResponse(Guid FavoriteId, Guid RentalId, DateTimeOffset DateSaved);
