// Outgoing JSON contracts. Mapping.cs and service methods construct these objects.
// ASP.NET Core serializes the properties (normally camelCase) when a controller returns the DTO.
using API.Models;

namespace API.DTOs.Responses;

// Generic list envelope: returned items, page settings, and total matches before paging.
public sealed record PageResponse<T>(IReadOnlyList<T> Items, int Page, int PageSize, int TotalCount);

// Safe customer profile plus derived booking/spending totals; no password or password hash.
public sealed record CustomerResponse(
    Guid CustomerId,
    string FirstName,
    string LastName,
    string Email,
    string PhoneNumber,
    string BillingAddress,
    string PreferredCommunicationMethod,
    string EmergencyContact,
    DateTimeOffset AccountCreationDate,
    DateTimeOffset? LastLoginDate,
    AccountStatus AccountStatus,
    int TotalBookings,
    decimal TotalAmountSpent);

// Authentication output: protected token, its scheme, and lifetime in seconds.
public sealed record LoginResponse(string TokenType, string AccessToken, int ExpiresIn);

// Public host profile excludes contact details and the internal customer ownership link.
public sealed record HostResponse(
    Guid HostId,
    string FirstName,
    string LastName,
    string HostDescription,
    DateTimeOffset DateRegistered);

// Owner-facing host profile includes email and phone number.
public sealed record HostPrivateResponse(
    Guid HostId,
    string FirstName,
    string LastName,
    string Email,
    string PhoneNumber,
    string HostDescription,
    DateTimeOffset DateRegistered);

// Catalog identifier/name used in search filters and listing amenities.
public sealed record AmenityResponse(Guid AmenityId, string Name);

// A rental's date-based nightly override; EndDate is exclusive.
public sealed record SeasonalRateResponse(Guid Id, DateOnly StartDate, DateOnly EndDate, decimal NightlyRate);

// Compact rental view for search results, including review statistics and amenities.
public sealed record RentalSummaryResponse(
    Guid RentalId,
    Guid HostId,
    string ListingTitle,
    string City,
    string State,
    int MaximumGuests,
    decimal NightlyRate,
    decimal? AverageRating,
    int TotalReviews,
    IReadOnlyList<AmenityResponse> Amenities);

// Restricted access instructions; security/insurance fields are null for eligible guests.
public sealed record RentalPrivateResponse(Guid RentalId, string AccessInstructions, string? SecurityFeatures, string? InsuranceInformation);

// Reservation status, party/dates, and saved server-calculated price breakdown. This is not a live quote.
public sealed record BookingResponse(
    Guid BookingId,
    Guid CustomerId,
    Guid RentalId,
    DateTimeOffset BookingCreationDate,
    DateOnly CheckInDate,
    DateOnly CheckOutDate,
    int NumberOfAdults,
    int NumberOfChildren,
    int NumberOfInfants,
    int NumberOfPets,
    int NumberOfGuests,
    string? SpecialRequests,
    decimal NightlyRateAtBooking,
    int NumberOfNights,
    decimal AccommodationTotal,
    decimal CleaningFee,
    decimal SecurityDeposit,
    decimal Taxes,
    decimal Discounts,
    decimal TotalBookingAmount,
    CancellationPolicy CancellationPolicy,
    BookingStatus BookingStatus,
    DateTimeOffset? CancellationDate,
    string? CancellationReason,
    bool GuestConfirmation,
    bool CheckInCompletionStatus,
    bool CheckOutCompletionStatus);

// Payment attempt/refund history; IsSimulated explicitly labels this project's mock workflow.
public sealed record PaymentResponse(
    Guid PaymentId,
    Guid BookingId,
    Guid CustomerId,
    string PaymentMethod,
    decimal PaymentAmount,
    string Currency,
    DateTimeOffset PaymentDate,
    PaymentStatus PaymentStatus,
    string TransactionType,
    string InvoiceReceiptNumber,
    string? PaymentProviderTransactionId,
    decimal RefundAmount,
    bool IsSimulated = true);

// Guest rating/comment details plus an optional host reply.
public sealed record ReviewResponse(
    Guid ReviewId,
    Guid CustomerId,
    Guid RentalId,
    Guid BookingId,
    int OverallRating,
    int CleanlinessRating,
    int AccuracyRating,
    int CommunicationRating,
    int LocationRating,
    int ValueRating,
    string ReviewComments,
    DateTimeOffset ReviewSubmissionDate,
    string? HostResponse);

// Image URL and metadata, not an uploaded file.
public sealed record PhotoResponse(Guid PhotoId, Guid RentalId, string ImageUrl, string Caption, int DisplayOrder);

// Derived daily state: Available, Blocked, or Reserved; private block reasons are omitted.
public sealed record AvailabilityResponse(DateOnly Date, string AvailabilityStatus);

// In-app event record; null SentDate means no actual delivery is claimed.
public sealed record NotificationResponse(
    Guid NotificationId,
    string NotificationType,
    string DeliveryMethod,
    string DeliveryStatus,
    DateTimeOffset? SentDate,
    Guid? BookingId);

// Saved-rental link/date for the authenticated customer.
public sealed record FavoriteResponse(Guid FavoriteId, Guid RentalId, DateTimeOffset DateSaved);
