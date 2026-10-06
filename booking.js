// Display the selected sample property. Booking and payment are not implemented.
const bookingProperties = {
    magnolia: { name: 'Magnolia House', location: 'Tuscaloosa, AL', price: 225, guests: 8 },
    riverwood: { name: 'Riverwood Getaway', location: 'Northport, AL', price: 295, guests: 10 },
    parkside: { name: 'Parkside Retreat', location: 'Tuscaloosa, AL', price: 175, guests: 6 }
};
const bookingParams = new URLSearchParams(window.location.search);
const propertyId = bookingParams.get('property');
if (Object.hasOwn(bookingProperties, propertyId)) {
    const property = bookingProperties[propertyId];
    document.querySelector('#booking-property').textContent = property.name;
    document.querySelector('#booking-location').textContent = property.location;
    document.querySelector('#booking-price').textContent = `$${property.price} / night`;
    document.querySelector('#booking-capacity').textContent = `Up to ${property.guests} guests`;
    document.querySelector('#booking-guests').max = property.guests;
    document.title = `Book ${property.name} | T-Town Rentals`;
}
