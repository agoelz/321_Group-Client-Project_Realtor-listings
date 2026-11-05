// Review routes use CommunityService for visibility, ownership, and response mapping.
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

// Shared URL prefix; only the mutation actions below require authentication.
[Route("api/reviews")]
public sealed class ReviewsController(CommunityService community) : ApiControllerBase
{
    // Read a visible review; OptionalCaller lets the service recognize a signed-in rental owner.
    [HttpGet("{id:guid}")]
    public ActionResult<ReviewResponse> Get(Guid id) => community.GetReview(id, OptionalCaller);

    // Only the review's author may change its written comments.
    [Authorize, HttpPatch("{id:guid}")]
    public ActionResult<ReviewResponse> Update(Guid id, ReviewUpdateRequest request) => community.UpdateReview(Caller, id, request);

    // Only the rental's owner may write or replace the host response.
    [Authorize, HttpPut("{id:guid}/host-response")]
    public ActionResult<ReviewResponse> Respond(Guid id, HostResponseRequest request) => community.HostResponse(Caller, id, request);
}
