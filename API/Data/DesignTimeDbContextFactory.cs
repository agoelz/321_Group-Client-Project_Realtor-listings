using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Design;

namespace API.Data;

// Used only by `dotnet ef` commands. Adding a migration needs no running server; applying one
// (`dotnet ef database update`) uses the RentalDb connection string from user-secrets or the
// ConnectionStrings__RentalDb environment variable.
public sealed class DesignTimeDbContextFactory : IDesignTimeDbContextFactory<AppDbContext>
{
    public AppDbContext CreateDbContext(string[] args)
    {
        var config = new ConfigurationBuilder()
            .AddJsonFile("appsettings.json", optional: true)
            .AddJsonFile("appsettings.Development.json", optional: true)
            .AddUserSecrets<DesignTimeDbContextFactory>(optional: true)
            .AddEnvironmentVariables()
            .Build();
        var connection = config.GetConnectionString("RentalDb")
            ?? "server=localhost;port=3306;database=rental_booking;user=root;password=";
        var options = new DbContextOptionsBuilder<AppDbContext>();
        AppDbContext.Configure(options, connection);
        return new AppDbContext(options.Options);
    }
}
