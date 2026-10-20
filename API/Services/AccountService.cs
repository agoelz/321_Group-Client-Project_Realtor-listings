using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;
using Microsoft.AspNetCore.Identity;

namespace API.Services;

public sealed class AccountService(IAppDataStore store, IPasswordHasher<Customer> hasher)
{
    private static string Normalize(string email) => email.Trim().ToUpperInvariant();
    public CustomerResponse Register(CustomerRegistrationRequest request)
    {
        var c = new Customer
        {
            FirstName = request.FirstName.Trim(), LastName = request.LastName.Trim(), Email = Normalize(request.Email),
            PhoneNumber = request.PhoneNumber, BillingAddress = request.BillingAddress,
            PreferredCommunicationMethod = request.PreferredCommunicationMethod, EmergencyContact = request.EmergencyContact
        };
        c.PasswordHash = hasher.HashPassword(c, request.Password);
        return store.Execute(db =>
        {
            if (db.All<Customer>().Any(x => x.Email == c.Email)) throw new ApiException(409, "Email is already registered.");
            db.Add(c);
            return Mapping.Customer(db, c);
        });
    }
    public Guid Login(LoginRequest request) => store.Execute(db =>
    {
        var c = db.All<Customer>().SingleOrDefault(x => x.Email == Normalize(request.Email));
        if (c is null || c.AccountStatus != AccountStatus.Active) throw new ApiException(401, "Invalid credentials.");
        var result = hasher.VerifyHashedPassword(c, c.PasswordHash, request.Password);
        if (result == PasswordVerificationResult.Failed) throw new ApiException(401, "Invalid credentials.");
        if (result == PasswordVerificationResult.SuccessRehashNeeded) c.PasswordHash = hasher.HashPassword(c, request.Password);
        c.LastLoginDate = DateTimeOffset.UtcNow;
        return c.Id;
    });
    public CustomerResponse Me(Guid id) => store.Execute(db => Mapping.Customer(db, Rules.Customer(db, id)));
    public CustomerResponse Update(Guid id, CustomerUpdateRequest r) => store.Execute(db =>
    {
        var c = Rules.Customer(db, id);
        c.FirstName = r.FirstName ?? c.FirstName; c.LastName = r.LastName ?? c.LastName;
        c.PhoneNumber = r.PhoneNumber ?? c.PhoneNumber; c.BillingAddress = r.BillingAddress ?? c.BillingAddress;
        c.PreferredCommunicationMethod = r.PreferredCommunicationMethod ?? c.PreferredCommunicationMethod;
        c.EmergencyContact = r.EmergencyContact ?? c.EmergencyContact;
        return Mapping.Customer(db, c);
    });
    public HostPrivateResponse CreateHost(Guid caller, HostCreateRequest r) => store.Execute(db =>
    {
        Rules.Customer(db, caller);
        if (db.All<Host>().Any(h => h.CustomerId == caller || h.Email == Normalize(r.Email)))
            throw new ApiException(409, "A host profile or this host email already exists.");
        var h = new Host { CustomerId = caller, FirstName = r.FirstName, LastName = r.LastName,
            Email = Normalize(r.Email), PhoneNumber = r.PhoneNumber, HostDescription = r.HostDescription };
        db.Add(h); return Mapping.PrivateHost(h);
    });
    public HostResponse GetHost(Guid id) => store.Execute(db => Mapping.Host(Rules.Find<Host>(db, id)));
    public HostPrivateResponse MyHost(Guid caller) => store.Execute(db => Mapping.PrivateHost(Rules.MyHost(db, caller)));
    public HostPrivateResponse UpdateHost(Guid caller, Guid id, HostUpdateRequest r) => store.Execute(db =>
    {
        var h = Rules.Find<Host>(db, id);
        Rules.Require(h.CustomerId == caller, 403, "You do not own this host profile.");
        var email = r.Email is null ? h.Email : Normalize(r.Email);
        Rules.Require(!db.All<Host>().Any(x => x.Id != id && x.Email == email), 409, "Host email already exists.");
        h.Email = email; h.FirstName = r.FirstName ?? h.FirstName; h.LastName = r.LastName ?? h.LastName;
        h.PhoneNumber = r.PhoneNumber ?? h.PhoneNumber; h.HostDescription = r.HostDescription ?? h.HostDescription;
        return Mapping.PrivateHost(h);
    });
}
