using System.ComponentModel.DataAnnotations;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using API.Data;
using API.Models;
using API.DTOs.Responses;

namespace API.Services;

public sealed class AiSearchRequest
{
    [Required, StringLength(1000, MinimumLength = 3)] public string Query { get; set; } = "";
    [StringLength(100)] public string? City { get; set; }
    [StringLength(100)] public string? State { get; set; }
    public DateOnly? Start { get; set; }
    public DateOnly? End { get; set; }
    [Range(1, 100)] public int? Guests { get; set; }
    [Range(0, 1000000)] public decimal? MinPrice { get; set; }
    [Range(0, 1000000)] public decimal? MaxPrice { get; set; }
    [MaxLength(100)] public Guid[] AmenityIds { get; set; } = [];
    public bool PetsAllowed { get; set; }
}
public sealed record AiSearchHit(RentalSummaryResponse Rental, AiClaim[] Matches, AiClaim[] Caveats);
public sealed record AiFilters(string? City = null, DateOnly? Start = null, DateOnly? End = null,
    int? Guests = null, decimal? MinPrice = null, decimal? MaxPrice = null, Guid[]? AmenityIds = null, bool PetsAllowed = false, string? State = null);
public sealed record AiSearchResponse(AiSearchHit[] Items, string Notice, AiFilters AppliedFilters);


public sealed class RentalAiSearch(IAppDataStore store, IRentalAiProvider ai, TimeProvider clock)
{
    private static readonly SemaphoreSlim IndexGate = new(1);
    public static SearchDocument Document(IDataSession db, Rental r)
    {
        // Explicit public allowlist. Never serialize the full rental or host entity.
        string Clip(string text, int max = 1200) => text.Length <= max ? text : text[..max];
        var text = JsonSerializer.Serialize(new {
            r.ListingTitle, description = Clip(r.Description), r.PropertyType, r.City, r.State,
            r.MaximumGuests, r.NumberOfBeds, r.NumberOfBathrooms, r.NightlyRate, r.WeekendRate,
            r.CleaningFee, r.SecurityDeposit, r.MinimumStayNights, r.MaximumStayNights,
            petPolicy = r.PetPolicy.ToString(), r.ParkingAvailability, r.AccessibilityAccommodations,
            r.SmokingPolicy, r.QuietHours, r.EventRestrictions, houseRules = Clip(r.HouseRules),
            nearbyAttractions = Clip(r.NearbyAttractions), sleepingArrangements = Clip(r.SleepingArrangements),
            amenities = Mapping.Amenities(db, r.Id).Select(a => a.Name).OrderBy(x => x, StringComparer.Ordinal).ToArray()
        });
        // A UTF-8 byte budget bounds token count even for non-English descriptions.
        if (Encoding.UTF8.GetByteCount(text) > 7500)
        {
            var bounded = new StringBuilder(); int bytes = 0;
            foreach (var rune in text.EnumerateRunes())
            {
                if (bytes + rune.Utf8SequenceLength > 7400) break;
                bounded.Append(rune.ToString()); bytes += rune.Utf8SequenceLength;
            }
            text = bounded + "\n[Document truncated; omitted facts are unknown.]";
        }
        return new(r.Id, text, Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text))));
    }
    public async Task Refresh(CancellationToken ct)
    {
        if (!ai.Enabled || !await IndexGate.WaitAsync(0, ct)) return;
        try
        {
            var documents = store.Execute(db => {
                foreach (var old in db.All<RentalSearchIndex>().Where(x => db.Find<Rental>(x.Id)?.PropertyStatus != PropertyStatus.Active).ToArray()) db.Remove(old);
                return db.All<Rental>().Where(r => r.PropertyStatus == PropertyStatus.Active).Select(r => Document(db, r))
                    .Where(d => db.Find<RentalSearchIndex>(d.RentalId) is not { } ix || ix.SourceHash != d.Hash || ix.Model != ai.EmbeddingModel).Take(20).ToArray();
            });
            foreach (var doc in documents)
            {
                using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
                timeout.CancelAfter(TimeSpan.FromSeconds(30));
                var vector = await ai.Embed(doc.Text, timeout.Token);
                if (vector.Length == 0 || vector.Any(v => !float.IsFinite(v))) throw new InvalidOperationException("Invalid embedding.");
                store.Execute(db => {
                    var rental = db.Find<Rental>(doc.RentalId);
                    if (rental?.PropertyStatus != PropertyStatus.Active || Document(db, rental).Hash != doc.Hash) return false;
                    var old = db.Find<RentalSearchIndex>(doc.RentalId);
                    var updated = new RentalSearchIndex { Id = doc.RentalId, SourceHash = doc.Hash, Model = ai.EmbeddingModel, VectorJson = JsonSerializer.Serialize(vector), IndexedAt = clock.GetUtcNow() };
                    if (old is null) db.Add(updated); else db.Replace(old, updated);
                    return true;
                });
            }
        }
        finally { IndexGate.Release(); }
    }
    private (SearchDocument Doc, RentalSummaryResponse Rental, string Vector)[] Candidates(AiSearchRequest q) => store.Execute(db =>
        db.All<Rental>().Where(r => r.PropertyStatus == PropertyStatus.Active)
        .Where(r => string.IsNullOrWhiteSpace(q.City) || r.City.Equals(q.City.Trim(), StringComparison.OrdinalIgnoreCase))
        .Where(r => string.IsNullOrWhiteSpace(q.State) || r.State.Equals(q.State.Trim(), StringComparison.OrdinalIgnoreCase))
        .Where(r => !q.Guests.HasValue || r.MaximumGuests >= q.Guests)
        .Where(r => !q.MinPrice.HasValue || r.NightlyRate >= q.MinPrice)
        .Where(r => !q.MaxPrice.HasValue || r.NightlyRate <= q.MaxPrice)
        .Where(r => !q.PetsAllowed || r.PetPolicy == PetPolicy.Allowed)
        .Where(r => q.AmenityIds.All(id => db.All<RentalAmenity>().Any(a => a.RentalId == r.Id && a.AmenityId == id)))
        .Where(r => !q.Start.HasValue || (q.Start >= Rules.Today(r, clock) && q.End!.Value.DayNumber - q.Start.Value.DayNumber >= r.MinimumStayNights
            && q.End.Value.DayNumber - q.Start.Value.DayNumber <= r.MaximumStayNights && Rules.Available(db, r.Id, q.Start.Value, q.End.Value)))
        .Select(r => (Doc: Document(db, r), Rental: Mapping.Summary(db, r), Index: db.Find<RentalSearchIndex>(r.Id)))
        .Where(x => x.Index is not null && x.Index.Model == ai.EmbeddingModel && x.Index.SourceHash == x.Doc.Hash)
        .Select(x => (x.Doc, x.Rental, x.Index!.VectorJson)).ToArray());
    public static double Similarity(float[] a, float[] b)
    {
        if (a.Length == 0 || a.Length != b.Length) return -1;
        double dot = 0, aa = 0, bb = 0;
        for (int i = 0; i < a.Length; i++) { dot += (double)a[i] * b[i]; aa += (double)a[i] * a[i]; bb += (double)b[i] * b[i]; }
        return aa > 0 && bb > 0 && double.IsFinite(dot) ? dot / Math.Sqrt(aa * bb) : -1;
    }
    public static AiClaim[] Grounded(AiClaim[]? claims, string document) => (claims ?? [])
        .Where(c => c is not null && !string.IsNullOrWhiteSpace(c.Text) && c.Text.Length <= 300 && !string.IsNullOrWhiteSpace(c.Evidence)
            && c.Evidence.Length <= 300 && document.Contains(c.Evidence, StringComparison.Ordinal)).Take(2).ToArray();
    public static AiSearchRequest ApplyFilters(AiSearchRequest manual, AiFilters? proposed, AmenityResponse[] amenities)
    {
        if (proposed is null) return manual;
        // Validate tool output independently of the model's schema and before executing it.
        var proposal = new AiSearchRequest { Query = manual.Query, City = proposed.City, Start = proposed.Start,
            End = proposed.End, Guests = proposed.Guests, MinPrice = proposed.MinPrice, MaxPrice = proposed.MaxPrice,
            AmenityIds = proposed.AmenityIds ?? [], PetsAllowed = proposed.PetsAllowed };
        void Validate(AiSearchRequest value)
        {
            if (!Validator.TryValidateObject(value, new ValidationContext(value), null, true)
                || value.Start.HasValue != value.End.HasValue
                || (value.Start.HasValue && (value.Start == default(DateOnly) || value.End <= value.Start
                    || value.End!.Value.DayNumber - value.Start.Value.DayNumber > 365))
                || (value.MinPrice.HasValue && value.MaxPrice.HasValue && value.MinPrice > value.MaxPrice)
                || value.AmenityIds.Any(id => !amenities.Any(a => a.AmenityId == id)))
                throw new InvalidOperationException("Invalid AI search filters.");
        }
        Validate(proposal);
        var effective = new AiSearchRequest { Query = manual.Query,
            State = manual.State,
            City = string.IsNullOrWhiteSpace(manual.City) ? proposed.City?.Trim() : manual.City,
            Start = manual.Start ?? proposed.Start, End = manual.End ?? proposed.End,
            Guests = manual.Guests ?? proposed.Guests, MinPrice = manual.MinPrice ?? proposed.MinPrice,
            MaxPrice = manual.MaxPrice ?? proposed.MaxPrice,
            AmenityIds = manual.AmenityIds.Union(proposed.AmenityIds ?? []).ToArray(),
            PetsAllowed = manual.PetsAllowed || proposed.PetsAllowed };
        Validate(effective);
        return effective;
    }
    public async Task<AiSearchResponse> Search(AiSearchRequest q, CancellationToken ct)
    {
        Rules.Require(q.Start.HasValue == q.End.HasValue, 400, "Supply both stay dates.");
        if (q.Start.HasValue) Rules.DateRange(q.Start.Value, q.End!.Value);
        Rules.Require(!q.MinPrice.HasValue || !q.MaxPrice.HasValue || q.MinPrice <= q.MaxPrice, 400, "Minimum price exceeds maximum price.");
        if (!ai.Enabled) throw new ApiException(503, "AI search is not configured. Use the manual filters.");
        bool isRentalSearch;
        try { isRentalSearch = await ai.IsRentalSearch(q.Query.Trim(), ct); }
        catch (Exception) when (!ct.IsCancellationRequested) { throw new ApiException(503, "AI search is temporarily unavailable. Use the manual filters."); }
        Rules.Require(isRentalSearch, 422, "I only have information about rental listings, so I can't answer that request. Try describing the place you'd like to stay.");
        var amenities = store.Execute(db => db.All<Amenity>().Select(a => new AmenityResponse(a.Id, a.Name)).ToArray());
        try { q = ApplyFilters(q, await ai.SelectFilters(q, amenities, ct), amenities); }
        catch (Exception) when (!ct.IsCancellationRequested)
        { throw new ApiException(503, "AI could not apply search filters. Please try again or use manual search."); }
        var applied = new AiFilters(q.City, q.Start, q.End, q.Guests, q.MinPrice, q.MaxPrice, q.AmenityIds, q.PetsAllowed, q.State);
        var candidates = Candidates(q);
        if (candidates.Length == 0) return new([], "No indexed rentals match these filters yet. New or edited listings may take a minute to index; try manual search.", applied);
        float[] query;
        try { query = await ai.Embed(q.Query.Trim(), ct); }
        catch (Exception) when (!ct.IsCancellationRequested) { throw new ApiException(503, "AI search is temporarily unavailable. Use the manual filters."); }
        var top = candidates.Select(c => (Candidate: c, Score: Similarity(query, JsonSerializer.Deserialize<float[]>(c.Vector)!)))
            .Where(x => x.Score > 0).OrderByDescending(x => x.Score).ThenBy(x => x.Candidate.Doc.RentalId).Take(5).Select(x => x.Candidate).ToArray();
        AiExplanation[] explanations = [];
        try { if (top.Length > 0) explanations = await ai.Explain(q.Query, top.Select(x => x.Doc).ToArray(), ct); }
        catch (Exception) when (!ct.IsCancellationRequested) { /* Retrieval still works when explanation generation fails. */ }
        // Recheck publication, filters, availability and source hashes after the network calls.
        var current = Candidates(q).ToDictionary(x => x.Doc.RentalId);
        var hits = top.Where(x => current.TryGetValue(x.Doc.RentalId, out var now) && now.Doc.Hash == x.Doc.Hash).Select(x => {
            var matches = explanations.Where(e => e.RentalId == x.Doc.RentalId).ToArray();
            var explanation = matches.Length == 1 ? matches[0] : null;
            var good = Grounded(explanation?.Matches, x.Doc.Text);
            var caveats = Grounded(explanation?.Caveats, x.Doc.Text);
            if (good.Length == 0) good = [new("Ranked by similarity; no verified matching detail was generated.", "")];
            if (caveats.Length == 0) caveats = [new("The listing does not establish every preference in your search. Review its details before booking.", "")];
            return new AiSearchHit(current[x.Doc.RentalId].Rental, good, caveats);
        }).ToArray();
        return new(hits, "Closest indexed matches, not guaranteed fits. The displayed filters are enforced; remaining preferences are used for ranking. Base rates exclude fees. Availability is checked again when booking.", applied);
    }
}

public sealed class RentalIndexWorker(IServiceScopeFactory scopes, ILogger<RentalIndexWorker> logger) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try { using var scope = scopes.CreateScope(); await scope.ServiceProvider.GetRequiredService<RentalAiSearch>().Refresh(stoppingToken); }
            catch (OperationCanceledException) when (stoppingToken.IsCancellationRequested) { break; }
            catch { logger.LogWarning("Rental AI indexing could not finish; it will retry in one minute."); }
            await Task.Delay(TimeSpan.FromMinutes(1), stoppingToken);
        }
    }
}
