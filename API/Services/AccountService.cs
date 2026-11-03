using API.Data;
using API.DTOs.Requests;
using API.DTOs.Responses;
using API.Models;
using Microsoft.AspNetCore.Identity;

namespace API.Services;

// Keep entity reads and changes inside Execute; only IDs and response DTOs leave the lock.
public sealed class AccountService(IAppDataStore store, IPasswordHasher<Customer> hasher)
{
    public CustomerResponse Register(CustomerRegistrationRequest request)
    {
        var customer = new Customer
        {
            FirstName = request.FirstName.Trim(),
            LastName = request.LastName.Trim(),
            Email = NormalizeEmail(request.Email),
            PhoneNumber = request.PhoneNumber,
            BillingAddress = request.BillingAddress,
            PreferredCommunicationMethod = request.PreferredCommunicationMethod,
            EmergencyContact = request.EmergencyContact
        };
        customer.PasswordHash = hasher.HashPassword(customer, request.Password);

        // Check and insert under one lock so concurrent registrations cannot reuse an email.
        return store.Execute(db =>
        {
            if (db.FindCustomerByEmail(customer.Email) is not null)
                throw new ApiException(409, "Email is already registered.");

            db.Add(customer);
            return BuildCustomerResponse(db, customer);
        });
    }

    public Guid Login(LoginRequest request) => store.Execute(db =>
    {
        var customer = db.FindCustomerByEmail(NormalizeEmail(request.Email));
        if (customer is null || customer.AccountStatus != AccountStatus.Active)
            throw new ApiException(401, "Invalid credentials.");

        var verification = hasher.VerifyHashedPassword(customer, customer.PasswordHash, request.Password);
        if (verification == PasswordVerificationResult.Failed)
            throw new ApiException(401, "Invalid credentials.");

        if (verification == PasswordVerificationResult.SuccessRehashNeeded)
            customer.PasswordHash = hasher.HashPassword(customer, request.Password);

        customer.LastLoginDate = DateTimeOffset.UtcNow;
        return customer.Id;
    });

    public CustomerResponse Me(Guid id) => store.Execute(db =>
    {
        var customer = Rules.Customer(db, id);
        return BuildCustomerResponse(db, customer);
    });

    public CustomerResponse Update(Guid id, CustomerUpdateRequest request) => store.Execute(db =>
    {
        var customer = Rules.Customer(db, id);

        customer.FirstName = request.FirstName ?? customer.FirstName;
        customer.LastName = request.LastName ?? customer.LastName;
        customer.PhoneNumber = request.PhoneNumber ?? customer.PhoneNumber;
        customer.BillingAddress = request.BillingAddress ?? customer.BillingAddress;
        customer.PreferredCommunicationMethod = request.PreferredCommunicationMethod ?? customer.PreferredCommunicationMethod;
        customer.EmergencyContact = request.EmergencyContact ?? customer.EmergencyContact;

        return BuildCustomerResponse(db, customer);
    });

    public HostPrivateResponse CreateHost(Guid caller, HostCreateRequest request) => store.Execute(db =>
    {
        Rules.Customer(db, caller);
        var email = NormalizeEmail(request.Email);
        if (db.FindHostByCustomer(caller) is not null || db.HostEmailInUse(email))
            throw new ApiException(409, "A host profile or this host email already exists.");

        var host = new Host
        {
            CustomerId = caller,
            FirstName = request.FirstName,
            LastName = request.LastName,
            Email = email,
            PhoneNumber = request.PhoneNumber,
            HostDescription = request.HostDescription
        };

        db.Add(host);
        return Mapping.PrivateHost(host);
    });

    public HostResponse GetHost(Guid id) => store.Execute(db =>
    {
        var host = Rules.Find<Host>(db, id);
        return Mapping.Host(host);
    });

    public HostPrivateResponse MyHost(Guid caller) => store.Execute(db =>
    {
        var host = Rules.MyHost(db, caller);
        return Mapping.PrivateHost(host);
    });

    public HostPrivateResponse UpdateHost(Guid caller, Guid id, HostUpdateRequest request) => store.Execute(db =>
    {
        var host = Rules.OwnedHost(db, id, caller);
        var email = request.Email is null ? host.Email : NormalizeEmail(request.Email);
        if (db.HostEmailInUse(email, exceptHostId: id))
            throw new ApiException(409, "Host email already exists.");

        host.Email = email;
        host.FirstName = request.FirstName ?? host.FirstName;
        host.LastName = request.LastName ?? host.LastName;
        host.PhoneNumber = request.PhoneNumber ?? host.PhoneNumber;
        host.HostDescription = request.HostDescription ?? host.HostDescription;

        return Mapping.PrivateHost(host);
    });

    private static string NormalizeEmail(string email) => email.Trim().ToUpperInvariant();

    private static CustomerResponse BuildCustomerResponse(IDataSession db, Customer customer)
    {
        var totalBookings = db.CountCustomerBookings(customer.Id);
        var totalAmountSpent = db.CustomerTotalSpent(customer.Id);
        return Mapping.Customer(customer, totalBookings, totalAmountSpent);
    }
}
