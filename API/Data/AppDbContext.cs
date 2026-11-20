using API.Models;
using Microsoft.AspNetCore.DataProtection.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage.ValueConversion;

namespace API.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options), IDataProtectionKeyContext
{
    // Fixed IDs so the seeded amenities are identical in every database.
    public static readonly (Guid Id, string Name)[] SeedAmenities =
    [
        (new("6a1f0d4e-0001-4c2e-9a51-3d6b7f1e0001"), "Wi-Fi"),
        (new("6a1f0d4e-0002-4c2e-9a51-3d6b7f1e0002"), "Linens"),
        (new("6a1f0d4e-0003-4c2e-9a51-3d6b7f1e0003"), "AC"),
        (new("6a1f0d4e-0004-4c2e-9a51-3d6b7f1e0004"), "Washer"),
        (new("6a1f0d4e-0005-4c2e-9a51-3d6b7f1e0005"), "Dryer"),
    ];

    // Shared by Program.cs and the design-time factory.
    public static DbContextOptionsBuilder Configure(DbContextOptionsBuilder options, string connectionString) =>
        options.UseMySQL(connectionString);

    public DbSet<Customer> Customers => Set<Customer>();
    public DbSet<Host> Hosts => Set<Host>();
    public DbSet<Rental> Rentals => Set<Rental>();
    public DbSet<RentalSearchIndex> RentalSearchIndexes => Set<RentalSearchIndex>();
    public DbSet<Amenity> Amenities => Set<Amenity>();
    public DbSet<RentalAmenity> RentalAmenities => Set<RentalAmenity>();
    public DbSet<RentalSeasonalRate> RentalSeasonalRates => Set<RentalSeasonalRate>();
    public DbSet<Booking> Bookings => Set<Booking>();
    public DbSet<Payment> Payments => Set<Payment>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<RentalPhoto> RentalPhotos => Set<RentalPhoto>();
    public DbSet<RentalDateBlock> RentalDateBlocks => Set<RentalDateBlock>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<Favorite> Favorites => Set<Favorite>();
    public DbSet<DataProtectionKey> DataProtectionKeys => Set<DataProtectionKey>();

    protected override void ConfigureConventions(ModelConfigurationBuilder c)
    {
        c.Properties<decimal>().HavePrecision(18, 2);
        // Instants are stored as UTC DATETIME(6) values.
        c.Properties<DateTimeOffset>().HaveConversion<UtcDateTimeOffsetConverter>().HaveColumnType("datetime(6)");
        // Oracle's provider returns DATE/TIME as DateTime/TimeSpan and can't cast them to DateOnly/TimeOnly itself.
        c.Properties<DateOnly>().HaveConversion<DateOnlyConverter>().HaveColumnType("date");
        c.Properties<TimeOnly>().HaveConversion<TimeOnlyConverter>().HaveColumnType("time");
        c.Properties<AccountStatus>().HaveConversion<string>().HaveMaxLength(32);
        c.Properties<PropertyStatus>().HaveConversion<string>().HaveMaxLength(32);
        c.Properties<BookingStatus>().HaveConversion<string>().HaveMaxLength(32);
        c.Properties<PaymentStatus>().HaveConversion<string>().HaveMaxLength(32);
        c.Properties<PetPolicy>().HaveConversion<string>().HaveMaxLength(32);
        c.Properties<CancellationPolicy>().HaveConversion<string>().HaveMaxLength(32);
    }

    protected override void OnModelCreating(ModelBuilder m)
    {
        // Historical records must never disappear through cascades, so every relationship is Restrict.
        const DeleteBehavior keep = DeleteBehavior.Restrict;
        m.Entity<RentalSearchIndex>(e =>
        {
            e.Property(x => x.SourceHash).HasMaxLength(64);
            e.Property(x => x.Model).HasMaxLength(100);
            e.Property(x => x.VectorJson).HasColumnType("longtext");
            e.HasOne<Rental>().WithOne().HasForeignKey<RentalSearchIndex>(x => x.Id).OnDelete(keep);
        });

        m.Entity<Customer>(e =>
        {
            e.Property(x => x.Email).HasMaxLength(254);
            e.HasIndex(x => x.Email).IsUnique();
        });

        m.Entity<Host>(e =>
        {
            e.Property(x => x.Email).HasMaxLength(254);
            e.HasIndex(x => x.Email).IsUnique();
            e.HasIndex(x => x.CustomerId).IsUnique();
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(keep);
        });

        m.Entity<Rental>(e =>
        {
            e.Property(x => x.Latitude).HasPrecision(9, 6);
            e.Property(x => x.Longitude).HasPrecision(9, 6);
            e.Property(x => x.NumberOfBathrooms).HasPrecision(5, 2);
            e.Property(x => x.LocalTaxRate).HasPrecision(9, 6);
            e.HasIndex(x => x.City);
            e.HasOne<Host>().WithMany().HasForeignKey(x => x.HostId).OnDelete(keep);
        });

        m.Entity<Amenity>(e =>
        {
            e.Property(x => x.Name).HasMaxLength(100);
            e.HasIndex(x => x.Name).IsUnique();
            e.HasData(SeedAmenities.Select(x => new Amenity { Id = x.Id, Name = x.Name }));
        });

        m.Entity<RentalAmenity>(e =>
        {
            e.HasIndex(x => new { x.RentalId, x.AmenityId }).IsUnique();
            e.HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);
            e.HasOne<Amenity>().WithMany().HasForeignKey(x => x.AmenityId).OnDelete(keep);
        });

        m.Entity<RentalSeasonalRate>()
            .HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);

        m.Entity<Booking>(e =>
        {
            e.HasIndex(x => new { x.RentalId, x.CheckInDate, x.CheckOutDate });
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(keep);
            e.HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);
        });

        m.Entity<Payment>(e =>
        {
            e.Property(x => x.Currency).HasMaxLength(3).IsFixedLength();
            e.Property(x => x.InvoiceReceiptNumber).HasMaxLength(64);
            e.HasIndex(x => x.InvoiceReceiptNumber).IsUnique();
            e.Property(x => x.PaymentProviderTransactionId).HasMaxLength(128);
            e.HasIndex(x => x.PaymentProviderTransactionId).IsUnique();
            e.HasOne<Booking>().WithMany().HasForeignKey(x => x.BookingId).OnDelete(keep);
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(keep);
        });

        m.Entity<Review>(e =>
        {
            e.HasIndex(x => x.BookingId).IsUnique();
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(keep);
            e.HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);
            e.HasOne<Booking>().WithMany().HasForeignKey(x => x.BookingId).OnDelete(keep);
        });

        m.Entity<RentalPhoto>()
            .HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);

        m.Entity<RentalDateBlock>(e =>
        {
            e.HasIndex(x => new { x.RentalId, x.Date }).IsUnique();
            e.HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);
        });

        m.Entity<Notification>(e =>
        {
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(keep);
            e.HasOne<Booking>().WithMany().HasForeignKey(x => x.BookingId).OnDelete(keep);
        });

        m.Entity<Favorite>(e =>
        {
            e.HasIndex(x => new { x.CustomerId, x.RentalId }).IsUnique();
            e.HasOne<Customer>().WithMany().HasForeignKey(x => x.CustomerId).OnDelete(keep);
            e.HasOne<Rental>().WithMany().HasForeignKey(x => x.RentalId).OnDelete(keep);
        });
    }

    private sealed class UtcDateTimeOffsetConverter() : ValueConverter<DateTimeOffset, DateTime>(
        v => v.UtcDateTime,
        v => new DateTimeOffset(DateTime.SpecifyKind(v, DateTimeKind.Utc)));
    private sealed class DateOnlyConverter() : ValueConverter<DateOnly, DateTime>(
        v => v.ToDateTime(TimeOnly.MinValue), v => DateOnly.FromDateTime(v));
    private sealed class TimeOnlyConverter() : ValueConverter<TimeOnly, TimeSpan>(
        v => v.ToTimeSpan(), v => TimeOnly.FromTimeSpan(v));
}
