using API.Models;

namespace API.Data;

// Visibility and ownership checks remain in services; these helpers only select records.
public static class CommunityQueries
{
    public static IEnumerable<Review> VisibleReviewsForRental(this IDataSession db, Guid rentalId) =>
        db.All<Review>().Where(review => review.RentalId == rentalId && !review.IsHidden);

    public static bool HasReviewForBooking(this IDataSession db, Guid bookingId) =>
        db.All<Review>().Any(review => review.BookingId == bookingId);

    public static IEnumerable<Favorite> FavoritesForCustomer(this IDataSession db, Guid customerId) =>
        db.All<Favorite>().Where(favorite => favorite.CustomerId == customerId);

    public static Favorite? FindFavorite(this IDataSession db, Guid customerId, Guid rentalId) =>
        db.FavoritesForCustomer(customerId).SingleOrDefault(favorite => favorite.RentalId == rentalId);

    public static IEnumerable<Notification> NotificationsForCustomer(this IDataSession db, Guid customerId) =>
        db.All<Notification>().Where(notification => notification.CustomerId == customerId);
}
