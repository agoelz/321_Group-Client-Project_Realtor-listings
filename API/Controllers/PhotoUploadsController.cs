using System.ComponentModel.DataAnnotations;
using API.DTOs.Responses;
using API.Services;
using Microsoft.AspNetCore.Authorization;
using Microsoft.AspNetCore.Mvc;

namespace API.Controllers;

public sealed class PhotoUploadRequest
{
    [Required] public IFormFile File { get; set; } = null!;
    [StringLength(300)] public string? Caption { get; set; }
    [Range(0, 1000)] public int DisplayOrder { get; set; }
}

[Route("api")]
public sealed class PhotoUploadsController(RentalService rentals, LocalPhotoStorage storage) : ApiControllerBase
{
    [Authorize, HttpPost("rentals/{id:guid}/photos/upload")]
    [Consumes("multipart/form-data")]
    [RequestSizeLimit(LocalPhotoStorage.MaxBytes + 65536)]
    [RequestFormLimits(MultipartBodyLengthLimit = LocalPhotoStorage.MaxBytes + 65536)]
    public async Task<ActionResult<PhotoResponse>> Upload(Guid id, [FromForm] PhotoUploadRequest request, CancellationToken ct)
    {
        rentals.RequirePhotoOwner(Caller, id);
        var url = await storage.SaveAsync(request.File, ct);
        try
        {
            var photo = rentals.AddUploadedPhoto(Caller, id, url, request.Caption ?? "", request.DisplayOrder);
            return Created(url, photo);
        }
        catch { storage.Delete(url); throw; }
    }

    // Listing images are public, including images on drafts. Never upload private documents.
    [HttpGet("rental-images/{fileName}")]
    public IActionResult ImageFile(string fileName)
    {
        if (!fileName.EndsWith(".jpg", StringComparison.Ordinal) || !Guid.TryParseExact(fileName[..^4], "N", out var id)) return NotFound();
        var path = storage.PathFor(id);
        if (!System.IO.File.Exists(path)) return NotFound();
        Response.Headers.XContentTypeOptions = "nosniff";
        return PhysicalFile(path, "image/jpeg");
    }
}
