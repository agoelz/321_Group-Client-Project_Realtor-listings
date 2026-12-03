using System.ComponentModel.DataAnnotations;
using System.Text.Json;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace API.Controllers;

public sealed record AddressSuggestion(string Label, string StreetAddress, string City, string State, string ZipCode, decimal? Latitude, decimal? Longitude, string? PropertyTimeZone);

public sealed record CitySuggestion(string Label, string City, string State);

[Authorize, Route("api/locations"), EnableRateLimiting("addresses")]
public sealed class LocationsController(IHttpClientFactory clients, IConfiguration configuration) : ApiControllerBase
{
    [AllowAnonymous, HttpGet("cities")]
    public async Task<ActionResult<IReadOnlyList<CitySuggestion>>> Cities(
        [FromQuery, Required, StringLength(100, MinimumLength = 3)] string text, CancellationToken ct)
    {
        Rules.Require(text.Trim().Length >= 3, 400, "Enter at least three characters for city suggestions.");
        var key = configuration["Geoapify:ApiKey"];
        if (string.IsNullOrWhiteSpace(key)) throw new ApiException(503, "City suggestions are not configured. Enter a city manually.");
        var url = "https://api.geoapify.com/v1/geocode/autocomplete?type=city&format=json&limit=5&filter=countrycode:us&text="
            + Uri.EscapeDataString(text.Trim()) + "&apiKey=" + Uri.EscapeDataString(key);
        try
        {
            using var response = await clients.CreateClient("Geoapify").GetAsync(url, ct);
            if (!response.IsSuccessStatusCode) throw new ApiException(503, "City suggestions are temporarily unavailable. Enter a city manually.");
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            return ParseCities(json.RootElement);
        }
        catch (Exception e) when (e is HttpRequestException or JsonException or KeyNotFoundException or InvalidOperationException
            || e is OperationCanceledException && !ct.IsCancellationRequested)
        { throw new ApiException(503, "City suggestions are temporarily unavailable. Enter a city manually."); }
    }

    internal static List<CitySuggestion> ParseCities(JsonElement root)
    {
        var suggestions = new List<CitySuggestion>();
        foreach (var place in root.GetProperty("results").EnumerateArray())
        {
            string Value(string name) => place.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString()! : "";
            var city = Value("city");
            var state = Value("state_code") is { Length: > 0 } code ? code : Value("state");
            if (string.IsNullOrWhiteSpace(city) || string.IsNullOrWhiteSpace(state)) continue;
            if (suggestions.Any(s => s.City.Equals(city, StringComparison.OrdinalIgnoreCase) && s.State.Equals(state, StringComparison.OrdinalIgnoreCase))) continue;
            suggestions.Add(new($"{city}, {state}", city, state));
            if (suggestions.Count == 5) break;
        }
        return suggestions;
    }

    [HttpGet("autocomplete")]
    public async Task<ActionResult<IReadOnlyList<AddressSuggestion>>> Autocomplete(
        [FromQuery, Required, StringLength(300, MinimumLength = 3)] string text, CancellationToken ct)
    {
        var key = configuration["Geoapify:ApiKey"];
        if (string.IsNullOrWhiteSpace(key)) throw new ApiException(503, "Address suggestions are not configured. Enter the address manually.");
        var url = "https://api.geoapify.com/v1/geocode/autocomplete?format=json&limit=5&filter=countrycode:us&text="
            + Uri.EscapeDataString(text.Trim()) + "&apiKey=" + Uri.EscapeDataString(key);
        try
        {
            using var response = await clients.CreateClient("Geoapify").GetAsync(url, ct);
            if (!response.IsSuccessStatusCode) throw new ApiException(503, "Address suggestions are temporarily unavailable. Enter the address manually.");
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(ct));
            var suggestions = new List<AddressSuggestion>();
            foreach (var place in json.RootElement.GetProperty("results").EnumerateArray())
            {
                string Value(string name) => place.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString()! : "";
                decimal? Coordinate(string name, decimal limit) => place.TryGetProperty(name, out var coordinate)
                    && coordinate.ValueKind == JsonValueKind.Number && coordinate.TryGetDecimal(out var number)
                    && number >= -limit && number <= limit ? number : null;
                var timeZone = place.TryGetProperty("timezone", out var zone) && zone.ValueKind == JsonValueKind.Object
                    && zone.TryGetProperty("name", out var zoneName) && zoneName.ValueKind == JsonValueKind.String
                    ? zoneName.GetString() : null;
                var street = string.Join(" ", new[] { Value("housenumber"), Value("street") }.Where(s => s.Length > 0));
                if (street.Length == 0) continue;
                suggestions.Add(new(Value("formatted"), street, Value("city"), Value("state_code") is { Length: > 0 } code ? code : Value("state"), Value("postcode"), Coordinate("lat", 90), Coordinate("lon", 180), timeZone));
            }
            return suggestions;
        }
        catch (Exception e) when (e is HttpRequestException or JsonException or KeyNotFoundException || e is OperationCanceledException && !ct.IsCancellationRequested)
        { throw new ApiException(503, "Address suggestions are temporarily unavailable. Enter the address manually."); }
    }
}
