// Rental routes delegate listing/calendar work to RentalService, bookings to BookingService,
// and reviews to CommunityService. Controllers select HTTP results; services do the business work.
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

// Shared rental route prefix. Literal paths such as mine are separate from GUID paths.
[Route("api/rentals")]
public sealed class RentalsController(RentalService rentals, BookingService bookings, CommunityService community) : ApiControllerBase
{
    // GET /api/rentals: bind search filters/paging from the URL, then return summary DTOs.
    [HttpGet]
    public ActionResult<PageResponse<RentalSummaryResponse>> Search([FromQuery] RentalSearchRequest request) => rentals.Search(request);

    // Return the signed-in host's listings, including drafts that public search omits.
    [Authorize, HttpGet("mine")]
    public ActionResult<PageResponse<RentalDetailResponse>> Mine([FromQuery] PageRequest request) => rentals.Mine(Caller, request);

    // Return public detail fields; the service also allows an owner to view their own unpublished rental.
    [HttpGet("{id:guid}")]
    public ActionResult<RentalDetailResponse> Get(Guid id) => rentals.Get(id, OptionalCaller);

    // Create a listing from a validated request body, using the caller's host profile as its owner.
    [Authorize, HttpPost]
    public ActionResult<RentalDetailResponse> Create(RentalCreateRequest request)
    {
        // Return HTTP 201 with a Location header generated from Get and the new rental ID.
        var rental = rentals.Create(Caller, request);
        return CreatedAtAction(nameof(Get), new { id = rental.RentalId }, rental);
    }

    // Apply a partial edit; the service checks that Caller owns this rental.
    [Authorize, HttpPatch("{id:guid}")]
    public ActionResult<RentalDetailResponse> Update(Guid id, RentalUpdateRequest request) => rentals.Update(Caller, id, request);

    // Archive by making the rental a draft. Keep historical bookings; return an empty 204 response.
    [Authorize, HttpDelete("{id:guid}")]
    public IActionResult Archive(Guid id)
    {
        rentals.Archive(Caller, id);
        return NoContent();
    }

    // Return restricted operational details only after owner/eligible-guest authorization checks.
    [Authorize, HttpGet("{id:guid}/private")]
    public ActionResult<RentalPrivateResponse> Private(Guid id) => rentals.Private(Caller, id);

    // Read photo metadata for a visible rental, with query-string pagination.
    [HttpGet("{id:guid}/photos")]
    public ActionResult<PageResponse<PhotoResponse>> Photos(Guid id, [FromQuery] PageRequest request) => rentals.Photos(id, OptionalCaller, request);

    // Add an image URL/caption/order; this is metadata, not a binary file upload.
    [Authorize, HttpPost("{id:guid}/photos")]
    public ActionResult<PhotoResponse> AddPhoto(Guid id, PhotoCreateRequest request) => Created($"/api/rentals/{id}/photos", rentals.AddPhoto(Caller, id, request));

    // Delete a photo belonging to this owned rental and return 204.
    [Authorize, HttpDelete("{id:guid}/photos/{photoId:guid}")]
    public IActionResult DeletePhoto(Guid id, Guid photoId)
    {
        rentals.DeletePhoto(Caller, id, photoId);
        return NoContent();
    }

    // Bind start/end dates from the query string and calculate each day's availability.
    [HttpGet("{id:guid}/availability")]
    public ActionResult<IReadOnlyList<AvailabilityResponse>> Availability(Guid id, [FromQuery] AvailabilityQuery request) => Ok(rentals.Availability(id, OptionalCaller, request));

    // Bind the date from the route and block/unblock details from JSON; only the owner may change them.
    [Authorize, HttpPut("{id:guid}/availability/{date}")]
    public ActionResult<AvailabilityResponse> Availability(Guid id, DateOnly date, AvailabilityUpdateRequest request) => rentals.SetAvailability(Caller, id, date, request);

    // Return this rental's bookings to its owner.
    [Authorize, HttpGet("{id:guid}/bookings")]
    public ActionResult<PageResponse<BookingResponse>> Bookings(Guid id, [FromQuery] PageRequest request) => bookings.ForRental(Caller, id, request);

    // Return visible reviews for a rental the caller may view.
    [HttpGet("{id:guid}/reviews")]
    public ActionResult<PageResponse<ReviewResponse>> Reviews(Guid id, [FromQuery] PageRequest request) => community.Reviews(id, OptionalCaller, request);
}

// A second controller in this file exposes the catalog at /api/amenities.
[Route("api/amenities")]
public sealed class AmenitiesController(RentalService rentals) : ApiControllerBase
{
    // The current catalog comes from RentalService and the in-memory store, not AmenityRepository.
    [HttpGet]
    public ActionResult<PageResponse<AmenityResponse>> Get([FromQuery] PageRequest request) => rentals.Amenities(request);
}
