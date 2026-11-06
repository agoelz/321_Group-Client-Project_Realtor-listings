using API.Models;

namespace API.Data;

// Enumerate results inside store.Execute; returned entities belong to the shared store.
public static class BookingQueries
{
    public static IEnumerable<Booking> BookingsForCustomer(this IDataSession db, Guid customerId) =>
        db.All<Booking>().Where(booking => booking.CustomerId == customerId);

    public static IEnumerable<Booking> BookingsForRental(this IDataSession db, Guid rentalId) =>
        db.All<Booking>().Where(booking => booking.RentalId == rentalId);

    public static IEnumerable<Payment> PaymentsForBooking(this IDataSession db, Guid bookingId) =>
        db.All<Payment>().Where(payment => payment.BookingId == bookingId);

    public static decimal BookingTotalPaid(this IDataSession db, Guid bookingId) =>
        db.PaymentsForBooking(bookingId)
            .Where(payment => payment.PaymentStatus is PaymentStatus.Succeeded or PaymentStatus.PartiallyRefunded or PaymentStatus.Refunded)
            .Sum(payment => payment.PaymentAmount - payment.RefundAmount);
}
