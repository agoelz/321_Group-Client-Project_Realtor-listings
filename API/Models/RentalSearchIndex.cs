namespace API.Models;

public sealed class RentalSearchIndex : Entity
{
    // The index ID is the rental ID: one vector per listing.
    public string SourceHash { get; set; } = "";
    public string Model { get; set; } = "";
    public string VectorJson { get; set; } = "";
    public DateTimeOffset IndexedAt { get; set; }
}
