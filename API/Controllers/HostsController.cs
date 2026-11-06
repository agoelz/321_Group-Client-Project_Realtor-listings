using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

[Route("api/hosts")]
public sealed class HostsController(AccountService accounts) : ApiControllerBase
{
    [HttpGet("{id:guid}")] public ActionResult<HostResponse> Get(Guid id) => accounts.GetHost(id);
    [Authorize, HttpGet("me")] public ActionResult<HostPrivateResponse> Me() => accounts.MyHost(Caller);
    [Authorize, HttpPost] public ActionResult<HostPrivateResponse> Create(HostCreateRequest request)
    {
        var host = accounts.CreateHost(Caller, request); return Created($"/api/hosts/{host.HostId}", host);
    }
    [Authorize, HttpPatch("{id:guid}")] public ActionResult<HostPrivateResponse> Update(Guid id, HostUpdateRequest request) => accounts.UpdateHost(Caller, id, request);
}
