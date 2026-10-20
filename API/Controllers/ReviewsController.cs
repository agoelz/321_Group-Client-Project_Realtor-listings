using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

[Route("api/reviews")]
public sealed class ReviewsController(CommunityService community) : ApiControllerBase
{
    [HttpGet("{id:guid}")] public ActionResult<ReviewResponse> Get(Guid id) => community.GetReview(id, OptionalCaller);
    [Authorize, HttpPatch("{id:guid}")] public ActionResult<ReviewResponse> Update(Guid id, ReviewUpdateRequest request) => community.UpdateReview(Caller, id, request);
    [Authorize, HttpPut("{id:guid}/host-response")] public ActionResult<ReviewResponse> Respond(Guid id, HostResponseRequest request) => community.HostResponse(Caller, id, request);
}
