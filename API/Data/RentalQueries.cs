using API.Models;

namespace API.Data;

// Call and enumerate these queries inside store.Execute.
public static class RentalQueries
{
    public static IEnumerable<RentalAmenity> AmenityLinksForRental(this IDataSession db, Guid rentalId) =>
        db.All<RentalAmenity>().Where(link => link.RentalId == rentalId);

    public static IEnumerable<Amenity> AmenitiesForRental(this IDataSession db, Guid rentalId) =>
        db.AmenityLinksForRental(rentalId).Select(link => db.Find<Amenity>(link.AmenityId)!);

    public static bool HasAllAmenities(this IDataSession db, Guid rentalId, IEnumerable<Guid> amenityIds)
    {
        var assignedIds = db.AmenityLinksForRental(rentalId).Select(link => link.AmenityId).ToHashSet();
        return amenityIds.All(assignedIds.Contains);
    }

    public static IEnumerable<RentalSeasonalRate> SeasonalRatesForRental(this IDataSession db, Guid rentalId) =>
        db.All<RentalSeasonalRate>().Where(rate => rate.RentalId == rentalId);

    public static IEnumerable<RentalPhoto> PhotosForRental(this IDataSession db, Guid rentalId) =>
        db.All<RentalPhoto>().Where(photo => photo.RentalId == rentalId);

    public static IEnumerable<RentalDateBlock> DateBlocksForRental(this IDataSession db, Guid rentalId) =>
        db.All<RentalDateBlock>().Where(block => block.RentalId == rentalId);

    public static RentalDateBlock? FindDateBlock(this IDataSession db, Guid rentalId, DateOnly date) =>
        db.DateBlocksForRental(rentalId).SingleOrDefault(block => block.Date == date);
}
