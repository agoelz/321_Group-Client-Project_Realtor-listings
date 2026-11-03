// Shared business checks used by services. Failed checks throw ApiException; the HTTP error handler
// turns it into a response. These helpers also centralize date, money, and ownership conventions.
using API.Data;
using API.Models;

namespace API.Services;

public static class Rules
{
    public static void Require(bool condition, int status, string message)
    {
        if (!condition)
            throw new ApiException(status, message);
    }

    public static T Find<T>(IDataSession db, Guid id)
        where T : Entity => db.Find<T>(id) ?? throw new ApiException(404, "Resource not found.");

    // Find a customer and reject inactive accounts before performing customer operations.
    public static Customer Customer(IDataSession db, Guid id)
    {
        var customer = Find<Customer>(db, id);
        Require(customer.AccountStatus == AccountStatus.Active, 403, "Account is not active.");
        return customer;
    }

    // Find the host profile linked to this customer ID; a customer without a host profile gets 403.
    public static Host MyHost(IDataSession db, Guid caller) => db.FindHostByCustomer(caller)
        ?? throw new ApiException(403, "Create a host profile first.");

    public static Host OwnedHost(IDataSession db, Guid id, Guid caller)
    {
        var host = Find<Host>(db, id);
        Require(host.CustomerId == caller, 403, "You do not own this host profile.");
        return host;
    }

    // Rental.HostId points to Host; Host.CustomerId links that profile to the authenticated account.
    public static bool Owns(IDataSession db, Rental rental, Guid? caller) => db.Find<Host>(rental.HostId)?.CustomerId == caller;

    // Return a rental only after verifying caller ownership. Used before host-only reads or edits.
    public static Rental OwnedRental(IDataSession db, Guid id, Guid caller)
    {
        var rental = Find<Rental>(db, id);
        Require(Owns(db, rental, caller), 403, "You do not own this rental.");
        return rental;
    }

    // Public visitors can see active listings. Owners can also see their own unpublished listings.
    public static Rental VisibleRental(IDataSession db, Guid id, Guid? caller)
    {
        var rental = Find<Rental>(db, id);
        Require(rental.PropertyStatus == PropertyStatus.Active || Owns(db, rental, caller), 404, "Rental not found.");
        return rental;
    }

    // Allow the booking customer, or its rental owner unless customerOnly restricts the operation.
    public static Booking AccessibleBooking(IDataSession db, Guid id, Guid caller, bool customerOnly = false)
    {
        var booking = Find<Booking>(db, id);
        Require(
            booking.CustomerId == caller || (!customerOnly && Owns(db, Find<Rental>(db, booking.RentalId), caller)),
            403,
            "Booking belongs to another account.");
        return booking;
    }

    // Cancelled bookings free dates; pending/confirmed and retained completed/no-show history occupy them.
    public static bool Occupies(Booking booking) => booking.BookingStatus is BookingStatus.Pending or BookingStatus.Confirmed or BookingStatus.Completed or BookingStatus.NoShow;

    // Two stays overlap when each starts before the other ends. Checkout is exclusive.
    // except excludes the booking being confirmed so it does not conflict with itself.
    // Both occupied bookings and manual date blocks must be absent.
    public static bool Available(IDataSession db, Guid rentalId, DateOnly start, DateOnly end, Guid? except = null) => !db.BookingsForRental(rentalId).Any(booking => booking.Id != except
        && Occupies(booking)
        && booking.CheckInDate < end
        && start < booking.CheckOutDate)
        && !db.DateBlocksForRental(rentalId).Any(block => block.Date >= start && block.Date < end);

    public static bool IsReserved(IDataSession db, Guid rentalId, DateOnly date) =>
        db.BookingsForRental(rentalId).Any(booking => Occupies(booking)
            && booking.CheckInDate <= date && date < booking.CheckOutDate);

    // Reject missing/reversed/overlong intervals; end is the first day outside the stay.
    public static void DateRange(DateOnly start, DateOnly end) => Require(
        start != default && end > start && end.DayNumber - start.DayNumber <= 365,
        400,
        "Dates must be ordered and span at most 365 nights; checkout is exclusive.");

    // Convert the clock's UTC instant to the property time zone before deciding its local calendar date.
    public static DateOnly Today(Rental rental, TimeProvider clock) => DateOnly.FromDateTime(TimeZoneInfo.ConvertTime(clock.GetUtcNow(), TimeZoneInfo.FindSystemTimeZoneById(rental.PropertyTimeZone)).DateTime);

    // Round decimal money to two places with midpoint values rounded away from zero.
    public static decimal Money(decimal value) => decimal.Round(value, 2, MidpointRounding.AwayFromZero);

    // Record an in-app notification linked to the booking; no email or SMS delivery takes place.
    public static void Notify(IDataSession db, Booking booking, string type) => db.Add(new Notification { CustomerId = booking.CustomerId, BookingId = booking.Id, NotificationType = type });
}
