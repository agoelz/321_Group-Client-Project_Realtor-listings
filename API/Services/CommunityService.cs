using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;

namespace API.Services;

public sealed class CommunityService(IAppDataStore store)
{
    public PageResponse<ReviewResponse> Reviews(Guid id, Guid? caller, PageRequest q) => store.Execute(db =>
    {
        Rules.VisibleRental(db, id, caller);
        return Mapping.Page(db.All<Review>().Where(r => r.RentalId == id && !r.IsHidden).OrderByDescending(r => r.ReviewSubmissionDate).Select(Mapping.Review), q);
    });
    public ReviewResponse Review(Guid caller, Guid bookingId, ReviewCreateRequest q) => store.Execute(db =>
    {
        var b = Rules.AccessibleBooking(db, bookingId, caller, customerOnly: true);
        Rules.Require(b.BookingStatus == BookingStatus.Completed, 409, "Only completed stays can be reviewed.");
        Rules.Require(!db.All<Review>().Any(r => r.BookingId == bookingId), 409, "This booking already has a review.");
        Rules.Require(new[] { q.OverallRating, q.CleanlinessRating, q.AccuracyRating, q.CommunicationRating, q.LocationRating, q.ValueRating }.All(x => x is >= 1 and <= 5), 400, "Ratings must be integers 1–5.");
        var review = new Review { BookingId = bookingId, CustomerId = caller, RentalId = b.RentalId,
            OverallRating = q.OverallRating, CleanlinessRating = q.CleanlinessRating, AccuracyRating = q.AccuracyRating,
            CommunicationRating = q.CommunicationRating, LocationRating = q.LocationRating, ValueRating = q.ValueRating,
            ReviewComments = q.ReviewComments };
        db.Add(review); return Mapping.Review(review);
    });
    public ReviewResponse GetReview(Guid id, Guid? caller) => store.Execute(db =>
    {
        var r = Rules.Find<Review>(db, id); Rules.VisibleRental(db, r.RentalId, caller);
        Rules.Require(!r.IsHidden, 404, "Review not found."); return Mapping.Review(r);
    });
    public ReviewResponse UpdateReview(Guid caller, Guid id, ReviewUpdateRequest q) => store.Execute(db =>
    {
        var r = Rules.Find<Review>(db, id); Rules.Require(r.CustomerId == caller, 403, "This review belongs to another customer.");
        r.ReviewComments = q.ReviewComments; return Mapping.Review(r);
    });
    public ReviewResponse HostResponse(Guid caller, Guid id, HostResponseRequest q) => store.Execute(db =>
    {
        var r = Rules.Find<Review>(db, id); Rules.OwnedRental(db, r.RentalId, caller);
        r.HostResponse = q.HostResponse; return Mapping.Review(r);
    });
    public PageResponse<FavoriteResponse> Favorites(Guid caller, PageRequest q) => store.Execute(db =>
        Mapping.Page(db.All<Favorite>().Where(f => f.CustomerId == caller).OrderByDescending(f => f.DateSaved).Select(Mapping.Favorite), q));
    public FavoriteResponse AddFavorite(Guid caller, FavoriteCreateRequest q) => store.Execute(db =>
    {
        Rules.Customer(db, caller); Rules.VisibleRental(db, q.RentalId, null);
        Rules.Require(!db.All<Favorite>().Any(f => f.CustomerId == caller && f.RentalId == q.RentalId), 409, "Rental is already saved.");
        var f = new Favorite { CustomerId = caller, RentalId = q.RentalId }; db.Add(f); return Mapping.Favorite(f);
    });
    public void DeleteFavorite(Guid caller, Guid id) => store.Execute(db =>
    {
        var f = db.All<Favorite>().SingleOrDefault(f => f.CustomerId == caller && f.RentalId == id)
            ?? throw new ApiException(404, "Saved rental not found.");
        db.Remove(f); return true;
    });
    public PageResponse<NotificationResponse> Notifications(Guid caller, PageRequest q) => store.Execute(db =>
        Mapping.Page(db.All<Notification>().Where(n => n.CustomerId == caller).OrderBy(n => n.Id)
            .Select(n => new NotificationResponse(n.Id, n.NotificationType, n.DeliveryMethod, n.DeliveryStatus, n.SentDate, n.BookingId)), q));
}
