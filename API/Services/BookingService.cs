using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public sealed class BookingService(IAppDataStore store, TimeProvider clock)
{
    public BookingResponse Create(Guid caller, BookingCreateRequest q) => store.Execute(db =>
    {
        Rules.Customer(db, caller);
        var r = Rules.Find<Rental>(db, q.RentalId);
        Rules.Require(r.PropertyStatus == PropertyStatus.Active, 409, "Rental is not active.");
        Rules.Require(!Rules.Owns(db, r, caller), 400, "Hosts cannot book their own rental.");
        Rules.DateRange(q.CheckInDate, q.CheckOutDate);
        Rules.Require(q.CheckInDate >= Rules.Today(r, clock), 400, "Check-in cannot be in the past.");
        var nights = q.CheckOutDate.DayNumber - q.CheckInDate.DayNumber;
        Rules.Require(nights >= r.MinimumStayNights && nights <= r.MaximumStayNights, 400, "Stay is outside the rental's night limits.");
        Rules.Require(q.NumberOfAdults is >= 1 and <= 100 && q.NumberOfChildren is >= 0 and <= 100
            && q.NumberOfInfants is >= 0 and <= 100 && q.NumberOfPets is >= 0 and <= 10
            && q.NumberOfAdults + q.NumberOfChildren + q.NumberOfInfants <= r.MaximumGuests, 400, "Invalid party size; infants count toward capacity.");
        Rules.Require(q.NumberOfPets == 0 || r.PetPolicy == PetPolicy.Allowed, 400, "Pets are not allowed.");
        Rules.Require(q.GuestConfirmation, 400, "Guest confirmation is required.");
        Rules.Require(Rules.Available(db, r.Id, q.CheckInDate, q.CheckOutDate), 409, "Dates are already reserved or blocked.");
        decimal accommodation = 0;
        for (var date = q.CheckInDate; date < q.CheckOutDate; date = date.AddDays(1))
        {
            var seasonal = db.All<RentalSeasonalRate>().SingleOrDefault(s => s.RentalId == r.Id && s.StartDate <= date && date < s.EndDate);
            accommodation += seasonal?.NightlyRate ?? (date.DayOfWeek is DayOfWeek.Friday or DayOfWeek.Saturday ? r.WeekendRate ?? r.NightlyRate : r.NightlyRate);
        }
        var taxes = Rules.Money((accommodation + r.CleaningFee) * r.LocalTaxRate);
        var b = new Booking
        {
            CustomerId = caller, RentalId = r.Id, CheckInDate = q.CheckInDate, CheckOutDate = q.CheckOutDate,
            NumberOfAdults = q.NumberOfAdults, NumberOfChildren = q.NumberOfChildren, NumberOfInfants = q.NumberOfInfants,
            NumberOfPets = q.NumberOfPets, SpecialRequests = q.SpecialRequests, GuestConfirmation = q.GuestConfirmation,
            NightlyRateAtBooking = Rules.Money(accommodation / nights), AccommodationTotal = accommodation,
            CleaningFee = r.CleaningFee, SecurityDeposit = r.SecurityDeposit, Taxes = taxes, Discounts = 0,
            TotalBookingAmount = accommodation + r.CleaningFee + taxes + r.SecurityDeposit,
            CancellationPolicy = r.CancellationPolicy,
            BookingStatus = r.InstantBookingEnabled ? BookingStatus.Confirmed : BookingStatus.Pending,
            BookingCreationDate = clock.GetUtcNow()
        };
        db.Add(b); Rules.Notify(db, b, "BookingCreated"); return Mapping.Booking(b);
    });
    public BookingResponse Get(Guid caller, Guid id) => store.Execute(db => Mapping.Booking(Rules.AccessibleBooking(db, id, caller)));
    public PageResponse<BookingResponse> Mine(Guid caller, PageRequest q) => store.Execute(db =>
        Mapping.Page(db.All<Booking>().Where(b => b.CustomerId == caller).OrderByDescending(b => b.BookingCreationDate).Select(Mapping.Booking), q));
    public PageResponse<BookingResponse> ForRental(Guid caller, Guid id, PageRequest q) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller);
        return Mapping.Page(db.All<Booking>().Where(b => b.RentalId == id).OrderByDescending(b => b.BookingCreationDate).Select(Mapping.Booking), q);
    });
    public BookingResponse Cancel(Guid caller, Guid id, CancellationRequest q) => store.Execute(db =>
    {
        var b = Rules.AccessibleBooking(db, id, caller); var r = Rules.Find<Rental>(db, b.RentalId);
        Rules.Require(b.BookingStatus is BookingStatus.Pending or BookingStatus.Confirmed, 409, "Only pending or confirmed bookings can be cancelled.");
        Rules.Require(Rules.Today(r, clock) < b.CheckInDate, 409, "Cancellation must occur before the check-in date.");
        Rules.Require(!string.IsNullOrWhiteSpace(q.Reason), 400, "Cancellation reason is required.");
        var fullRefund = Rules.Owns(db, r, caller) || b.CancellationPolicy == CancellationPolicy.Flexible;
        Refund(db, b, fullRefund ? decimal.MaxValue : b.SecurityDeposit);
        b.BookingStatus = BookingStatus.Cancelled; b.CancellationDate = clock.GetUtcNow(); b.CancellationReason = q.Reason;
        Rules.Notify(db, b, "BookingCancelled"); return Mapping.Booking(b);
    });
    public BookingResponse Transition(Guid caller, Guid id, BookingTransitionRequest q) => store.Execute(db =>
    {
        var b = Rules.Find<Booking>(db, id); var r = Rules.OwnedRental(db, b.RentalId, caller);
        var today = Rules.Today(r, clock);
        switch (q.Action)
        {
            case "Confirm":
                Rules.Require(b.BookingStatus == BookingStatus.Pending && r.PropertyStatus == PropertyStatus.Active && today <= b.CheckInDate, 409, "Booking cannot be confirmed.");
                Rules.Require(Rules.Available(db, r.Id, b.CheckInDate, b.CheckOutDate, b.Id), 409, "Booking conflicts with reserved or blocked dates.");
                b.BookingStatus = BookingStatus.Confirmed; break;
            case "CheckIn":
                Rules.Require(b.BookingStatus == BookingStatus.Confirmed && !b.CheckInCompletionStatus && today >= b.CheckInDate && today < b.CheckOutDate, 409, "Booking cannot be checked in.");
                Rules.Require(Paid(db, b) >= b.TotalBookingAmount, 409, "Simulated payment must succeed before check-in.");
                b.CheckInCompletionStatus = true; break;
            case "Complete":
                Rules.Require(b.BookingStatus == BookingStatus.Confirmed && b.CheckInCompletionStatus && today >= b.CheckOutDate, 409, "Only a checked-in stay that has ended can be completed.");
                b.BookingStatus = BookingStatus.Completed; b.CheckOutCompletionStatus = true;
                Refund(db, b, b.SecurityDeposit); break;
            case "NoShow":
                Rules.Require(b.BookingStatus == BookingStatus.Confirmed && !b.CheckInCompletionStatus && today >= b.CheckOutDate, 409, "No-show can only be recorded after an unoccupied stay ends.");
                b.BookingStatus = BookingStatus.NoShow; Refund(db, b, b.SecurityDeposit); break;
            default: throw new ApiException(400, "Unknown booking action.");
        }
        Rules.Notify(db, b, "Booking" + q.Action); return Mapping.Booking(b);
    });
    public PageResponse<PaymentResponse> Payments(Guid caller, Guid id, PageRequest q) => store.Execute(db =>
    {
        Rules.AccessibleBooking(db, id, caller);
        return Mapping.Page(db.All<Payment>().Where(p => p.BookingId == id).OrderBy(p => p.PaymentDate).Select(Mapping.Payment), q);
    });
    public PaymentResponse Pay(Guid caller, Guid id, PaymentCreateRequest q) => store.Execute(db =>
    {
        var b = Rules.AccessibleBooking(db, id, caller, customerOnly: true);
        Rules.Require(q.PaymentMethod == "Simulated" && q.Currency == "USD", 400, "Only simulated USD payments are supported.");
        Rules.Require(b.BookingStatus == BookingStatus.Confirmed, 409, "Only confirmed bookings can be paid.");
        var due = b.TotalBookingAmount - Paid(db, b);
        Rules.Require(due > 0, 409, "Booking is already paid.");
        var p = new Payment { BookingId = id, CustomerId = caller, PaymentAmount = due,
            PaymentStatus = q.SimulateFailure ? PaymentStatus.Failed : PaymentStatus.Succeeded,
            PaymentDate = clock.GetUtcNow() };
        db.Add(p); Rules.Notify(db, b, q.SimulateFailure ? "SimulatedPaymentFailed" : "SimulatedPaymentSucceeded");
        return Mapping.Payment(p);
    });
    private static decimal Paid(IDataSession db, Booking b) => db.All<Payment>().Where(p => p.BookingId == b.Id
        && p.PaymentStatus is PaymentStatus.Succeeded or PaymentStatus.PartiallyRefunded or PaymentStatus.Refunded).Sum(p => p.PaymentAmount - p.RefundAmount);
    private static void Refund(IDataSession db, Booking b, decimal remaining)
    {
        foreach (var p in db.All<Payment>().Where(p => p.BookingId == b.Id && p.PaymentStatus is PaymentStatus.Succeeded or PaymentStatus.PartiallyRefunded).OrderBy(p => p.PaymentDate))
        {
            var amount = Math.Min(remaining, p.PaymentAmount - p.RefundAmount);
            if (amount <= 0) break;
            p.RefundAmount += amount; remaining -= amount;
            p.PaymentStatus = p.RefundAmount == p.PaymentAmount ? PaymentStatus.Refunded : PaymentStatus.PartiallyRefunded;
        }
    }
}
