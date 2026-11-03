// Review, favorite, and recorded-notification operations used by several controllers.
// All mutable entity access stays inside store.Execute; mapping selects the response fields.
using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public sealed class CommunityService(IAppDataStore store)
{
    // List only non-hidden reviews on a rental the caller can view; newest reviews come first.
    public PageResponse<ReviewResponse> Reviews(Guid id, Guid? caller, PageRequest request) => store.Execute(db =>
    {
        Rules.VisibleRental(db, id, caller);
        return Mapping.Page(
            db.VisibleReviewsForRental(id)
            .OrderByDescending(review => review.ReviewSubmissionDate)
            .Select(Mapping.Review),
            request);
    });

    // Create a review only for the caller's completed booking, with one review per booking.
    public ReviewResponse Review(Guid caller, Guid bookingId, ReviewCreateRequest request) => store.Execute(db =>
    {
        var booking = Rules.AccessibleBooking(db, bookingId, caller, customerOnly: true);
        Rules.Require(booking.BookingStatus == BookingStatus.Completed, 409, "Only completed stays can be reviewed.");
        Rules.Require(!db.HasReviewForBooking(bookingId), 409, "This booking already has a review.");

        // Validate all six rating dimensions as integers from 1 through 5.
        Rules.Require(
            new[] { request.OverallRating, request.CleanlinessRating, request.AccuracyRating, request.CommunicationRating, request.LocationRating, request.ValueRating }.All(x => x is >= 1 and <= 5),
            400,
            "Ratings must be integers 1–5.");

        // Take customer/rental relationships from the authorized booking, not from request-supplied IDs.
        var review = new Review
        {
            BookingId = bookingId,
            CustomerId = caller,
            RentalId = booking.RentalId,
            OverallRating = request.OverallRating,
            CleanlinessRating = request.CleanlinessRating,
            AccuracyRating = request.AccuracyRating,
            CommunicationRating = request.CommunicationRating,
            LocationRating = request.LocationRating,
            ValueRating = request.ValueRating,
            ReviewComments = request.ReviewComments
        };
        db.Add(review);
        return Mapping.Review(review);
    });

    // Check both the rental's visibility and the review's hidden flag before returning it.
    public ReviewResponse GetReview(Guid id, Guid? caller) => store.Execute(db =>
    {
        var review = Rules.Find<Review>(db, id);
        Rules.VisibleRental(db, review.RentalId, caller);
        Rules.Require(!review.IsHidden, 404, "Review not found.");
        return Mapping.Review(review);
    });

    // Only the author can edit review comments; the original ratings remain unchanged.
    public ReviewResponse UpdateReview(Guid caller, Guid id, ReviewUpdateRequest request) => store.Execute(db =>
    {
        var review = Rules.Find<Review>(db, id);
        Rules.Require(review.CustomerId == caller, 403, "This review belongs to another customer.");
        review.ReviewComments = request.ReviewComments;
        return Mapping.Review(review);
    });

    // Verify ownership of the reviewed rental before adding/replacing a host reply.
    public ReviewResponse HostResponse(Guid caller, Guid id, HostResponseRequest request) => store.Execute(db =>
    {
        var review = Rules.Find<Review>(db, id);
        Rules.OwnedRental(db, review.RentalId, caller);
        review.HostResponse = request.HostResponse;
        return Mapping.Review(review);
    });

    // Return only this customer's saved-rental links, newest first, with paging.
    public PageResponse<FavoriteResponse> Favorites(Guid caller, PageRequest request) => store.Execute(db => Mapping.Page(
        db.FavoritesForCustomer(caller)
        .OrderByDescending(favorite => favorite.DateSaved)
        .Select(Mapping.Favorite),
        request));

    // Require an active customer, a publicly visible rental, and no existing customer/rental pair.
    public FavoriteResponse AddFavorite(Guid caller, FavoriteCreateRequest request) => store.Execute(db =>
    {
        Rules.Customer(db, caller);
        Rules.VisibleRental(db, request.RentalId, null);
        Rules.Require(
            db.FindFavorite(caller, request.RentalId) is null,
            409,
            "Rental is already saved.");
        var favorite = new Favorite
        {
            CustomerId = caller,
            RentalId = request.RentalId
        };
        db.Add(favorite);
        return Mapping.Favorite(favorite);
    });

    // Find by both customer and rental ID so one customer cannot delete another's favorite.
    public void DeleteFavorite(Guid caller, Guid id) => store.Execute(db =>
    {
        var favorite = db.FindFavorite(caller, id) ?? throw new ApiException(404, "Saved rental not found.");

        db.Remove(favorite);
    });

    // Return the caller's notification records. These indicate recorded events, not delivered emails/texts.
    public PageResponse<NotificationResponse> Notifications(Guid caller, PageRequest request) => store.Execute(db => Mapping.Page(
        db.NotificationsForCustomer(caller)
        .OrderBy(notification => notification.Id)
        .Select(Mapping.Notification),
        request));
}
