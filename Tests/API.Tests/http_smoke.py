"""HTTP acceptance checks; Python standard library only. Build the API first."""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timedelta, timezone
from decimal import Decimal
from pathlib import Path
import json
import os
import socket
import subprocess
import time
import urllib.error
import urllib.request

# Locate the repository relative to this script and reserve a temporary local TCP port.
ROOT = Path(__file__).resolve().parents[2]
with socket.socket() as sock:
    sock.bind(("127.0.0.1", 0))
    port = sock.getsockname()[1]
BASE = f"http://127.0.0.1:{port}"
checks = 0
process = None


# Count named assertion groups; Python assertion failure stops the test run.
def check(condition, name):
    global checks
    assert condition, name
    checks += 1
    print("PASS:", name)


# Send JSON with an optional bearer token and check the response status/ProblemDetails shape.
def call(method, path, body=None, token=None, expected=None):
    headers = {"Content-Type": "application/json"}
    if token:
        headers["Authorization"] = "Bearer " + token
    request = urllib.request.Request(BASE + path, data=None if body is None else json.dumps(body).encode(), headers=headers, method=method)
    try:
        response = urllib.request.urlopen(request, timeout=15)
    # urllib raises for HTTP errors; treat that exception as a response so rejection tests can inspect it.
    except urllib.error.HTTPError as error:
        response = error
    with response:
        status = response.status
        raw = response.read()
        # Parse JSON decimals exactly for financial assertions; an empty response has no result object.
        result = json.loads(raw, parse_float=Decimal) if raw else None
        if expected is not None:
            # Do not print response bodies; successful login bodies contain credentials.
            if status != expected and status == 400:
                print("Validation errors:", result.get("errors", result.get("title")))
            assert status == expected, f"{method} {path}: expected {expected}, got {status}"
        if status >= 400:
            assert result and result.get("status") == status, f"Expected ProblemDetails for {status}"
        return status, result


# Launch a separate API process for these tests and poll until its public endpoint is ready.
def start():
    global process
    environment = os.environ.copy()
    environment["ASPNETCORE_ENVIRONMENT"] = "Development"
    process = subprocess.Popen(
        ["dotnet", str(ROOT / "API/bin/Debug/net10.0/API.dll"), "--urls", BASE],
        cwd=ROOT / "API", env=environment, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
        # Keep the helper process window hidden on Windows.
        creationflags=subprocess.CREATE_NO_WINDOW if os.name == "nt" else 0,
    )
    for _ in range(100):
        if process.poll() is not None:
            raise RuntimeError("API stopped during startup")
        try:
            call("GET", "/api/amenities", expected=200)
            return
        except (urllib.error.URLError, ConnectionError):
            time.sleep(0.1)
    raise RuntimeError("API startup timed out")


# Shut down only the child API process started by this test, with a kill fallback if it will not exit.
def stop():
    if process and process.poll() is None:
        process.terminate()
        try:
            process.wait(timeout=10)
        except subprocess.TimeoutExpired:
            process.kill()
            process.wait()


# Register a disposable test user, log in, and return its token plus safe customer response.
def account(name):
    profile = {"firstName": name, "lastName": "Test", "email": name + "@example.test", "password": "Test-password-123!"}
    _, customer = call("POST", "/api/auth/register", profile, expected=201)
    _, login = call("POST", "/api/auth/login", {"email": profile["email"], "password": profile["password"]}, expected=200)
    return login["accessToken"], customer


try:
    start()
    # Use three separate accounts to check authentication and cross-account authorization.
    host, _ = account("host")
    guest, customer = account("guest")
    other, _ = account("other")
    check("passwordHash" not in customer and "password" not in customer, "HTTP customer JSON excludes credentials")
    call("POST", "/api/auth/login", {"email": "guest@example.test", "password": "wrong"}, expected=401)
    call("GET", "/api/customers/me", expected=401)
    call("GET", "/api/customers/me", token="invalid-token", expected=401)
    call("GET", "/api/customers/me", token=guest, expected=200)
    check(True, "real bearer authentication accepts issued token and rejects missing/invalid credentials")
    call("POST", "/api/hosts", {"firstName": "Host", "lastName": "Test", "email": "host@example.test"}, host, 201)
    # Create an active rental with private marker text that must never appear in public JSON.
    listing = {"listingTitle": "Test rental", "description": "Test", "propertyType": "House", "propertyStatus": "Active",
               "streetAddress": "1 Test St", "city": "Tuscaloosa", "state": "AL", "zipCode": "35401",
               "maximumGuests": 4, "nightlyRate": 100.25, "cleaningFee": 20.1, "localTaxRate": 0.1,
               "accessInstructions": "private-test-code", "insuranceInformation": "private-insurance", "securityFeatures": "private-security"}
    _, rental = call("POST", "/api/rentals", listing, host, 201)
    rid = rental["rentalId"]
    _, public = call("GET", f"/api/rentals/{rid}", expected=200)
    check(not {"accessInstructions", "securityFeatures", "insuranceInformation"} & public.keys(), "public HTTP rental excludes restricted fields")
    # Exercise service ownership checks and HTTP DTO validation, including nested nulls and bad photo URLs.
    call("PATCH", f"/api/rentals/{rid}", {"nightlyRate": 1}, other, 403)
    call("PATCH", f"/api/rentals/{rid}", {"nightlyRate": -1}, host, 400)
    call("PATCH", f"/api/rentals/{rid}", {"propertyStatus": "Suspended"}, host, 400)
    call("PATCH", f"/api/rentals/{rid}", {"seasonalRates": [None]}, host, 400)
    call("POST", f"/api/rentals/{rid}/photos", {"imageUrl": "file:///private", "caption": "Test", "displayOrder": 0}, host, 400)
    call("POST", f"/api/rentals/{rid}/photos", {"imageUrl": "https://example.test/photo.jpg", "caption": "Test", "displayOrder": 0}, host, 201)
    check(True, "rental ownership, moderation, money, nested DTOs, and photo URL validation")
    # Use future dates relative to this run so the test does not expire as real time advances.
    tomorrow = datetime.now(timezone.utc).date() + timedelta(days=10)
    request = {"rentalId": rid, "checkInDate": tomorrow.isoformat(), "checkOutDate": (tomorrow + timedelta(days=2)).isoformat(),
               "numberOfAdults": 2, "guestConfirmation": True}
    # Unknown JSON fields must be rejected: the caller cannot choose a total or supply another customer ID.
    call("POST", "/api/bookings", {**request, "totalBookingAmount": 1}, guest, 400)
    call("POST", "/api/bookings", {**request, "customerId": customer["customerId"]}, guest, 400)
    call("POST", "/api/bookings", {**request, "numberOfAdults": 0}, guest, 400)
    call("POST", "/api/bookings", {**request, "guestConfirmation": False}, guest, 400)
    check(True, "HTTP rejects forged totals, supplied identity, invalid party size, and missing confirmation")
    # Race twelve HTTP requests for the same dates; exactly one must succeed.
    with ThreadPoolExecutor(max_workers=12) as pool:
        attempts = list(pool.map(lambda _: call("POST", "/api/bookings", request, guest), range(12)))
    check(sum(status == 201 for status, _ in attempts) == 1 and sum(status == 409 for status, _ in attempts) == 11,
          "concurrent HTTP requests create exactly one reservation")
    booking = next(body for status, body in attempts if status == 201)
    bid = booking["bookingId"]
    check(booking["totalBookingAmount"] == Decimal("242.66"), "HTTP decimal amount is exact")
    # Test private booking/payment access, duplicate payments, and customer-scoped favorites.
    call("GET", f"/api/bookings/{bid}", token=other, expected=403)
    call("GET", f"/api/bookings/{bid}", expected=401)
    call("POST", f"/api/bookings/{bid}/payments", {}, other, 403)
    call("POST", f"/api/bookings/{bid}/payments", {}, guest, 201)
    call("POST", f"/api/bookings/{bid}/payments", {}, guest, 409)
    call("POST", f"/api/bookings/{bid}/review", {"overallRating": 5}, other, 400)
    call("POST", "/api/customers/me/favorites", {"rentalId": rid}, guest, 201)
    call("DELETE", f"/api/customers/me/favorites/{rid}", token=other, expected=404)
    _, favorites = call("GET", "/api/customers/me/favorites", token=guest, expected=200)
    check(favorites["totalCount"] == 1, "private records and favorites remain isolated")
    # Changing the current listing rate must leave the booking's saved total unchanged.
    call("PATCH", f"/api/rentals/{rid}", {"nightlyRate": 999}, host, 200)
    _, snapshot = call("GET", f"/api/bookings/{bid}", token=guest, expected=200)
    check(snapshot["totalBookingAmount"] == Decimal("242.66"), "HTTP booking snapshot survives price edit")
    # Cancellation should preserve history, record refunds, and make the interval bookable again.
    call("POST", f"/api/bookings/{bid}/cancel", {"reason": "Testing"}, guest, 200)
    _, payments = call("GET", f"/api/bookings/{bid}/payments", token=guest, expected=200)
    check(payments["items"][0]["paymentStatus"] == "Refunded" and payments["items"][0]["refundAmount"] == Decimal("242.66"), "HTTP cancellation records simulated refund")
    call("POST", "/api/bookings", request, guest, 201)
    call("GET", "/api/rentals?pageSize=101", expected=400)
    call("GET", "/openapi/v1.json", expected=200)
    check(True, "released availability, paging validation, and OpenAPI work")
    stop()
    start()
    # After restarting, both in-memory records and token protection keys must have reset.
    call("GET", "/api/customers/me", token=guest, expected=401)
    _, empty = call("GET", "/api/rentals", expected=200)
    check(empty["totalCount"] == 0, "restart loses data and invalidates bearer tokens")
    print(f"All {checks} HTTP acceptance groups passed.")
# Always stop the test API process, including when an assertion fails.
finally:
    stop()
