// Internal domain objects held by IDataSession (and represented by the separate SQL schema).
// They are mutable storage models, not the public API contract; response DTOs control exposed fields.
// Guid IDs express relationships. Services enforce ownership/integrity for the in-memory store.
// DateOnly is a calendar date, TimeOnly is a local time, and DateTimeOffset represents an instant.
namespace API.Models;

// Enums name the allowed states/policies. Program.cs serializes enum names as strings in JSON.
public enum AccountStatus
{
    Active,
    Suspended,
    Deactivated
}

public enum PropertyStatus
{
    Draft,
    PendingReview,
    Active,
    Suspended
}

public enum BookingStatus
{
    Pending,
    Confirmed,
    Cancelled,
    Completed,
    NoShow
}

public enum PaymentStatus
{
    Pending,
    Succeeded,
    Failed,
    Refunded,
    PartiallyRefunded
}

public enum PetPolicy
{
    NotAllowed,
    Allowed
}

public enum CancellationPolicy
{
    Flexible,
    NonRefundable
}

// Shared ID for every stored entity. Guid.NewGuid() creates an ID when an entity object is constructed.
public abstract class Entity
{
    public Guid Id { get; set; } = Guid.NewGuid();
}

// Login/profile entity. AccountService hashes Password into PasswordHash and maps safe profile responses.
public sealed class Customer : Entity
{
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public string Email { get; set; } = "";
    public string PhoneNumber { get; set; } = "";

    // Internal credential verifier only; never copied into a response DTO.
    public string PasswordHash { get; set; } = "";
    public string BillingAddress { get; set; } = "";
    public string PreferredCommunicationMethod { get; set; } = "Email";
    public string EmergencyContact { get; set; } = "";
    public DateTimeOffset AccountCreationDate { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? LastLoginDate { get; set; }
    public AccountStatus AccountStatus { get; set; } = AccountStatus.Active;
}

// A customer's host profile. CustomerId records ownership; one host may own many rentals.
public sealed class Host : Entity
{
    public Guid CustomerId { get; set; }
    public string FirstName { get; set; } = "";
    public string LastName { get; set; } = "";
    public string Email { get; set; } = "";
    public string PhoneNumber { get; set; } = "";
    public string HostDescription { get; set; } = "";
    public DateTimeOffset DateRegistered { get; set; } = DateTimeOffset.UtcNow;
}

// Stored listing details. HostId identifies its owning host profile, not the customer directly.
public sealed class Rental : Entity
{
    public Guid HostId { get; set; }
    public string ListingTitle { get; set; } = "";
    public string Description { get; set; } = "";
    public string PropertyType { get; set; } = "";
    public PropertyStatus PropertyStatus { get; set; }
    public string StreetAddress { get; set; } = "";
    public string? ApartmentNumber { get; set; }
    public string City { get; set; } = "";
    public string State { get; set; } = "";
    public string ZipCode { get; set; } = "";
    public decimal? Latitude { get; set; }
    public decimal? Longitude { get; set; }
    public string PropertyTimeZone { get; set; } = "UTC";
    public int MaximumGuests { get; set; }
    public int? SquareFootage { get; set; }
    public int NumberOfBeds { get; set; }
    public decimal NumberOfBathrooms { get; set; }

    // Use decimal for monetary values to avoid binary floating-point errors in prices.
    public decimal NightlyRate { get; set; }
    public decimal? WeekendRate { get; set; }
    public decimal CleaningFee { get; set; }
    public decimal SecurityDeposit { get; set; }
    public decimal LocalTaxRate { get; set; }
    public CancellationPolicy CancellationPolicy { get; set; }
    public int MinimumStayNights { get; set; } = 1;
    public int MaximumStayNights { get; set; } = 30;
    public TimeOnly CheckInWindowStart { get; set; } = new(15, 0);
    public TimeOnly CheckInWindowEnd { get; set; } = new(22, 0);
    public TimeOnly CheckOutWindowStart { get; set; } = new(6, 0);
    public TimeOnly CheckOutWindowEnd { get; set; } = new(11, 0);
    public string ParkingAvailability { get; set; } = "";
    public string AccessibilityAccommodations { get; set; } = "";
    public PetPolicy PetPolicy { get; set; }
    public string SmokingPolicy { get; set; } = "No smoking";
    public string QuietHours { get; set; } = "";
    public string EventRestrictions { get; set; } = "";

    // Stored private text; RentalService.Private controls who may receive it.
    public string AccessInstructions { get; set; } = "";
    public string HouseRules { get; set; } = "";
    public string SleepingArrangements { get; set; } = "";
    public string SecurityFeatures { get; set; } = "";
    public string NearbyAttractions { get; set; } = "";
    public string InsuranceInformation { get; set; } = "";
    public DateTimeOffset ListingCreationDate { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset LastUpdatedDate { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? PublishedDate { get; set; }
    public bool InstantBookingEnabled { get; set; } = true;
    public string CheckInMethod { get; set; } = "Host";
}

// Reusable catalog item, such as Wi-Fi; connected to rentals through RentalAmenity.
public sealed class Amenity : Entity
{
    public string Name { get; set; } = "";
}

// Join record for the many-to-many rental/amenity relationship; services reject duplicate pairs.
public sealed class RentalAmenity : Entity
{
    public Guid RentalId { get; set; }
    public Guid AmenityId { get; set; }
}

// Nightly override for one rental in [StartDate, EndDate); services reject overlapping ranges.
public sealed class RentalSeasonalRate : Entity
{
    public Guid RentalId { get; set; }
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    public decimal NightlyRate { get; set; }
}

// Reservation linking a customer and rental. Price/policy fields are snapshots taken at creation.
public sealed class Booking : Entity
{
    public Guid CustomerId { get; set; }
    public Guid RentalId { get; set; }
    public DateTimeOffset BookingCreationDate { get; set; } = DateTimeOffset.UtcNow;
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    public int NumberOfAdults { get; set; }
    public int NumberOfChildren { get; set; }
    public int NumberOfInfants { get; set; }
    public int NumberOfPets { get; set; }

    // Calculated on access: children and infants count toward capacity; pets do not.
    public int NumberOfGuests => NumberOfAdults + NumberOfChildren + NumberOfInfants;
    public string? SpecialRequests { get; set; }
    public decimal NightlyRateAtBooking { get; set; }

    // Calculated from calendar dates; checkout is excluded from the occupied nights.
    public int NumberOfNights => CheckOutDate.DayNumber - CheckInDate.DayNumber;
    public decimal AccommodationTotal { get; set; }
    public decimal CleaningFee { get; set; }
    public decimal SecurityDeposit { get; set; }
    public decimal Taxes { get; set; }
    public decimal Discounts { get; set; }
    public decimal TotalBookingAmount { get; set; }
    public CancellationPolicy CancellationPolicy { get; set; }
    public BookingStatus BookingStatus { get; set; }
    public DateTimeOffset? CancellationDate { get; set; }
    public string? CancellationReason { get; set; }
    public bool GuestConfirmation { get; set; }
    public bool CheckInCompletionStatus { get; set; }
    public bool CheckOutCompletionStatus { get; set; }
}

// One simulated charge attempt linked to a booking/customer; refunds update this same record.
public sealed class Payment : Entity
{
    public Guid BookingId { get; set; }
    public Guid CustomerId { get; set; }
    public string PaymentMethod { get; set; } = "Simulated";
    public decimal PaymentAmount { get; set; }
    public string Currency { get; set; } = "USD";
    public DateTimeOffset PaymentDate { get; set; } = DateTimeOffset.UtcNow;
    public PaymentStatus PaymentStatus { get; set; }
    public string TransactionType { get; set; } = "Charge";
    public string InvoiceReceiptNumber { get; set; } = Guid.NewGuid().ToString("N");
    public string? PaymentProviderTransactionId { get; set; }
    public decimal RefundAmount { get; set; }
}

// Feedback linked to a completed booking, its customer, and rental; one review per booking.
public sealed class Review : Entity
{
    public Guid CustomerId { get; set; }
    public Guid RentalId { get; set; }
    public Guid BookingId { get; set; }
    public int OverallRating { get; set; }
    public int CleanlinessRating { get; set; }
    public int AccuracyRating { get; set; }
    public int CommunicationRating { get; set; }
    public int LocationRating { get; set; }
    public int ValueRating { get; set; }
    public string ReviewComments { get; set; } = "";
    public DateTimeOffset ReviewSubmissionDate { get; set; } = DateTimeOffset.UtcNow;
    public string? HostResponse { get; set; }
    public bool IsHidden { get; set; }
}

// Listing image URL/caption/order only; no binary image data is stored.
public sealed class RentalPhoto : Entity
{
    public Guid RentalId { get; set; }
    public string ImageUrl { get; set; } = "";
    public string Caption { get; set; } = "";
    public int DisplayOrder { get; set; }
}

// One manually blocked day. Booked days are derived from Booking rather than duplicated here.
public sealed class RentalDateBlock : Entity
{
    public Guid RentalId { get; set; }
    public DateOnly Date { get; set; }
    public string BlockedReason { get; set; } = "";
}

// Recorded in-app event. Default values explicitly describe a record, not a delivered email or SMS.
public sealed class Notification : Entity
{
    public Guid CustomerId { get; set; }
    public string NotificationType { get; set; } = "";
    public string DeliveryMethod { get; set; } = "InApp";
    public string DeliveryStatus { get; set; } = "RecordedOnly";
    public DateTimeOffset? SentDate { get; set; }
    public Guid? BookingId { get; set; }
}

// Saved-rental association owned by a customer; services enforce uniqueness of the customer/rental pair.
public sealed class Favorite : Entity
{
    public Guid CustomerId { get; set; }
    public Guid RentalId { get; set; }
    public DateTimeOffset DateSaved { get; set; } = DateTimeOffset.UtcNow;
}
