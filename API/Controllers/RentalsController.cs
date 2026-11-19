using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

[Route("api/rentals")]
public sealed class RentalsController(RentalService rentals, BookingService bookings, CommunityService community, LocalPhotoStorage photos) : ApiControllerBase
{
    [HttpGet] public ActionResult<PageResponse<RentalSummaryResponse>> Search([FromQuery] RentalSearchRequest q) => rentals.Search(q);
    [Authorize, HttpGet("mine")] public ActionResult<PageResponse<RentalDetailResponse>> Mine([FromQuery] PageRequest q) => rentals.Mine(Caller, q);
    [HttpGet("{id:guid}")] public ActionResult<RentalDetailResponse> Get(Guid id) => rentals.Get(id, OptionalCaller);
    [Authorize, HttpPost] public ActionResult<RentalDetailResponse> Create(RentalCreateRequest request)
    {
        var rental = rentals.Create(Caller, request); return CreatedAtAction(nameof(Get), new { id = rental.RentalId }, rental);
    }
    [Authorize, HttpPatch("{id:guid}")] public ActionResult<RentalDetailResponse> Update(Guid id, RentalUpdateRequest request) => rentals.Update(Caller, id, request);
    [Authorize, HttpDelete("{id:guid}")] public IActionResult Archive(Guid id) { rentals.Archive(Caller, id); return NoContent(); }
    [Authorize, HttpGet("{id:guid}/private")] public ActionResult<RentalPrivateResponse> Private(Guid id) => rentals.Private(Caller, id);
    [HttpGet("{id:guid}/photos")] public ActionResult<PageResponse<PhotoResponse>> Photos(Guid id, [FromQuery] PageRequest q) => rentals.Photos(id, OptionalCaller, q);
    [Authorize, HttpPost("{id:guid}/photos")] public ActionResult<PhotoResponse> AddPhoto(Guid id, PhotoCreateRequest request) => Created($"/api/rentals/{id}/photos", rentals.AddPhoto(Caller, id, request));
    [Authorize, HttpDelete("{id:guid}/photos/{photoId:guid}")] public IActionResult DeletePhoto(Guid id, Guid photoId) { photos.Delete(rentals.DeletePhoto(Caller, id, photoId)); return NoContent(); }
    [HttpGet("{id:guid}/availability")] public ActionResult<IReadOnlyList<AvailabilityResponse>> Availability(Guid id, [FromQuery] AvailabilityQuery q) => Ok(rentals.Availability(id, OptionalCaller, q));
    [Authorize, HttpPut("{id:guid}/availability/{date}")] public ActionResult<AvailabilityResponse> Availability(Guid id, DateOnly date, AvailabilityUpdateRequest request) => rentals.SetAvailability(Caller, id, date, request);
    [Authorize, HttpGet("{id:guid}/bookings")] public ActionResult<PageResponse<BookingResponse>> Bookings(Guid id, [FromQuery] PageRequest q) => bookings.ForRental(Caller, id, q);
    [HttpGet("{id:guid}/reviews")] public ActionResult<PageResponse<ReviewResponse>> Reviews(Guid id, [FromQuery] PageRequest q) => community.Reviews(id, OptionalCaller, q);
}

[Route("api/amenities")]
public sealed class AmenitiesController(RentalService rentals) : ApiControllerBase
{
    [HttpGet] public ActionResult<PageResponse<AmenityResponse>> Get([FromQuery] PageRequest q) => rentals.Amenities(q);
}
