// Application entry point: register the objects controllers need, then assemble the HTTP pipeline.
using System.Text.Json.Serialization;
using System.Threading.RateLimiting;
using API.Data;
using API.Models;
using API.Services;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.DataProtection.KeyManagement;
using Microsoft.AspNetCore.Identity;
using MySqlConnector;

var builder = WebApplication.CreateBuilder(args);

// Allow this browser client to call the API from another origin, including a local HTML file.
// CORS controls browser access; it does not sign users in or check ownership.
builder.Services.AddCors(options =>
{
    options.AddPolicy("OpenCorsPolicy", policy =>
        policy.AllowAnyOrigin().AllowAnyMethod().AllowAnyHeader());
});

builder.Services.AddControllers().AddJsonOptions(options =>
{
    // Send enum names such as "Confirmed"; reject numeric enum input.
    options.JsonSerializerOptions.Converters.Add(new JsonStringEnumConverter(allowIntegerValues: false));

    // Reject JSON fields absent from the request DTO, such as a client-supplied booking total.
    options.JsonSerializerOptions.UnmappedMemberHandling = JsonUnmappedMemberHandling.Disallow;
});

// Dependency injection: any service asking for IAppDataStore gets this shared in-memory store.
// All requests use the same collections until the API process stops.
builder.Services.AddSingleton<IAppDataStore, InMemoryAppDataStore>();

// Services get their clock through TimeProvider so tests can supply a controllable clock.
builder.Services.AddSingleton<TimeProvider>(TimeProvider.System);

// Use the framework password hasher; plaintext passwords are never stored on Customer.
builder.Services.AddScoped<IPasswordHasher<Customer>, PasswordHasher<Customer>>();

builder.Services.AddScoped<AccountService>();
builder.Services.AddScoped<RentalService>();
builder.Services.AddScoped<BookingService>();
builder.Services.AddScoped<CommunityService>();

// Keep token-protection keys in memory. Restarting the API invalidates previously issued tokens.
builder.Services.AddDataProtection().UseEphemeralDataProtectionProvider();
builder.Services.Configure<KeyManagementOptions>(options => options.XmlRepository = new MemoryKeyRepository());

// Validate the protected bearer tokens issued by AuthController; each token lasts one hour.
builder.Services.AddAuthentication(BearerTokenDefaults.AuthenticationScheme).AddBearerToken(options => options.BearerTokenExpiration = TimeSpan.FromHours(1));

builder.Services.AddAuthorization();

// Use a consistent JSON error shape; ApiExceptionHandler translates service errors into HTTP codes.
builder.Services.AddProblemDetails();
builder.Services.AddExceptionHandler<ApiExceptionHandler>();

// The named "auth" policy limits registration/login requests per remote IP address.
builder.Services.AddRateLimiter(options =>
{
    options.RejectionStatusCode = StatusCodes.Status429TooManyRequests;
    options.AddPolicy(
        "auth",
        context => RateLimitPartition.GetFixedWindowLimiter(
        context.Connection.RemoteIpAddress?.ToString() ?? "unknown",
        _ => new FixedWindowRateLimiterOptions { PermitLimit = 30, Window = TimeSpan.FromMinutes(1), QueueLimit = 0 }));
});

builder.Services.AddOpenApi();

// Read the separately configured MySQL connection. Missing configuration stops startup.
// The registrations below enable AmenityRepository; they do not replace IAppDataStore above.
var connectionString = builder.Configuration.GetConnectionString("RealtorDb") ?? throw new InvalidOperationException("Missing RealtorDb connection string.");
builder.Services.AddMySqlDataSource(connectionString);
builder.Services.AddScoped<AmenityRepository>();

var app = builder.Build();

app.UseExceptionHandler();

// Fill otherwise empty HTTP error responses, including authentication/authorization failures.
app.UseStatusCodePages();

// Expose /openapi/v1.json only in the Development environment.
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
