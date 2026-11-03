// Translate service-layer failures into consistent HTTP ProblemDetails responses.
using Microsoft.AspNetCore.Diagnostics;
using Microsoft.AspNetCore.Mvc;

namespace API.Services;

// Services throw this exception to attach an HTTP status (400/403/404/409, etc.) to an explanation.
public sealed class ApiException(int statusCode, string message) : Exception(message)
{
    public int StatusCode { get; } = statusCode;
}

// Program.cs registers this handler and enables it with UseExceptionHandler().
public sealed class ApiExceptionHandler(IProblemDetailsService problems) : IExceptionHandler
{
    public async ValueTask<bool> TryHandleAsync(HttpContext context, Exception exception, CancellationToken cancellationToken)
    {
        // Known business errors keep their status; unexpected exceptions become HTTP 500.
        var status = exception is ApiException api ? api.StatusCode : 500;

        // Set the real HTTP status as well as the status property in the JSON body.
        context.Response.StatusCode = status;

        await problems.WriteAsync(new ProblemDetailsContext
        {
            HttpContext = context,
            ProblemDetails = new ProblemDetails
            {
                Status = status,
                // Unexpected exception details stay on the server.
                Title = status == 500 ? "An unexpected server error occurred." : exception.Message
            }
        });

        return true;
    }
}
