using API.Models;

namespace API.DTOs.Responses;

public sealed class RentalDetailResponse
{
    public Guid RentalId { get; init; }
    public Guid HostId { get; init; }
    public string ListingTitle { get; init; } = "";
    public string Description { get; init; } = "";
    public string PropertyType { get; init; } = "";
    public PropertyStatus PropertyStatus { get; init; }
    public string StreetAddress { get; init; } = "";
    public string? ApartmentNumber { get; init; }
    public string City { get; init; } = "";
    public string State { get; init; } = "";
    public string ZipCode { get; init; } = "";
    public decimal? Latitude { get; init; }
    public decimal? Longitude { get; init; }
    public string PropertyTimeZone { get; init; } = "";
    public int MaximumGuests { get; init; }
    public int? SquareFootage { get; init; }
    public int NumberOfBeds { get; init; }
    public decimal NumberOfBathrooms { get; init; }
    public decimal NightlyRate { get; init; }
    public decimal? WeekendRate { get; init; }
    public decimal CleaningFee { get; init; }
    public decimal SecurityDeposit { get; init; }
    public decimal LocalTaxRate { get; init; }
    public CancellationPolicy CancellationPolicy { get; init; }
    public int MinimumStayNights { get; init; }
    public int MaximumStayNights { get; init; }
    public TimeOnly CheckInWindowStart { get; init; }
    public TimeOnly CheckInWindowEnd { get; init; }
    public TimeOnly CheckOutWindowStart { get; init; }
    public TimeOnly CheckOutWindowEnd { get; init; }
    public string ParkingAvailability { get; init; } = "";
    public string AccessibilityAccommodations { get; init; } = "";
    public PetPolicy PetPolicy { get; init; }
    public string SmokingPolicy { get; init; } = "";
    public string QuietHours { get; init; } = "";
    public string EventRestrictions { get; init; } = "";
    public string HouseRules { get; init; } = "";
    public string SleepingArrangements { get; init; } = "";
    public string NearbyAttractions { get; init; } = "";
    public DateTimeOffset ListingCreationDate { get; init; }
    public DateTimeOffset LastUpdatedDate { get; init; }
    public DateTimeOffset? PublishedDate { get; init; }
    public bool InstantBookingEnabled { get; init; }
    public string CheckInMethod { get; init; } = "";
    public string AvailabilityStatus { get; init; } = "";
    public decimal? AverageRating { get; init; }
    public int TotalReviews { get; init; }
    public int TotalBookings { get; init; }
    public IReadOnlyList<AmenityResponse> Amenities { get; init; } = [];
    public IReadOnlyList<SeasonalRateResponse> SeasonalRates { get; init; } = [];
}