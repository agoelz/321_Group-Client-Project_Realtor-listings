using API.Data;
using API.DTOs.Requests;
using API.Models;

namespace API.Services;

public static class RentalValidation
{
    // Validate relationships and combinations that individual DTO attributes cannot express.
    public static void Validate(IDataSession db, Rental rental, Guid[]? amenities, List<SeasonalRateRequest>? seasonal)
    {
        Rules.Require(
            !string.IsNullOrWhiteSpace(rental.ListingTitle)
            && !string.IsNullOrWhiteSpace(rental.Description)
            && !string.IsNullOrWhiteSpace(rental.PropertyType)
            && !string.IsNullOrWhiteSpace(rental.StreetAddress)
            && !string.IsNullOrWhiteSpace(rental.City)
            && !string.IsNullOrWhiteSpace(rental.State)
            && !string.IsNullOrWhiteSpace(rental.ZipCode),
            400,
            "Listing and address fields are required.");

        // The enum contains moderation states, but hosts are allowed to choose only Draft or Active.
        Rules.Require(
            rental.PropertyStatus is PropertyStatus.Draft or PropertyStatus.Active,
            400,
            "Hosts may use Draft or Active; moderation statuses are reserved.");
        Rules.Require(
            rental.MinimumStayNights >= 1 && rental.MaximumStayNights >= rental.MinimumStayNights && rental.MaximumStayNights <= 365,
            400,
            "Invalid stay limits.");
        Rules.Require(
            rental.MaximumGuests is >= 1 and <= 100 && rental.NumberOfBeds > 0 && rental.NumberOfBathrooms > 0,
            400,
            "Invalid capacity.");

        // Within-day check-in and checkout windows must each have a start earlier than their end.
        Rules.Require(
            rental.CheckInWindowStart < rental.CheckInWindowEnd && rental.CheckOutWindowStart < rental.CheckOutWindowEnd,
            400,
            "Time windows must be ordered within one day.");
        Rules.Require(
            rental.NightlyRate > 0
            && rental.CleaningFee >= 0
            && rental.SecurityDeposit >= 0
            && (!rental.WeekendRate.HasValue
            || rental.WeekendRate > 0)
            && rental.LocalTaxRate is >= 0 and <= 1,
            400,
            "Invalid prices or tax rate.");

        // Reject fractional cents by comparing each input to its rounded monetary value.
        Rules.Require(
            new[] { rental.NightlyRate, rental.CleaningFee, rental.SecurityDeposit, rental.WeekendRate ?? 0 }.All(x => Rules.Money(x) == x),
            400,
            "Prices must have at most two decimal places.");

        // Check that the runtime recognizes the property time zone used for date-sensitive booking rules.
        try
        {
            TimeZoneInfo.FindSystemTimeZoneById(rental.PropertyTimeZone);
        }
        catch (Exception e) when (e is TimeZoneNotFoundException or InvalidTimeZoneException or ArgumentException)
        {
            throw new ApiException(400, "Unknown property time zone.");
        }

        // For supplied amenity IDs, require no duplicates and verify each referenced amenity exists.
        if (amenities is not null)
            Rules.Require(
                amenities.Distinct().Count() == amenities.Length
                && amenities.All(id => db.Find<Amenity>(id) != null),
                400,
                "Amenities must be unique existing IDs.");
        if (seasonal is not null)
        {
            Rules.Require(seasonal.All(x => x is not null), 400, "Seasonal rates cannot contain null entries.");

            // Sort seasonal ranges, validate individual prices/dates, then reject overlapping neighbors.
            var ordered = seasonal.OrderBy(x => x.StartDate).ToArray();
            foreach (var rate in ordered)
            {
                Rules.DateRange(rate.StartDate, rate.EndDate);
                Rules.Require(
                    rate.NightlyRate > 0 && Rules.Money(rate.NightlyRate) == rate.NightlyRate,
                    400,
                    "Seasonal rates must be positive with at most two decimals.");
            }

            for (var i = 1; i < ordered.Length; i++)
                Rules.Require(ordered[i - 1].EndDate <= ordered[i].StartDate, 400, "Seasonal ranges may not overlap.");
        }
    }

}
