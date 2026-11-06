using API.Data;
using API.Models;

namespace API.Services;

public static class Rules
{
    public static void Require(bool condition, int status, string message)
    {
        if (!condition) throw new ApiException(status, message);
    }
    public static T Find<T>(IDataSession db, Guid id) where T : Entity => db.Find<T>(id) ?? throw new ApiException(404, "Resource not found.");
    public static Customer Customer(IDataSession db, Guid id)
    {
        var c = Find<Customer>(db, id);
        Require(c.AccountStatus == AccountStatus.Active, 403, "Account is not active.");
        return c;
    }
    public static Host MyHost(IDataSession db, Guid caller) => db.All<Host>().SingleOrDefault(h => h.CustomerId == caller)
        ?? throw new ApiException(403, "Create a host profile first.");
    public static bool Owns(IDataSession db, Rental r, Guid? caller) => db.Find<Host>(r.HostId)?.CustomerId == caller;
    public static Rental OwnedRental(IDataSession db, Guid id, Guid caller)
    {
        var r = Find<Rental>(db, id);
        Require(Owns(db, r, caller), 403, "You do not own this rental."); return r;
    }
    public static Rental VisibleRental(IDataSession db, Guid id, Guid? caller)
    {
        var r = Find<Rental>(db, id);
        Require(r.PropertyStatus == PropertyStatus.Active || Owns(db, r, caller), 404, "Rental not found."); return r;
    }
    public static Booking AccessibleBooking(IDataSession db, Guid id, Guid caller, bool customerOnly = false)
    {
        var b = Find<Booking>(db, id);
        Require(b.CustomerId == caller || (!customerOnly && Owns(db, Find<Rental>(db, b.RentalId), caller)), 403, "Booking belongs to another account.");
        return b;
    }
    public static bool Occupies(Booking b) => b.BookingStatus is BookingStatus.Pending or BookingStatus.Confirmed or BookingStatus.Completed or BookingStatus.NoShow;
    public static bool Available(IDataSession db, Guid rentalId, DateOnly start, DateOnly end, Guid? except = null) =>
        !db.All<Booking>().Any(b => b.Id != except && b.RentalId == rentalId && Occupies(b) && b.CheckInDate < end && start < b.CheckOutDate)
        && !db.All<RentalDateBlock>().Any(b => b.RentalId == rentalId && b.Date >= start && b.Date < end);
    public static void DateRange(DateOnly start, DateOnly end) => Require(start != default && end > start && end.DayNumber - start.DayNumber <= 365, 400, "Dates must be ordered and span at most 365 nights; checkout is exclusive.");
    public static DateOnly Today(Rental r, TimeProvider clock) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(clock.GetUtcNow(), TimeZoneInfo.FindSystemTimeZoneById(r.PropertyTimeZone)).DateTime);
    public static decimal Money(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);
    public static void Notify(IDataSession db, Booking b, string type) => db.Add(new Notification { CustomerId = b.CustomerId, BookingId = b.Id, NotificationType = type });
}
