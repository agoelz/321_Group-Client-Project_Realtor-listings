// Host profile endpoints. AccountService retrieves or changes data and returns DTOs.
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

// Controller route prefix. Method attributes below add the remaining URL segment and HTTP verb.
[Route("api/hosts")]
public sealed class HostsController(AccountService accounts) : ApiControllerBase
{
    // GET /api/hosts/{id}: bind a GUID from the URL and return the public host profile (200).
    [HttpGet("{id:guid}")]
    public ActionResult<HostResponse> Get(Guid id) => accounts.GetHost(id);

    // GET /api/hosts/me: require a login and return the caller's own host profile with contact details.
    [Authorize, HttpGet("me")]
    public ActionResult<HostPrivateResponse> Me() => accounts.MyHost(Caller);

    // POST /api/hosts: bind/validate JSON as HostCreateRequest, then create a profile for Caller.
    [Authorize, HttpPost]
    public ActionResult<HostPrivateResponse> Create(HostCreateRequest request)
    {
        // Created(...) returns HTTP 201, a Location header pointing to the host, and the response DTO as JSON.
        var host = accounts.CreateHost(Caller, request);
        return Created($"/api/hosts/{host.HostId}", host);
    }

    // PATCH /api/hosts/{id}: bind the URL ID and partial JSON edit; the service verifies ownership.
    [Authorize, HttpPatch("{id:guid}")]
    public ActionResult<HostPrivateResponse> Update(Guid id, HostUpdateRequest request) => accounts.UpdateHost(Caller, id, request);
}
