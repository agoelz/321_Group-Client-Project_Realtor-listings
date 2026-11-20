using SkiaSharp;

namespace API.Services;

public sealed class LocalPhotoStorage(IWebHostEnvironment environment, ILogger<LocalPhotoStorage> logger)
{
    public const long MaxBytes = 8 * 1024 * 1024;
    public const string UrlPrefix = "/api/rental-images/";
    public string DirectoryPath => Path.Combine(environment.ContentRootPath, "Uploads", "rentals");
    public string PathFor(Guid id) => Path.Combine(DirectoryPath, $"{id:N}.jpg");

    public async Task<string> SaveAsync(IFormFile file, CancellationToken ct)
    {
        if (file.Length < 1 || file.Length > MaxBytes) throw new ApiException(400, "Choose an image between 1 byte and 8 MB.");
        await using var input = file.OpenReadStream();
        using var bytes = new MemoryStream();
        var buffer = new byte[81920];
        int read;
        while ((read = await input.ReadAsync(buffer, ct)) > 0)
        {
            if (bytes.Length + read > MaxBytes) throw new ApiException(400, "Images must be 8 MB or smaller.");
            await bytes.WriteAsync(buffer.AsMemory(0, read), ct);
        }
        bytes.Position = 0;
        using var codec = SKCodec.Create(bytes);
        if (codec is null || codec.EncodedFormat is not (SKEncodedImageFormat.Jpeg or SKEncodedImageFormat.Png or SKEncodedImageFormat.Webp))
            throw new ApiException(400, "The file must be a valid JPEG, PNG, or WebP image.");
        var info = codec.Info;
        if (info.Width < 1 || info.Height < 1 || info.Width > 8000 || info.Height > 8000 || (long)info.Width * info.Height > 24_000_000)
            throw new ApiException(400, "Images must be at most 8000 pixels per side and 24 megapixels.");
        using var bitmap = new SKBitmap(new SKImageInfo(info.Width, info.Height, SKColorType.Rgba8888, SKAlphaType.Premul));
        if (codec.GetPixels(bitmap.Info, bitmap.GetPixels()) != SKCodecResult.Success)
            throw new ApiException(400, "The image is damaged or incomplete.");
        // Decode pixels and re-encode; no original file metadata or trailing content is retained.
        var rotated = codec.EncodedOrigin is SKEncodedOrigin.LeftTop or SKEncodedOrigin.RightTop or SKEncodedOrigin.RightBottom or SKEncodedOrigin.LeftBottom;
        using var normalized = new SKBitmap(rotated ? info.Height : info.Width, rotated ? info.Width : info.Height);
        using (var canvas = new SKCanvas(normalized))
        {
            canvas.Clear(SKColors.White);
            switch (codec.EncodedOrigin)
            {
                case SKEncodedOrigin.TopRight: canvas.Translate(info.Width, 0); canvas.Scale(-1, 1); break;
                case SKEncodedOrigin.BottomRight: canvas.Translate(info.Width, info.Height); canvas.RotateDegrees(180); break;
                case SKEncodedOrigin.BottomLeft: canvas.Translate(0, info.Height); canvas.Scale(1, -1); break;
                case SKEncodedOrigin.LeftTop: canvas.RotateDegrees(90); canvas.Scale(1, -1); break;
                case SKEncodedOrigin.RightTop: canvas.Translate(info.Height, 0); canvas.RotateDegrees(90); break;
                case SKEncodedOrigin.RightBottom: canvas.Translate(info.Height, info.Width); canvas.RotateDegrees(90); canvas.Scale(-1, 1); break;
                case SKEncodedOrigin.LeftBottom: canvas.Translate(0, info.Width); canvas.RotateDegrees(270); break;
            }
            canvas.DrawBitmap(bitmap, 0, 0, SKSamplingOptions.Default);
        }
        using var image = SKImage.FromBitmap(normalized);
        using var encoded = image.Encode(SKEncodedImageFormat.Jpeg, 85);
        Directory.CreateDirectory(DirectoryPath);
        var id = Guid.NewGuid();
        var path = PathFor(id);
        try { await File.WriteAllBytesAsync(path, encoded.ToArray(), ct); }
        catch { File.Delete(path); throw; }
        return $"{UrlPrefix}{id:N}.jpg";
    }

    public void Delete(string url)
    {
        // Only generated local URLs can delete files; external URLs and paths are never followed.
        if (!url.StartsWith(UrlPrefix, StringComparison.Ordinal)) return;
        var name = url[UrlPrefix.Length..];
        if (!name.EndsWith(".jpg", StringComparison.Ordinal) || !Guid.TryParseExact(name[..^4], "N", out var id)) return;
        try { File.Delete(PathFor(id)); }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        { logger.LogError(e, "Could not remove uploaded image {ImageId}; manual cleanup is required.", id); }
    }
}
