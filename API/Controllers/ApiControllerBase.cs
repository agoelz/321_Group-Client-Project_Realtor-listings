using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

[ApiController]
public abstract class ApiControllerBase : ControllerBase
{
    protected Guid Caller => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);
    protected Guid? OptionalCaller => User.Identity?.IsAuthenticated == true ? Caller : null;
}
