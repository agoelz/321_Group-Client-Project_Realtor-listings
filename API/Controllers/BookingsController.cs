using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

[Authorize, Route("api/bookings")]
public sealed class BookingsController(BookingService bookings, CommunityService community) : ApiControllerBase
{
    [HttpGet("mine")] public ActionResult<PageResponse<BookingResponse>> Mine([FromQuery] PageRequest q) => bookings.Mine(Caller, q);
    [HttpGet("{id:guid}")] public ActionResult<BookingResponse> Get(Guid id) => bookings.Get(Caller, id);
    [HttpPost] public ActionResult<BookingResponse> Create(BookingCreateRequest request)
    {
        var booking = bookings.Create(Caller, request); return CreatedAtAction(nameof(Get), new { id = booking.BookingId }, booking);
    }
    [HttpPost("{id:guid}/cancel")] public ActionResult<BookingResponse> Cancel(Guid id, CancellationRequest request) => bookings.Cancel(Caller, id, request);
    [HttpPost("{id:guid}/transitions")] public ActionResult<BookingResponse> Transition(Guid id, BookingTransitionRequest request) => bookings.Transition(Caller, id, request);
    [HttpGet("{id:guid}/payments")] public ActionResult<PageResponse<PaymentResponse>> Payments(Guid id, [FromQuery] PageRequest q) => bookings.Payments(Caller, id, q);
    [HttpPost("{id:guid}/payments")] public ActionResult<PaymentResponse> Pay(Guid id, PaymentCreateRequest request) => Created($"/api/bookings/{id}/payments", bookings.Pay(Caller, id, request));
    [HttpPost("{id:guid}/review")] public ActionResult<ReviewResponse> Review(Guid id, ReviewCreateRequest request)
    {
        var review = community.Review(Caller, id, request); return Created($"/api/reviews/{review.ReviewId}", review);
    }
}
