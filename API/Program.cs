using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using API.Data;
using API.Models;
using API.Services;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

var builder = WebApplication.CreateBuilder(args);

// Add services to the container.

builder.Services.AddCors(options =>
{
    options.AddPolicy("OpenCorsPolicy", policy =>
    {
        policy.AllowAnyOrigin()
        .AllowAnyMethod()
        .AllowAnyHeader();
        
    });
});

builder.Services.AddControllers().AddJsonOptions(options =>
{
    options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false));
    options.JsonSerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
});
// Storage: MySQL when a RentalDb connection string is configured, otherwise the in-memory store
// (so the API and tests still run with no database installed).
var connectionString = builder.Configuration.GetConnectionString("RentalDb");
var useMySql = !string.IsNullOrWhiteSpace(connectionString);
if (useMySql)
{
    builder.Services.AddDbContext<AppDbContext>(options => AppDbContext.Configure(options, connectionString!));
    builder.Services.AddScoped<IAppDataStore, EfAppDataStore>();
}
else
{
    builder.Services.AddSingleton<IAppDataStore, InMemoryAppDataStore>();
}
builder.Services.AddSingleton<TimeProvider>(TimeProvider.System);
builder.Services.AddScoped<IPasswordHasher<Customer>, PasswordHasher<Customer>>();
builder.Services.AddScoped<AccountService>();
builder.Services.AddScoped<RentalService>();
builder.Services.AddSingleton<LocalPhotoStorage>();
builder.Services.AddSingleton<IRentalAiProvider, RentalAiProvider>();
builder.Services.AddScoped<RentalAiSearch>();
builder.Services.AddHostedService<RentalIndexWorker>();
// Geoapify uses a query-string key; suppress HTTP-client URI logging for this client.
builder.Services.AddHttpClient("Geoapify", client => client.Timeout = TimeSpan.FromSeconds(8)).RemoveAllLoggers();
builder.Services.AddScoped<BookingService>();
builder.Services.AddScoped<CommunityService>();
if (useMySql)
{
    // Token-signing keys live in MySQL, so logins survive restarts and work across instances.
    builder.Services.AddDataProtection().SetApplicationName("RentalBookingApi").PersistKeysToDbContext<AppDbContext>();
}
else
{
    builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
    builder.Services.Configure<KeyManagementOptions>(options => options.XmlRepository = new MemoryKeyRepository());
}
builder.Services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme)
    .AddBearerToken(options => options.BearerTokenExpiration = TimeSpan.FromHours(1));
builder.Services.AddAuthorization();
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy("ai-search", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 6, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("addresses", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 60, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
    options.AddPolicy("auth", context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});
// Learn more about configuring OpenAPI at https://aka.ms/aspnet/openapi
builder.Services.AddOpenApi();

var app = builder.Build();
app.Logger.LogInformation("Data store: {Store}", useMySql ? "MySQL" : "in-memory (data is lost on restart)");
if (useMySql && app.Configuration.GetValue("Database:ApplyMigrationsOnStartup", false))
{
    using var scope = app.Services.CreateScope();
    scope.ServiceProvider.GetRequiredService<AppDbContext>().Database.Migrate();
}
app.UseExceptionHandler();
app.UseStatusCodePages();

// Configure the HTTP request pipeline.
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
}

app.UseHttpsRedirection();
app.UseCors("OpenCorsPolicy");
app.UseRateLimiter();
app.UseAuthentication();
app.UseAuthorization();

app.MapControllers();

app.Run();
