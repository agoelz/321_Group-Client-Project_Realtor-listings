using System.ComponentModel.DataAnnotations;
using API.Models;

namespace API.DTOs.Requests;

public sealed class RentalCreateRequest
{
    [Required, StringLength(300)] public string ListingTitle { get; set; } = "";
    [Required, StringLength(4000)] public string Description { get; set; } = "";
    [Required, StringLength(300)] public string PropertyType { get; set; } = "";
    [EnumDataType(typeof(PropertyStatus))] public PropertyStatus PropertyStatus { get; set; }
    [Required, StringLength(300)] public string StreetAddress { get; set; } = "";
    [StringLength(300)] public string? ApartmentNumber { get; set; }
    [Required, StringLength(300)] public string City { get; set; } = "";
    [Required, StringLength(300)] public string State { get; set; } = "";
    [Required, StringLength(300)] public string ZipCode { get; set; } = "";
    [Range(typeof(decimal), "-90", "90")] public decimal? Latitude { get; set; }
    [Range(typeof(decimal), "-180", "180")] public decimal? Longitude { get; set; }
    [Required, StringLength(300)] public string PropertyTimeZone { get; set; } = "UTC";
    [Range(1, 100)] public int MaximumGuests { get; set; } = 1;
    [Range(1, 1000000)] public int? SquareFootage { get; set; }
    [Range(1, 100)] public int NumberOfBeds { get; set; } = 1;
    [Range(typeof(decimal), "0.5", "100")] public decimal NumberOfBathrooms { get; set; } = 1;
    [Range(typeof(decimal), "0.01", "1000000")] public decimal NightlyRate { get; set; }
    [Range(typeof(decimal), "0.01", "1000000")] public decimal? WeekendRate { get; set; }
    [Range(typeof(decimal), "0", "1000000")] public decimal CleaningFee { get; set; }
    [Range(typeof(decimal), "0", "1000000")] public decimal SecurityDeposit { get; set; }
    [Range(typeof(decimal), "0", "1")] public decimal LocalTaxRate { get; set; }
    [EnumDataType(typeof(CancellationPolicy))] public CancellationPolicy CancellationPolicy { get; set; }
    [Range(1, 365)] public int MinimumStayNights { get; set; } = 1;
    [Range(1, 365)] public int MaximumStayNights { get; set; } = 30;
    public TimeOnly CheckInWindowStart { get; set; } = new(15, 0);
    public TimeOnly CheckInWindowEnd { get; set; } = new(22, 0);
    public TimeOnly CheckOutWindowStart { get; set; } = new(6, 0);
    public TimeOnly CheckOutWindowEnd { get; set; } = new(11, 0);
    [StringLength(300)] public string ParkingAvailability { get; set; } = "";
    [StringLength(300)] public string AccessibilityAccommodations { get; set; } = "";
    [EnumDataType(typeof(PetPolicy))] public PetPolicy PetPolicy { get; set; }
    [StringLength(300)] public string SmokingPolicy { get; set; } = "No smoking";
    [StringLength(300)] public string QuietHours { get; set; } = "";
    [StringLength(300)] public string EventRestrictions { get; set; } = "";
    [StringLength(4000)] public string AccessInstructions { get; set; } = "";
    [StringLength(4000)] public string HouseRules { get; set; } = "";
    [StringLength(4000)] public string SleepingArrangements { get; set; } = "";
    [StringLength(4000)] public string SecurityFeatures { get; set; } = "";
    [StringLength(4000)] public string NearbyAttractions { get; set; } = "";
    [StringLength(4000)] public string InsuranceInformation { get; set; } = "";
    public bool InstantBookingEnabled { get; set; } = true;
    [StringLength(300)] public string CheckInMethod { get; set; } = "Host";
    [MaxLength(100)] public Guid[] AmenityIds { get; set; } = [];
    [MaxLength(100)] public List<SeasonalRateRequest> SeasonalRates { get; set; } = [];
}

public sealed class RentalUpdateRequest
{
    [StringLength(300)] public string? ListingTitle { get; set; }
    [StringLength(4000)] public string? Description { get; set; }
    [StringLength(300)] public string? PropertyType { get; set; }
    [EnumDataType(typeof(PropertyStatus))] public PropertyStatus? PropertyStatus { get; set; }
    [StringLength(300)] public string? StreetAddress { get; set; }
    [StringLength(300)] public string? ApartmentNumber { get; set; }
    [StringLength(300)] public string? City { get; set; }
    [StringLength(300)] public string? State { get; set; }
    [StringLength(300)] public string? ZipCode { get; set; }
    [Range(typeof(decimal), "-90", "90")] public decimal? Latitude { get; set; }
    [Range(typeof(decimal), "-180", "180")] public decimal? Longitude { get; set; }
    [StringLength(300)] public string? PropertyTimeZone { get; set; }
    [Range(1, 100)] public int? MaximumGuests { get; set; }
    [Range(1, 1000000)] public int? SquareFootage { get; set; }
    [Range(1, 100)] public int? NumberOfBeds { get; set; }
    [Range(typeof(decimal), "0.5", "100")] public decimal? NumberOfBathrooms { get; set; }
    [Range(typeof(decimal), "0.01", "1000000")] public decimal? NightlyRate { get; set; }
    [Range(typeof(decimal), "0.01", "1000000")] public decimal? WeekendRate { get; set; }
    [Range(typeof(decimal), "0", "1000000")] public decimal? CleaningFee { get; set; }
    [Range(typeof(decimal), "0", "1000000")] public decimal? SecurityDeposit { get; set; }
    [Range(typeof(decimal), "0", "1")] public decimal? LocalTaxRate { get; set; }
    [EnumDataType(typeof(CancellationPolicy))] public CancellationPolicy? CancellationPolicy { get; set; }
    [Range(1, 365)] public int? MinimumStayNights { get; set; }
    [Range(1, 365)] public int? MaximumStayNights { get; set; }
    public TimeOnly? CheckInWindowStart { get; set; }
    public TimeOnly? CheckInWindowEnd { get; set; }
    public TimeOnly? CheckOutWindowStart { get; set; }
    public TimeOnly? CheckOutWindowEnd { get; set; }
    [StringLength(300)] public string? ParkingAvailability { get; set; }
    [StringLength(300)] public string? AccessibilityAccommodations { get; set; }
    [EnumDataType(typeof(PetPolicy))] public PetPolicy? PetPolicy { get; set; }
    [StringLength(300)] public string? SmokingPolicy { get; set; }
    [StringLength(300)] public string? QuietHours { get; set; }
    [StringLength(300)] public string? EventRestrictions { get; set; }
    [StringLength(4000)] public string? AccessInstructions { get; set; }
    [StringLength(4000)] public string? HouseRules { get; set; }
    [StringLength(4000)] public string? SleepingArrangements { get; set; }
    [StringLength(4000)] public string? SecurityFeatures { get; set; }
    [StringLength(4000)] public string? NearbyAttractions { get; set; }
    [StringLength(4000)] public string? InsuranceInformation { get; set; }
    public bool? InstantBookingEnabled { get; set; }
    [StringLength(300)] public string? CheckInMethod { get; set; }
    [MaxLength(100)] public Guid[]? AmenityIds { get; set; }
    [MaxLength(100)] public List<SeasonalRateRequest>? SeasonalRates { get; set; }
}
