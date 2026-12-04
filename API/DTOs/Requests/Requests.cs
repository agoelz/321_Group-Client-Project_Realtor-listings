using System.ComponentModel.DataAnnotations;
using API.Models;

namespace API.DTOs.Requests;

public class CustomerUpdateRequest
{
    [StringLength(80, MinimumLength = 1)] public string? FirstName { get; set; }
    [StringLength(80, MinimumLength = 1)] public string? LastName { get; set; }
    [StringLength(30)] public string? PhoneNumber { get; set; }
    [StringLength(500)] public string? BillingAddress { get; set; }
    [RegularExpression("Email|Phone|InApp")] public string? PreferredCommunicationMethod { get; set; }
    [StringLength(300)] public string? EmergencyContact { get; set; }
}
public sealed class CustomerRegistrationRequest
{
    [Required, StringLength(80)] public string FirstName { get; set; } = "";
    [Required, StringLength(80)] public string LastName { get; set; } = "";
    [Required, EmailAddress, StringLength(254)] public string Email { get; set; } = "";
    [Required, StringLength(128, MinimumLength = 12)] public string Password { get; set; } = "";
    [StringLength(30)] public string PhoneNumber { get; set; } = "";
    [StringLength(500)] public string BillingAddress { get; set; } = "";
    [RegularExpression("Email|Phone|InApp")] public string PreferredCommunicationMethod { get; set; } = "Email";
    [StringLength(300)] public string EmergencyContact { get; set; } = "";
}
public sealed class LoginRequest
{
    [Required, EmailAddress, StringLength(254)] public string Email { get; set; } = "";
    [Required, StringLength(128)] public string Password { get; set; } = "";
}
public sealed class HostCreateRequest
{
    [Required, StringLength(80)] public string FirstName { get; set; } = "";
    [Required, StringLength(80)] public string LastName { get; set; } = "";
    [Required, EmailAddress, StringLength(254)] public string Email { get; set; } = "";
    [StringLength(30)] public string PhoneNumber { get; set; } = "";
    [StringLength(2000)] public string HostDescription { get; set; } = "";
}
public sealed class HostUpdateRequest
{
    [StringLength(80, MinimumLength = 1)] public string? FirstName { get; set; }
    [StringLength(80, MinimumLength = 1)] public string? LastName { get; set; }
    [EmailAddress, StringLength(254)] public string? Email { get; set; }
    [StringLength(30)] public string? PhoneNumber { get; set; }
    [StringLength(2000)] public string? HostDescription { get; set; }
}
public sealed class SeasonalRateRequest
{
    public DateOnly StartDate { get; set; }
    public DateOnly EndDate { get; set; }
    [Range(typeof(decimal), "0.01", "1000000")] public decimal NightlyRate { get; set; }
}
public sealed class BookingCreateRequest
{
    public Guid RentalId { get; set; }
    public DateOnly CheckInDate { get; set; }
    public DateOnly CheckOutDate { get; set; }
    [Range(1, 100)] public int NumberOfAdults { get; set; } = 1;
    [Range(0, 100)] public int NumberOfChildren { get; set; }
    [Range(0, 100)] public int NumberOfInfants { get; set; }
    [Range(0, 10)] public int NumberOfPets { get; set; }
    [StringLength(2000)] public string? SpecialRequests { get; set; }
    [Range(typeof(bool), "true", "true")] public bool GuestConfirmation { get; set; }
}
public sealed class CancellationRequest { [Required, StringLength(1000)] public string Reason { get; set; } = ""; }
public sealed class BookingTransitionRequest
{
    [Required, RegularExpression("Confirm|CheckIn|Complete|NoShow")] public string Action { get; set; } = "";
}
public sealed class PaymentCreateRequest
{
    [Required, RegularExpression("Simulated")] public string PaymentMethod { get; set; } = "Simulated";
    [Required, RegularExpression("USD")] public string Currency { get; set; } = "USD";
    public bool SimulateFailure { get; set; }
}
public sealed class ReviewCreateRequest
{
    [Range(1, 5)] public int OverallRating { get; set; }
    [Range(1, 5)] public int CleanlinessRating { get; set; }
    [Range(1, 5)] public int AccuracyRating { get; set; }
    [Range(1, 5)] public int CommunicationRating { get; set; }
    [Range(1, 5)] public int LocationRating { get; set; }
    [Range(1, 5)] public int ValueRating { get; set; }
    [StringLength(4000)] public string ReviewComments { get; set; } = "";
}
public sealed class ReviewUpdateRequest { [Required, StringLength(4000)] public string ReviewComments { get; set; } = ""; }
public sealed class HostResponseRequest { [Required, StringLength(4000)] public string HostResponse { get; set; } = ""; }
public sealed class PhotoCreateRequest
{
    [Required, Url, StringLength(2048)] public string ImageUrl { get; set; } = "";
    [StringLength(300)] public string Caption { get; set; } = "";
    [Range(0, 1000)] public int DisplayOrder { get; set; }
}
public sealed class AvailabilityUpdateRequest
{
    public bool IsBlocked { get; set; }
    [StringLength(500)] public string BlockedReason { get; set; } = "";
}
public sealed class FavoriteCreateRequest { public Guid RentalId { get; set; } }
public class PageRequest
{
    [Range(1, 1000000)] public int Page { get; set; } = 1;
    [Range(1, 100)] public int PageSize { get; set; } = 20;
}
public sealed class RentalSearchRequest : PageRequest
{
    [StringLength(100)] public string? City { get; set; }
    [StringLength(100)] public string? State { get; set; }
    [Range(1, 100)] public int? Guests { get; set; }
    [Range(typeof(decimal), "0", "1000000")] public decimal? MinPrice { get; set; }
    [Range(typeof(decimal), "0", "1000000")] public decimal? MaxPrice { get; set; }
    public DateOnly? Start { get; set; }
    public DateOnly? End { get; set; }
    [MaxLength(100)] public Guid[] AmenityIds { get; set; } = [];
}
public sealed class AvailabilityQuery
{
    public DateOnly Start { get; set; }
    public DateOnly End { get; set; }
}
