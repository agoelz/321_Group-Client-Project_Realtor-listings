(() => {
'use strict';
window.TTown ||= {};
const { api, all, session } = window.TTown.api;
const { $, esc, money, date, field, bindForm, action, datePair, params, photo, boot, notice, guid, today, addDays, signInLink, reviewCard, pager } = window.TTown.ui;

boot(async () => {
    const id = params.get('id');
    if (!guid(id)) throw new Error('Choose a rental from Explore to view its details.');
    const r = await api(`/rentals/${id}`);
    const start = params.get('start') || '', end = params.get('end') || '';
    document.title = `${r.listingTitle} | T-Town Rentals`;
    $('#app').innerHTML = `<div class="page-heading"><a class="text-link" href="results.html">← Explore rentals</a><h1>${esc(r.listingTitle)}</h1><p>${esc(r.city)}, ${esc(r.state)} · ${r.averageRating == null ? 'New listing' : `★ ${r.averageRating} · ${r.totalReviews} reviews`}</p></div><div class="detail-layout"><div class="stack"><div id="gallery" class="gallery">${photo('')}</div><section class="panel stack"><h2>A little space for you</h2><p>${r.maximumGuests} guests · ${r.numberOfBeds} beds · ${r.numberOfBathrooms} baths</p><p class="preserve">${esc(r.description)}</p><div class="chips">${r.amenities.map(a => `<span class="badge">${esc(a.name)}</span>`).join('')}</div><button class="button secondary" id="save-rental" type="button">Save to favorites</button></section><section class="panel stack"><h2>Good to know</h2><p>${esc(r.streetAddress)}${r.apartmentNumber ? `, ${esc(r.apartmentNumber)}` : ''}, ${esc(r.city)}, ${esc(r.state)} ${esc(r.zipCode)}</p><p>Check-in ${esc(r.checkInWindowStart.slice(0, 5))}–${esc(r.checkInWindowEnd.slice(0, 5))} · Checkout ${esc(r.checkOutWindowStart.slice(0, 5))}–${esc(r.checkOutWindowEnd.slice(0, 5))}<br><span class="small muted">Local property time · ${esc(r.propertyTimeZone)}</span></p><p>${r.minimumStayNights}–${r.maximumStayNights} nights per stay · ${r.petPolicy === 'Allowed' ? 'Pets welcome' : 'No pets'}</p><p>${r.cancellationPolicy === 'Flexible' ? 'Cancel before the check-in date for a full simulated refund.' : 'Nonrefundable: guest cancellations before check-in return only the security deposit.'}</p>${['houseRules', 'parkingAvailability', 'accessibilityAccommodations', 'smokingPolicy', 'quietHours', 'eventRestrictions', 'sleepingArrangements', 'nearbyAttractions', 'checkInMethod'].filter(key => r[key]).map(key => `<div><h3>${esc(key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()))}</h3><p class="preserve">${esc(r[key])}</p></div>`).join('')}</section><section class="panel"><h2>From previous guests</h2><div id="reviews"></div><div id="review-pages" class="pager"></div></section></div>
        <aside class="panel cream stack"><h2>${money(r.nightlyRate)} <span class="small">/ night</span></h2><p class="muted">${r.instantBookingEnabled ? 'Instant confirmation when your dates are available.' : 'Send a reservation request for the host to confirm.'}</p><form id="booking-form" class="stack"><div class="form-grid">${field('checkInDate', 'Check-in', { type: 'date', required: true, value: start, min: today(r.propertyTimeZone) })}${field('checkOutDate', 'Check-out', { type: 'date', required: true, value: end })}${field('numberOfAdults', 'Adults', { type: 'number', required: true, min: 1, max: r.maximumGuests, value: Math.min(Number(params.get('guests')) || 1, r.maximumGuests) })}${field('numberOfChildren', 'Children', { type: 'number', required: true, min: 0, max: r.maximumGuests, value: 0 })}${field('numberOfInfants', 'Infants', { type: 'number', required: true, min: 0, max: r.maximumGuests, value: 0 })}${field('numberOfPets', 'Pets', { type: 'number', required: true, min: 0, max: r.petPolicy === 'Allowed' ? 10 : 0, value: 0 })}</div><p class="small muted">Infants count toward the ${r.maximumGuests}-guest limit. Checkout is not an occupied night.</p><button id="check-dates" type="button" class="button secondary">Check availability</button><div id="availability" aria-live="polite"></div><div id="estimate" class="small"></div>${field('specialRequests', 'Special requests (optional)', { type: 'textarea', maxLength: 2000 })}<label class="check"><input type="checkbox" name="guestConfirmation" required>I agree to the house rules, cancellation policy, and the price being calculated for this reservation.</label><p class="small muted">No real payment is taken. Review your exact booking total in My stays before making a simulated payment.</p><p data-feedback hidden></p>${session() ? `<button class="button primary" type="submit">${r.instantBookingEnabled ? 'Reserve this stay' : 'Request this stay'}</button>` : signInLink('Sign in to reserve')}</form></aside></div>`;
    const form = $('#booking-form'); datePair(form, 'checkInDate', 'checkOutDate', true);
    const calendarRoot = document.createElement('section');
    calendarRoot.id = 'booking-calendar'; calendarRoot.className = 'panel booking-calendar';
    document.querySelector('.detail-layout').before(calendarRoot);
    const bookingCalendar = window.TTown.calendar(calendarRoot, {
        rentalId: id, zone: r.propertyTimeZone,
        onSelect(a, b) {
            if (a && (Date.parse(b) - Date.parse(a)) / 86400000 < r.minimumStayNights)
                throw new Error(`Choose at least ${r.minimumStayNights} nights.`);
            if (a && (Date.parse(b) - Date.parse(a)) / 86400000 > r.maximumStayNights)
                throw new Error(`Choose no more than ${r.maximumStayNights} nights.`);
            form.elements.checkInDate.value = a; form.elements.checkOutDate.value = b;
            form.elements.checkInDate.dispatchEvent(new Event('input', { bubbles: true }));
            form.elements.checkOutDate.dispatchEvent(new Event('input', { bubbles: true }));
        }
    });
    for (const name of ['checkInDate', 'checkOutDate']) form.elements[name].addEventListener('input', () =>
        bookingCalendar.setRange(form.elements.checkInDate.value, form.elements.checkOutDate.value));
    bookingCalendar.setRange(start, end);
    function dates() {
        const a = form.elements.checkInDate.value, b = form.elements.checkOutDate.value;
        const nights = (Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000;
        if (!a || !b || !Number.isInteger(nights) || nights < r.minimumStayNights || nights > r.maximumStayNights) throw new Error(`Choose a stay of ${r.minimumStayNights}–${r.maximumStayNights} nights.`);
        return { a, b, nights };
    }
    function estimate() {
        $('#availability').innerHTML = '';
        try {
            const { a, nights } = dates(); let cents = 0;
            for (let i = 0; i < nights; i++) {
                const d = addDays(a, i), day = new Date(`${d}T12:00:00Z`).getUTCDay();
                const rate = r.seasonalRates.find(s => s.startDate <= d && d < s.endDate)?.nightlyRate ?? ([5, 6].includes(day) ? r.weekendRate ?? r.nightlyRate : r.nightlyRate);
                cents += Math.round(rate * 100);
            }
            const cleaning = Math.round(r.cleaningFee * 100), deposit = Math.round(r.securityDeposit * 100);
            const total = (cents + cleaning + deposit + Math.round((cents + cleaning) * r.localTaxRate)) / 100;
            $('#estimate').textContent = `Estimated total: ${money(total)} for ${nights} nights, including cleaning, taxes, and deposit. The reservation total is confirmed by the service.`;
        } catch { $('#estimate').textContent = 'Choose dates to see an estimated total.'; }
    }
    form.elements.checkInDate.addEventListener('input', estimate); form.elements.checkOutDate.addEventListener('input', estimate); estimate();
    action($('#check-dates'), async () => {
        const { a, b } = dates();
        const days = await api(`/rentals/${id}/availability?start=${a}&end=${b}`);
        const unavailable = days.filter(d => d.availabilityStatus !== 'Available');
        notice($('#availability'), unavailable.length ? `Unavailable: ${unavailable.map(d => date(d.date)).join(', ')}. Choose other dates.` : 'These dates are currently available. Availability is checked again when you reserve.', unavailable.length ? 'error' : 'success');
    }, $('[data-feedback]', form));
    bindForm(form, async data => {
        if (!session()) throw new Error('Sign in before reserving a stay.');
        dates();
        if (data.numberOfAdults + data.numberOfChildren + data.numberOfInfants > r.maximumGuests) throw new Error(`This rental accommodates up to ${r.maximumGuests} guests, including infants.`);
        const booking = await api('/bookings', { method: 'POST', body: { ...data, rentalId: id } });
        location.href = `stays.html?booking=${booking.bookingId}&created=1`;
    });
    action($('#save-rental'), async () => {
        if (!session()) { location.href = `account.html?next=${encodeURIComponent(`booking.html?id=${id}`)}`; return; }
        await api('/customers/me/favorites', { method: 'POST', body: { rentalId: id } });
        notice($('#page-feedback'), 'Saved to your favorites. Find it in My account.', 'success');
    });
    async function reviews(page = 1) {
        const result = await api(`/rentals/${id}/reviews?page=${page}&pageSize=5`);
        $('#reviews').innerHTML = result.items.length ? result.items.map(reviewCard).join('') : '<p class="muted">No reviews yet. Completed stays can leave a review.</p>';
        pager($('#review-pages'), result, reviews);
    }
    const results = await Promise.allSettled([bookingCalendar.ready, reviews(), all(`/rentals/${id}/photos`).then(list => { $('#gallery').innerHTML = list.length ? list.map(p => photo(p.imageUrl, p.caption || r.listingTitle)).join('') : photo(''); })]);
    const failed = results.find(result => result.status === 'rejected'); if (failed) notice($('#page-feedback'), failed.reason.message);
});

window.TTown.booking = {  };
})();
