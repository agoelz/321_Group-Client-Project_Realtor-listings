// MySQL example repository: read Amenity rows and turn them into internal Amenity objects.
// Program.cs registers this repository, but the current amenities endpoint uses RentalService
// and IAppDataStore instead. Registering a repository does not automatically connect a route to it.
using API.Models;
using MySqlConnector;

namespace API.Data;

// Dependency injection supplies the MySqlDataSource configured in Program.cs.
public sealed class AmenityRepository(MySqlDataSource source)
{
    // Return a task because database I/O can take time. ct lets the caller cancel the operation.
    public async Task<IReadOnlyList<Amenity>> ListAsync(CancellationToken ct = default)
    {
        // Open a pooled connection. await using disposes each resource when the method exits, even on error.
        await using var connection = await source.OpenConnectionAsync(ct);
        await using var command = connection.CreateCommand();

        // Select only the needed columns and have MySQL sort the rows by amenity name.
        command.CommandText = "SELECT Id, Name FROM Amenity ORDER BY Name";

        // Execute the SQL and obtain a reader that advances through the result rows.
        await using var reader = await command.ExecuteReaderAsync(ct);
        var result = new List<Amenity>();

        // Each successful ReadAsync moves to the next row; false means there are no more rows.
        while (await reader.ReadAsync(ct))
        {
            // Convert column 0 from stored GUID text into Guid, then read column 1 as the name.
            // This creates models, not HTTP response DTOs; the calling layer would still need to map them.
            result.Add(new Amenity { Id = Guid.Parse(reader.GetString(0)), Name = reader.GetString(1) });
        }

        // Return the materialized list after reading all rows.
        return result;
    }
}
