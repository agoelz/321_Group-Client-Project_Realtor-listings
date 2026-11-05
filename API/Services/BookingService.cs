// Reservation, lifecycle, and simulated-payment rules called by BookingsController.
// store.Execute keeps each check-and-change operation under one in-process lock.
using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public sealed class BookingService(IAppDataStore store, TimeProvider clock)
{
    // Validate a reservation, compute its price from current listing rates, store a snapshot, and map it.
    public BookingResponse Create(Guid caller, BookingCreateRequest request) => store.Execute(db =>
    {
        // First require an active customer and a bookable rental that this customer does not own.
        Rules.Customer(db, caller);
        var rental = Rules.Find<Rental>(db, request.RentalId);
        Rules.Require(rental.PropertyStatus == PropertyStatus.Active, 409, "Rental is not active.");
        Rules.Require(!Rules.Owns(db, rental, caller), 400, "Hosts cannot book their own rental.");

        ValidateStay(rental, request);

        // Check for overlapping bookings/manual blocks before inserting. The shared lock covers both steps.
        Rules.Require(Rules.Available(db, rental.Id, request.CheckInDate, request.CheckOutDate), 409, "Dates are already reserved or blocked.");

        var price = BookingPriceCalculator.Calculate(rental, db.SeasonalRatesForRental(rental.Id).ToArray(),
            request.CheckInDate, request.CheckOutDate);

        // Copy the request's dates/party details and snapshot the calculated money and cancellation policy.
        // Later edits to the rental do not change these saved amounts.
        var booking = new Booking
        {
            CustomerId = caller,
            RentalId = rental.Id,
            CheckInDate = request.CheckInDate,
            CheckOutDate = request.CheckOutDate,
            NumberOfAdults = request.NumberOfAdults,
            NumberOfChildren = request.NumberOfChildren,
            NumberOfInfants = request.NumberOfInfants,
            NumberOfPets = request.NumberOfPets,
            SpecialRequests = request.SpecialRequests,
            GuestConfirmation = request.GuestConfirmation,
            NightlyRateAtBooking = price.NightlyRate,
            AccommodationTotal = price.Accommodation,
            CleaningFee = rental.CleaningFee,
            SecurityDeposit = rental.SecurityDeposit,
            Taxes = price.Taxes,
            Discounts = 0,
            TotalBookingAmount = price.Total,
            CancellationPolicy = rental.CancellationPolicy,
            BookingStatus = rental.InstantBookingEnabled ? BookingStatus.Confirmed : BookingStatus.Pending,
            BookingCreationDate = clock.GetUtcNow()
        };

        // Insert the reservation, record its notification, and return a BookingResponse instead of the entity.
        db.Add(booking);
        Rules.Notify(db, booking, "BookingCreated");
        return Mapping.Booking(booking);
    });

    // Only the booking customer or rental owner may retrieve this booking.
    public BookingResponse Get(Guid caller, Guid id) => store.Execute(db =>
    {
        var booking = Rules.AccessibleBooking(db, id, caller);
        return Mapping.Booking(booking);
    });

    // Filter by customer, sort newest first, map each entity, and select the requested page.
    public PageResponse<BookingResponse> Mine(Guid caller, PageRequest request) => store.Execute(db => Mapping.Page(
        db.BookingsForCustomer(caller)
        .OrderByDescending(booking => booking.BookingCreationDate)
        .Select(Mapping.Booking),
        request));

    // Check host ownership before returning the rental's booking history.
    public PageResponse<BookingResponse> ForRental(Guid caller, Guid id, PageRequest request) => store.Execute(db =>
    {
        Rules.OwnedRental(db, id, caller);
        return Mapping.Page(
            db.BookingsForRental(id)
            .OrderByDescending(booking => booking.BookingCreationDate)
            .Select(Mapping.Booking),
            request);
    });

    // Keep the historical booking but mark it Cancelled so availability no longer treats it as occupied.
    public BookingResponse Cancel(Guid caller, Guid id, CancellationRequest request) => store.Execute(db =>
    {
        var booking = Rules.AccessibleBooking(db, id, caller);
        var rental = Rules.Find<Rental>(db, booking.RentalId);
        Rules.Require(
            booking.BookingStatus is BookingStatus.Pending or BookingStatus.Confirmed,
            409,
            "Only pending or confirmed bookings can be cancelled.");
        Rules.Require(Rules.Today(rental, clock) < booking.CheckInDate, 409, "Cancellation must occur before the check-in date.");
        Rules.Require(!string.IsNullOrWhiteSpace(request.Reason), 400, "Cancellation reason is required.");

        // Host cancellations and Flexible bookings refund all available paid funds; otherwise refund the deposit only.
        var fullRefund = Rules.Owns(db, rental, caller) || booking.CancellationPolicy == CancellationPolicy.Flexible;
        Refund(db, booking, fullRefund ? decimal.MaxValue : booking.SecurityDeposit);

        // Record the cancellation timestamp/reason after processing the simulated refund.
        booking.BookingStatus = BookingStatus.Cancelled;
        booking.CancellationDate = clock.GetUtcNow();
        booking.CancellationReason = request.Reason;
        Rules.Notify(db, booking, "BookingCancelled");
        return Mapping.Booking(booking);
    });

    // Only the rental owner may request state changes; each switch case checks its prerequisites.
    public BookingResponse Transition(Guid caller, Guid id, BookingTransitionRequest request) => store.Execute(db =>
    {
        var booking = Rules.Find<Booking>(db, id);
        var rental = Rules.OwnedRental(db, booking.RentalId, caller);
        var today = Rules.Today(rental, clock);
        switch (request.Action)
        {
            // A pending reservation can be confirmed while timely and active, if its dates still do not conflict.
            case "Confirm":
                Rules.Require(
                    booking.BookingStatus == BookingStatus.Pending
                    && rental.PropertyStatus == PropertyStatus.Active
                    && today <= booking.CheckInDate,
                    409,
                    "Booking cannot be confirmed.");
                Rules.Require(
                    Rules.Available(db, rental.Id, booking.CheckInDate, booking.CheckOutDate, booking.Id),
                    409,
                    "Booking conflicts with reserved or blocked dates.");
                booking.BookingStatus = BookingStatus.Confirmed;
                break;

            // Check-in requires a confirmed, fully paid stay during its occupied date range.
            case "CheckIn":
                Rules.Require(
                    booking.BookingStatus == BookingStatus.Confirmed
                    && !booking.CheckInCompletionStatus
                    && today >= booking.CheckInDate
                    && today < booking.CheckOutDate,
                    409,
                    "Booking cannot be checked in.");
                Rules.Require(db.BookingTotalPaid(booking.Id) >= booking.TotalBookingAmount, 409, "Simulated payment must succeed before check-in.");
                booking.CheckInCompletionStatus = true;
                break;

            // Completion requires recorded check-in and an arrived checkout date; return the security deposit.
            case "Complete":
                Rules.Require(
                    booking.BookingStatus == BookingStatus.Confirmed && booking.CheckInCompletionStatus && today >= booking.CheckOutDate,
                    409,
                    "Only a checked-in stay that has ended can be completed.");
                booking.BookingStatus = BookingStatus.Completed;
                booking.CheckOutCompletionStatus = true;
                Refund(db, booking, booking.SecurityDeposit);
                break;

            // After checkout, a confirmed stay with no check-in can be marked NoShow; return the deposit.
            case "NoShow":
                Rules.Require(
                    booking.BookingStatus == BookingStatus.Confirmed && !booking.CheckInCompletionStatus && today >= booking.CheckOutDate,
                    409,
                    "No-show can only be recorded after an unoccupied stay ends.");
                booking.BookingStatus = BookingStatus.NoShow;
                Refund(db, booking, booking.SecurityDeposit);
                break;
            default:
                throw new ApiException(400, "Unknown booking action.");
        }

        Rules.Notify(db, booking, "Booking" + request.Action);
        return Mapping.Booking(booking);
    });

    // Authorize access, sort the booking's payment attempts by date, and return a page of DTOs.
    public PageResponse<PaymentResponse> Payments(Guid caller, Guid id, PageRequest request) => store.Execute(db =>
    {
        Rules.AccessibleBooking(db, id, caller);
        return Mapping.Page(db.PaymentsForBooking(id)
            .OrderBy(payment => payment.PaymentDate)
            .Select(Mapping.Payment), request);
    });

    // Only the booking customer can record a simulated USD payment. No payment processor is contacted.
    public PaymentResponse Pay(Guid caller, Guid id, PaymentCreateRequest request) => store.Execute(db =>
    {
        var booking = Rules.AccessibleBooking(db, id, caller, customerOnly: true);
        Rules.Require(request.PaymentMethod == "Simulated" && request.Currency == "USD", 400, "Only simulated USD payments are supported.");
        Rules.Require(booking.BookingStatus == BookingStatus.Confirmed, 409, "Only confirmed bookings can be paid.");

        // Calculate the outstanding amount from the stored booking total and net successful payments.
        var due = booking.TotalBookingAmount - db.BookingTotalPaid(booking.Id);
        Rules.Require(due > 0, 409, "Booking is already paid.");

        // A simulated failure is stored as a failed attempt; otherwise this attempt pays the outstanding amount.
        var payment = new Payment
        {
            BookingId = id,
            CustomerId = caller,
            PaymentAmount = due,
            PaymentStatus = request.SimulateFailure ? PaymentStatus.Failed : PaymentStatus.Succeeded,
            PaymentDate = clock.GetUtcNow()
        };
        db.Add(payment);
        Rules.Notify(db, booking, request.SimulateFailure ? "SimulatedPaymentFailed" : "SimulatedPaymentSucceeded");
        return Mapping.Payment(payment);
    });

    private void ValidateStay(Rental rental, BookingCreateRequest request)
    {
        // Check the date order, local current date, and rental-specific stay length limits.
        Rules.DateRange(request.CheckInDate, request.CheckOutDate);
        Rules.Require(request.CheckInDate >= Rules.Today(rental, clock), 400, "Check-in cannot be in the past.");
        var nights = request.CheckOutDate.DayNumber - request.CheckInDate.DayNumber;
        Rules.Require(
            nights >= rental.MinimumStayNights && nights <= rental.MaximumStayNights,
            400,
            "Stay is outside the rental's night limits.");

        // Adults, children, and infants count toward capacity. Pets have their own limit and policy.
        Rules.Require(
            request.NumberOfAdults is >= 1 and <= 100
            && request.NumberOfChildren is >= 0 and <= 100
            && request.NumberOfInfants is >= 0 and <= 100
            && request.NumberOfPets is >= 0 and <= 10
            && request.NumberOfAdults + request.NumberOfChildren + request.NumberOfInfants <= rental.MaximumGuests,
            400,
            "Invalid party size; infants count toward capacity.");
        Rules.Require(request.NumberOfPets == 0 || rental.PetPolicy == PetPolicy.Allowed, 400, "Pets are not allowed.");
        Rules.Require(request.GuestConfirmation, 400, "Guest confirmation is required.");

    }

    // Apply a refund budget across eligible payment records, oldest first. These are bookkeeping changes only.
    private static void Refund(IDataSession db, Booking booking, decimal remaining)
    {
        foreach (var payment in db.PaymentsForBooking(booking.Id)
            .Where(payment => payment.PaymentStatus is PaymentStatus.Succeeded or PaymentStatus.PartiallyRefunded)
            .OrderBy(payment => payment.PaymentDate))
        {
            // Never refund more than either the remaining budget or this charge's unrefunded amount.
            var amount = Math.Min(remaining, payment.PaymentAmount - payment.RefundAmount);
            if (amount <= 0)
                break;
            payment.RefundAmount += amount;
            remaining -= amount;

            // Distinguish a fully refunded charge from one with some money still retained.
            payment.PaymentStatus = payment.RefundAmount == payment.PaymentAmount ? PaymentStatus.Refunded : PaymentStatus.PartiallyRefunded;
        }
    }
}
