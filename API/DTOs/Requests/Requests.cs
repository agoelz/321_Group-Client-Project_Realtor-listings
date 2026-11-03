// Incoming data contracts for JSON bodies and URL queries; controllers bind them automatically.
// [Required], [Range], [StringLength], and other attributes describe validation checked by ASP.NET Core.
// A ? type may hold null. Property initializers supply defaults when JSON omits a value.
// These objects carry input; services perform ownership checks and business operations.
using System.ComponentModel.DataAnnotations;
using API.Models;

namespace API.DTOs.Requests;

// Partial customer profile edit. Nullable fields allow omission; the service keeps existing values for null.
public class CustomerUpdateRequest
{
    [StringLength(80, MinimumLength = 1)]
    public string? FirstName { get; set; }

    [StringLength(80, MinimumLength = 1)]
    public string? LastName { get; set; }

    [StringLength(30)]
    public string? PhoneNumber { get; set; }

    [StringLength(500)]
    public string? BillingAddress { get; set; }

    [RegularExpression("Email|Phone|InApp")]
    public string? PreferredCommunicationMethod { get; set; }

    [StringLength(300)]
    public string? EmergencyContact { get; set; }
}

// New account input. Password is accepted only here/login and is hashed by AccountService before storage.
public sealed class CustomerRegistrationRequest
{
    [Required, StringLength(80)]
    public string FirstName { get; set; } = "";

    [Required, StringLength(80)]
    public string LastName { get; set; } = "";

    [Required, EmailAddress, StringLength(254)]
    public string Email { get; set; } = "";

    [Required, StringLength(128, MinimumLength = 12)]
    public string Password { get; set; } = "";

    [StringLength(30)]
    public string PhoneNumber { get; set; } = "";

    [StringLength(500)]
    public string BillingAddress { get; set; } = "";

    [RegularExpression("Email|Phone|InApp")]
    public string PreferredCommunicationMethod { get; set; } = "Email";

    [StringLength(300)]
    public string EmergencyContact { get; set; } = "";
}

// Credentials submitted to AuthController.Login; neither password nor hash belongs in the profile response.
public sealed class LoginRequest
{
    [Required, EmailAddress, StringLength(254)]
    public string Email { get; set; } = "";

    [Required, StringLength(128)]
    public string Password { get; set; } = "";
}

// New host profile fields. Ownership comes from the authenticated customer, not a body field.
public sealed class HostCreateRequest
{
    [Required, StringLength(80)]
    public string FirstName { get; set; } = "";

    [Required, StringLength(80)]
    public string LastName { get; set; } = "";

    [Required, EmailAddress, StringLength(254)]
    public string Email { get; set; } = "";

    [StringLength(30)]
    public string PhoneNumber { get; set; } = "";

    [StringLength(2000)]
    public string HostDescription { get; set; } = "";
}

// Optional edits to an owned host profile; AccountService checks ownership and email uniqueness.
public sealed class HostUpdateRequest
{
    [StringLength(80, MinimumLength = 1)]
    public string? FirstName { get; set; }

    [StringLength(80, MinimumLength = 1)]
    public string? LastName { get; set; }

    [EmailAddress, StringLength(254)]
    public string? Email { get; set; }

    [StringLength(30)]
    public string? PhoneNumber { get; set; }

    [StringLength(2000)]
    public string? HostDescription { get; set; }
}

// Nightly override for [StartDate, EndDate); RentalService checks ordering and overlap with other ranges.
public sealed class SeasonalRateRequest
{
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }

    [Range(typeof(decimal), "0.01", "1000000")]
    public decimal NightlyRate { get; set; }
}

// Reservation input: rental, dates, party, and consent. Customer identity and all price totals come from the server.
public sealed class BookingCreateRequest
{
    public Guid RentalId { get; set; }
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }

    [Range(1, 100)]
    public int NumberOfAdults { get; set; } = 1;

    [Range(0, 100)]
    public int NumberOfChildren { get; set; }

    [Range(0, 100)]
    public int NumberOfInfants { get; set; }

    [Range(0, 10)]
    public int NumberOfPets { get; set; }

    [StringLength(2000)]
    public string? SpecialRequests { get; set; }

    [Range(typeof(bool), "true", "true")]
    public bool GuestConfirmation { get; set; }
}

// Required reason recorded with a cancellation; refund eligibility is decided by BookingService.
public sealed class CancellationRequest
{
    [Required, StringLength(1000)]
    public string Reason { get; set; } = "";
}

// One permitted host action name; BookingService checks whether the current booking can perform it.
public sealed class BookingTransitionRequest
{
    [Required, RegularExpression("Confirm|CheckIn|Complete|NoShow")]
    public string Action { get; set; } = "";
}

// Simulation controls only. No card details or client-selected payment amount are accepted.
public sealed class PaymentCreateRequest
{
    [Required, RegularExpression("Simulated")]
    public string PaymentMethod { get; set; } = "Simulated";

    [Required, RegularExpression("USD")]
    public string Currency { get; set; } = "USD";
    public bool SimulateFailure { get; set; }
}

// Six rating values and optional comments. Booking ownership/completion is checked by CommunityService.
public sealed class ReviewCreateRequest
{
    [Range(1, 5)]
    public int OverallRating { get; set; }

    [Range(1, 5)]
    public int CleanlinessRating { get; set; }

    [Range(1, 5)]
    public int AccuracyRating { get; set; }

    [Range(1, 5)]
    public int CommunicationRating { get; set; }

    [Range(1, 5)]
    public int LocationRating { get; set; }

    [Range(1, 5)]
    public int ValueRating { get; set; }

    [StringLength(4000)]
    public string ReviewComments { get; set; } = "";
}

// Only written comments can be edited; this DTO offers no rating changes.
public sealed class ReviewUpdateRequest
{
    [Required, StringLength(4000)]
    public string ReviewComments { get; set; } = "";
}

// The rental owner's written reply to a guest review.
public sealed class HostResponseRequest
{
    [Required, StringLength(4000)]
    public string HostResponse { get; set; } = "";
}

// Image URL, caption, and display order. Binary uploads are outside this endpoint.
public sealed class PhotoCreateRequest
{
    [Required, Url, StringLength(2048)]
    public string ImageUrl { get; set; } = "";

    [StringLength(300)]
    public string Caption { get; set; } = "";

    [Range(0, 1000)]
    public int DisplayOrder { get; set; }
}

// Add or remove a manual date block; the date itself comes from the route.
public sealed class AvailabilityUpdateRequest
{
    public bool IsBlocked { get; set; }

    [StringLength(500)]
    public string BlockedReason { get; set; } = "";
}

// Identify the rental to save; customer ownership comes from the login.
public sealed class FavoriteCreateRequest
{
    public Guid RentalId { get; set; }
}

// Shared query-string pagination. Page numbers start at 1 and the maximum page size is 100.
public class PageRequest
{
    [Range(1, 1000000)]
    public int Page { get; set; } = 1;

    [Range(1, 100)]
    public int PageSize { get; set; } = 20;
}

// Optional search filters plus inherited Page/PageSize. Start and End must be supplied together.
public sealed class RentalSearchRequest : PageRequest
{
    [StringLength(100)]
    public string? City { get; set; }

    [Range(1, 100)]
    public int? Guests { get; set; }

    [Range(typeof(decimal), "0", "1000000")]
    public decimal? MinPrice { get; set; }

    [Range(typeof(decimal), "0", "1000000")]
    public decimal? MaxPrice { get; set; }
    public DateOnly? Start { get; set; }
    public DateOnly? End { get; set; }

    [MaxLength(100)]
    public Guid[] AmenityIds { get; set; } = [];
}

// Query-string interval used to calculate per-day availability; End is exclusive.
public sealed class AvailabilityQuery
{
    public DateOnly Start { get; set; }
    public DateOnly End { get; set; }
}
