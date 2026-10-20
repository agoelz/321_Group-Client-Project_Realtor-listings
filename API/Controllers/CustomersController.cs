using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

[Authorize, Route("api/customers/me")]
public sealed class CustomersController(AccountService accounts, CommunityService community) : ApiControllerBase
{
    [HttpGet] public ActionResult<CustomerResponse> Me() => accounts.Me(Caller);
    [HttpPatch] public ActionResult<CustomerResponse> Update(CustomerUpdateRequest request) => accounts.Update(Caller, request);
    [HttpGet("favorites")] public ActionResult<PageResponse<FavoriteResponse>> Favorites([FromQuery] PageRequest q) => community.Favorites(Caller, q);
    [HttpPost("favorites")] public ActionResult<FavoriteResponse> AddFavorite(FavoriteCreateRequest request) => Created("/api/customers/me/favorites", community.AddFavorite(Caller, request));
    [HttpDelete("favorites/{rentalId:guid}")] public IActionResult DeleteFavorite(Guid rentalId) { community.DeleteFavorite(Caller, rentalId); return NoContent(); }
    [HttpGet("notifications")] public ActionResult<PageResponse<NotificationResponse>> Notifications([FromQuery] PageRequest q) => community.Notifications(Caller, q);
}
