using API.Models;

namespace API.Data;

// Use these queries only inside store.Execute so entity access stays under the store lock.
public static class AccountQueries
{
    // Emails are normalized by AccountService before querying or storing them.
    public static Customer? FindCustomerByEmail(this IDataSession db, string normalizedEmail) =>
        db.All<Customer>().SingleOrDefault(customer => customer.Email == normalizedEmail);

    public static Host? FindHostByCustomer(this IDataSession db, Guid customerId) =>
        db.All<Host>().SingleOrDefault(host => host.CustomerId == customerId);

    public static bool HostEmailInUse(this IDataSession db, string normalizedEmail, Guid? exceptHostId = null) =>
        db.All<Host>().Any(host => host.Email == normalizedEmail && host.Id != exceptHostId);

    public static int CountCustomerBookings(this IDataSession db, Guid customerId) =>
        db.All<Booking>().Count(booking => booking.CustomerId == customerId);

    // Count settled charges net of refunds; pending and failed payments do not count as spending.
    public static decimal CustomerTotalSpent(this IDataSession db, Guid customerId) =>
        db.All<Payment>()
            .Where(payment => payment.CustomerId == customerId
                && payment.PaymentStatus is PaymentStatus.Succeeded or PaymentStatus.Refunded or PaymentStatus.PartiallyRefunded)
            .Sum(payment => payment.PaymentAmount - payment.RefundAmount);
}
