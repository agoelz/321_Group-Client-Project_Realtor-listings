// Booking endpoints delegate reservation/payment rules to BookingService and reviews to CommunityService.
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

// All booking actions require a valid bearer token; the shared prefix is /api/bookings.
[Authorize, Route("api/bookings")]
public sealed class BookingsController(BookingService bookings, CommunityService community) : ApiControllerBase
{
    // GET /mine returns a page of the caller's bookings; PageRequest comes from the query string.
    [HttpGet("mine")]
    public ActionResult<PageResponse<BookingResponse>> Mine([FromQuery] PageRequest request) => bookings.Mine(Caller, request);

    // GET /{id} returns a booking only to its customer or the rental owner (checked by the service).
    [HttpGet("{id:guid}")]
    public ActionResult<BookingResponse> Get(Guid id) => bookings.Get(Caller, id);

    // POST JSON is bound to BookingCreateRequest. The server supplies customer identity and calculates price.
    [HttpPost]
    public ActionResult<BookingResponse> Create(BookingCreateRequest request)
    {
        var booking = bookings.Create(Caller, request);
        return CreatedAtAction(nameof(Get), new { id = booking.BookingId }, booking);
    }

    // Submit a cancellation reason; service checks the date/status and records any simulated refund.
    [HttpPost("{id:guid}/cancel")]
    public ActionResult<BookingResponse> Cancel(Guid id, CancellationRequest request) => bookings.Cancel(Caller, id, request);

    // Request a host lifecycle action such as Confirm or CheckIn; service checks ownership and eligibility.
    [HttpPost("{id:guid}/transitions")]
    public ActionResult<BookingResponse> Transition(Guid id, BookingTransitionRequest request) => bookings.Transition(Caller, id, request);

    // Return paged payment history to an authorized participant in the booking.
    [HttpGet("{id:guid}/payments")]
    public ActionResult<PageResponse<PaymentResponse>> Payments(Guid id, [FromQuery] PageRequest request) => bookings.Payments(Caller, id, request);

    // Record a simulated payment attempt for the server-calculated outstanding amount (201).
    [HttpPost("{id:guid}/payments")]
    public ActionResult<PaymentResponse> Pay(Guid id, PaymentCreateRequest request) => Created($"/api/bookings/{id}/payments", bookings.Pay(Caller, id, request));

    // Create a review tied to this booking; service checks customer ownership and completed-stay status.
    [HttpPost("{id:guid}/review")]
    public ActionResult<ReviewResponse> Review(Guid id, ReviewCreateRequest request)
    {
        // Return the created review DTO and its resource URL.
        var review = community.Review(Caller, id, request);
        return Created($"/api/reviews/{review.ReviewId}", review);
    }
}
