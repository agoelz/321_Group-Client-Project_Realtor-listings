// Private customer endpoints. Every action uses the customer ID from authentication.
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

// Apply authentication to every action and use /api/customers/me as the shared route prefix.
[Authorize, Route("api/customers/me")]
public sealed class CustomersController(AccountService accounts, CommunityService community) : ApiControllerBase
{
    // GET the caller's safe profile DTO, including booking/spending totals.
    [HttpGet]
    public ActionResult<CustomerResponse> Me() => accounts.Me(Caller);

    // PATCH permitted profile fields from CustomerUpdateRequest; omitted values stay unchanged.
    [HttpPatch]
    public ActionResult<CustomerResponse> Update(CustomerUpdateRequest request) => accounts.Update(Caller, request);

    // Read page/pageSize from the query string and return this customer's saved rentals.
    [HttpGet("favorites")]
    public ActionResult<PageResponse<FavoriteResponse>> Favorites([FromQuery] PageRequest request) => community.Favorites(Caller, request);

    // Save the rental identified by the request DTO and return HTTP 201.
    [HttpPost("favorites")]
    public ActionResult<FavoriteResponse> AddFavorite(FavoriteCreateRequest request) => Created("/api/customers/me/favorites", community.AddFavorite(Caller, request));

    // Remove only this customer's saved-rental link; return HTTP 204 with no response body.
    [HttpDelete("favorites/{rentalId:guid}")]
    public IActionResult DeleteFavorite(Guid rentalId)
    {
        community.DeleteFavorite(Caller, rentalId);
        return NoContent();
    }

    // Return paged in-app notification records; this action does not send email or SMS.
    [HttpGet("notifications")]
    public ActionResult<PageResponse<NotificationResponse>> Notifications([FromQuery] PageRequest request) => community.Notifications(Caller, request);
}
