// Registration and login entry points. Login returns a protected bearer token used by later requests.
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

// Use /api/auth as the route prefix; the auth limiter configured in Program.cs covers both actions.
[Route("api/auth")]
[EnableRateLimiting("auth")]
public sealed class AuthController(AccountService accounts, IOptionsMonitor<BearerTokenOptions> options, TimeProvider clock) : ApiControllerBase
{
    // Bind and validate CustomerRegistrationRequest, create the account, and return HTTP 201.
    [HttpPost("register")]
    public ActionResult<CustomerResponse> Register(CustomerRegistrationRequest request) => Created("/api/customers/me", accounts.Register(request));

    // Validate credentials, then issue a token containing the authenticated customer ID.
    [HttpPost("login")]
    public ActionResult<LoginResponse> Login(LoginRequest request)
    {
        // AccountService checks the email/password and returns the matching customer ID, or throws 401.
        var id = accounts.Login(request);
        var scheme = BearerTokenDefaults.AuthenticationScheme;
        var settings = options.Get(scheme);

        // Put the ID in a NameIdentifier claim; ApiControllerBase.Caller reads this same claim later.
        var principal = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, id.ToString())], scheme));

        // Record token expiration using the injected clock and configured bearer lifetime.
        var properties = new AuthenticationProperties
        {
            ExpiresUtc = clock.GetUtcNow().Add(settings.BearerTokenExpiration)
        };

        // Protect the authentication ticket with ASP.NET Core's token protector. This is an opaque token,
        // not a custom JWT or a password hash.
        var token = settings.BearerTokenProtector.Protect(new AuthenticationTicket(principal, properties, scheme));

        // The browser receives token type, access token, and lifetime in seconds, and stores its session.
        return new LoginResponse("Bearer", token, (int)settings.BearerTokenExpiration.TotalSeconds);
    }
}
