using API.Models;

namespace API.Services;

public sealed record BookingPrice(decimal NightlyRate, decimal Accommodation, decimal Taxes, decimal Total);

public static class BookingPriceCalculator
{
    // The caller validates the date range. Checkout is exclusive; seasonal rates override weekends.
    public static BookingPrice Calculate(Rental rental, IReadOnlyList<RentalSeasonalRate> seasonalRates,
        DateOnly checkIn, DateOnly checkOut)
    {
        decimal accommodation = 0;
        for (var date = checkIn; date < checkOut; date = date.AddDays(1))
        {
            var seasonal = seasonalRates.SingleOrDefault(rate => rate.StartDate <= date && date < rate.EndDate);
            var isWeekend = date.DayOfWeek is DayOfWeek.Friday or DayOfWeek.Saturday;
            accommodation += seasonal?.NightlyRate
                ?? (isWeekend ? rental.WeekendRate ?? rental.NightlyRate : rental.NightlyRate);
        }

        // The security deposit is refundable and is not taxed.
        var taxes = Rules.Money((accommodation + rental.CleaningFee) * rental.LocalTaxRate);
        var nights = checkOut.DayNumber - checkIn.DayNumber;
        return new BookingPrice(
            Rules.Money(accommodation / nights),
            accommodation,
            taxes,
            accommodation + rental.CleaningFee + taxes + rental.SecurityDeposit);
    }
}
