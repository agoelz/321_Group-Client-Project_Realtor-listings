using System.Security.Claims;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.BearerToken;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace API.Controllers;

[Route("api/auth")]
[EnableRateLimiting("auth")]
public sealed class AuthController(AccountService accounts, IOptionsMonitor<BearerTokenOptions> options, TimeProvider clock) : ApiControllerBase
{
    [HttpPost("register")]
    public ActionResult<CustomerResponse> Register(CustomerRegistrationRequest request) =>
        Created("/api/customers/me", accounts.Register(request));

    [HttpPost("login")]
    public ActionResult<LoginResponse> Login(LoginRequest request)
    {
        var id = accounts.Login(request);
        var scheme = BearerTokenDefaults.AuthenticationScheme;
        var settings = options.Get(scheme);
        var principal = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], scheme));
        var properties = new AuthenticationProperties { ExpiresUtc = clock.GetUtcNow().Add(settings.BearerTokenExpiration) };
        var token = settings.BearerTokenProtector.Protect(new AuthenticationTicket(principal, properties, scheme));
        return new LoginResponse("Bearer", token, (int)settings.BearerTokenExpiration.TotalSeconds);
    }
}
