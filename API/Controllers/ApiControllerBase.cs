// Common base class for the API controllers. It provides request validation conventions
// and a single place to read the authenticated customer ID.
using System.Security.Claims;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

// Enable API model binding and automatic 400 responses for invalid request DTOs.
[ApiController]
public abstract class ApiControllerBase : ControllerBase
{
    // Use only from authorized actions: authentication puts the customer ID in this claim.
    // The ! tells the compiler the claim is expected to exist; it does not perform a runtime check.
    protected Guid Caller => Guid.Parse(User.FindFirstValue(ClaimTypes.NameIdentifier)!);

    // Public actions may have no login. Return null for anonymous visitors and the ID for signed-in users.
    protected Guid? OptionalCaller => User.Identity?.IsAuthenticated == true ? Caller : null;
}
