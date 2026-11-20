using API.Services;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace API.Controllers;

[Route("api/rentals/ai-search"), EnableRateLimiting("ai-search")]
public sealed class AiSearchController(RentalAiSearch search) : ApiControllerBase
{
    [HttpPost]
    public async Task<ActionResult<AiSearchResponse>> Search(AiSearchRequest request, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(TimeSpan.FromSeconds(45));
        try { return await search.Search(request, timeout.Token); }
        catch (OperationCanceledException) when (!ct.IsCancellationRequested)
        { throw new ApiException(503, "AI search took too long. Please try again or use manual search."); }
    }
}
