(() => {
'use strict';
window.TTown ||= {};
const { api, all } = window.TTown.api;
const { $, esc, field, bindForm, action, empty, boot, notice, requireAccount, photo, today, addDays, date, reviewCard, pager } = window.TTown.ui;
const { bookingRecord } = window.TTown.stays;

const numeric = (min, max, value, step = '1') => ({ type: 'number', min, max, value, step });
const groups = [
    ['The essentials', [
        ['listingTitle', 'Listing title', { required: true }], ['propertyType', 'Property type', { required: true, value: 'House' }],
        ['description', 'Description', { required: true, type: 'textarea', full: true, maxLength: 4000 }],
        ['propertyStatus', 'Visibility', { options: [['Draft', 'Draft — hidden from search'], ['Active', 'Active — open for bookings']], value: 'Draft' }],
        ['maximumGuests', 'Maximum guests (including infants)', { ...numeric(1, 100, 4), required: true }],
        ['numberOfBeds', 'Beds', { ...numeric(1, 100, 2), required: true }], ['numberOfBathrooms', 'Bathrooms', { ...numeric(.5, 100, 1, '.5'), required: true }],
        ['squareFootage', 'Square footage (optional)', numeric(1, 1000000, '')]
    ]],
    ['Location', [
        ['streetAddress', 'Street address', { required: true }], ['apartmentNumber', 'Apartment / unit (optional)', {}],
        ['city', 'City', { required: true, value: 'Tuscaloosa' }], ['state', 'State', { required: true, value: 'AL' }],
        ['zipCode', 'ZIP code', { required: true, pattern: '[0-9]{5}(-[0-9]{4})?', help: 'Use five digits or ZIP+4, for example 35401 or 35401-1234.' }], ['propertyTimeZone', 'Property time zone', { required: true, value: 'America/Chicago', help: 'For example: America/Chicago or UTC.' }],
        ['latitude', 'Latitude (optional)', numeric(-90, 90, '', 'any')], ['longitude', 'Longitude (optional)', numeric(-180, 180, '', 'any')]
    ]],
    ['Rates & booking rules', [
        ['nightlyRate', 'Base nightly rate ($)', { ...numeric(.01, 1000000, '', '.01'), required: true }],
        ['weekendRate', 'Friday / Saturday rate ($, optional)', numeric(.01, 1000000, '', '.01')],
        ['cleaningFee', 'Cleaning fee ($)', { ...numeric(0, 1000000, 0, '.01'), required: true }],
        ['securityDeposit', 'Security deposit ($)', { ...numeric(0, 1000000, 0, '.01'), required: true }],
        ['localTaxRate', 'Tax fraction', { ...numeric(0, 1, .10, '.0001'), required: true, help: '0.10 means 10%. Applied to accommodation and cleaning.' }],
        ['cancellationPolicy', 'Cancellation policy', { options: [['Flexible', 'Flexible — full refund before check-in'], ['NonRefundable', 'Nonrefundable — deposit refund only']], value: 'Flexible' }],
        ['minimumStayNights', 'Minimum nights', { ...numeric(1, 365, 1), required: true }], ['maximumStayNights', 'Maximum nights', { ...numeric(1, 365, 30), required: true }]
    ]],
    ['Arrival, policies & amenities', [
        ['checkInWindowStart', 'Check-in window starts', { type: 'time', value: '15:00', required: true }], ['checkInWindowEnd', 'Check-in window ends', { type: 'time', value: '22:00', required: true }],
        ['checkOutWindowStart', 'Checkout window starts', { type: 'time', value: '06:00', required: true }], ['checkOutWindowEnd', 'Checkout window ends', { type: 'time', value: '11:00', required: true }],
        ['checkInMethod', 'Check-in method', { value: 'Host' }], ['petPolicy', 'Pets', { options: [['NotAllowed', 'No pets'], ['Allowed', 'Pets welcome']], value: 'NotAllowed' }],
        ['parkingAvailability', 'Parking', {}], ['accessibilityAccommodations', 'Accessibility accommodations', {}], ['smokingPolicy', 'Smoking policy', { value: 'No smoking' }],
        ['quietHours', 'Quiet hours', {}], ['eventRestrictions', 'Event restrictions', {}], ['houseRules', 'House rules', { type: 'textarea', maxLength: 4000, full: true }],
        ['sleepingArrangements', 'Sleeping arrangements', { type: 'textarea', maxLength: 4000 }], ['nearbyAttractions', 'Nearby attractions', { type: 'textarea', maxLength: 4000 }]
    ]],
    ['Private property details', [
        ['accessInstructions', 'Arrival / access instructions', { type: 'textarea', maxLength: 4000, full: true, help: 'Visible to you and eligible confirmed guests during their stay.' }],
        ['securityFeatures', 'Security details', { type: 'textarea', maxLength: 4000, help: 'Visible only to you.' }],
        ['insuranceInformation', 'Insurance information', { type: 'textarea', maxLength: 4000, help: 'Visible only to you.' }]
    ]]
];

boot(async () => {
    const account = await requireAccount($('#app')); if (!account) return;
    let host;
    try { host = await api('/hosts/me'); } catch (e) { if (e.status !== 403) throw e; }
    const hostForm = () => `<form id="host-form" class="stack"><div class="form-grid">${['firstName', 'lastName', 'email', 'phoneNumber'].map(name => field(name, ({ firstName: 'First name', lastName: 'Last name', email: 'Host email', phoneNumber: 'Phone' })[name], { value: host?.[name] ?? account[name], type: name === 'email' ? 'email' : 'text', required: name !== 'phoneNumber', maxLength: name === 'email' ? 254 : name === 'phoneNumber' ? 30 : 80 })).join('')}${field('hostDescription', 'About you as a host', { type: 'textarea', full: true, value: host?.hostDescription || '', maxLength: 2000 })}</div><p data-feedback hidden></p><button class="button primary" type="submit">${host ? 'Save host profile' : 'Create host profile'}</button></form>`;
    $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">A warm welcome starts with you</span><h1>Your hosting, all in one place.</h1><p>Create a space worth staying in. Manage listings, availability, and guest reservations.</p></div><details class="panel" ${host ? '' : 'open'}><summary>${host ? 'Your host profile' : 'Let’s set up your host profile'}</summary>${hostForm()}</details><div id="dashboard" class="owner-dashboard"></div>`;
    bindForm($('#host-form'), async (data, form) => {
        const isNew = !host;
        host = await api(host ? `/hosts/${host.hostId}` : '/hosts', { method: host ? 'PATCH' : 'POST', body: data });
        if (isNew) location.reload(); else notice($('[data-feedback]', form), 'Host profile updated.', 'success');
    });
    if (!host) return;
    const amenities = await all('/amenities');
    $('#dashboard').innerHTML = `<div class="owner-toolbar"><h2>Your properties</h2><button class="button primary" id="add-property" type="button">+ Add property</button></div><div class="owner-layout"><aside><div id="property-list" class="owner-property-list"></div></aside><section id="editor" class="stack">Select a rental or add your first property.</section></div>`;
    let selected = null, rentals = [], editGeneration = 0;
    async function refreshList() {
        rentals = await all('/rentals/mine');
        $('#property-list').innerHTML = rentals.length ? rentals.map(r => `<button type="button" class="owner-property" data-id="${esc(r.rentalId)}" aria-pressed="${r.rentalId === selected}"><strong>${esc(r.listingTitle)}</strong><span>${esc(r.city)} · ${esc(r.propertyStatus)}</span></button>`).join('') : '<p class="muted">No properties yet. Add a listing to get started.</p>';
        for (const button of document.querySelectorAll('.owner-property')) action(button, () => edit(button.dataset.id));
    }
    async function edit(id) {
        const run = ++editGeneration;
        let r = {}, privateDetails = {};
        if (id) [r, privateDetails] = await Promise.all([api(`/rentals/${id}`), api(`/rentals/${id}/private`)]);
        if (run !== editGeneration) return;
        selected = id || null;
        for (const button of document.querySelectorAll('.owner-property')) button.setAttribute('aria-pressed', String(button.dataset.id === id));
        const data = { ...r, ...privateDetails };
        $('#editor').innerHTML = `<section class="panel"><div class="row"><h2>${id ? 'Edit your listing' : 'Create a new listing'}</h2>${id ? `<a class="text-link" href="booking.html?id=${esc(id)}">View listing</a>` : ''}</div><form id="rental-form" class="stack">${groups.map(([title, fields], i) => `<details ${i === 0 ? 'open' : ''}><summary>${title}</summary><div class="form-grid">${fields.map(([name, label, options]) => field(name, label, { ...options, value: data[name] ?? options.value ?? '' })).join('')}</div></details>`).join('')}<label class="check"><input type="checkbox" name="instantBookingEnabled" ${r.instantBookingEnabled !== false ? 'checked' : ''}>Instant booking (otherwise you must confirm each request)</label><fieldset><legend>Amenities</legend><div class="chips">${amenities.map(a => `<label class="check"><input type="checkbox" data-amenity value="${esc(a.amenityId)}" ${r.amenities?.some(item => item.amenityId === a.amenityId) ? 'checked' : ''}>${esc(a.name)}</label>`).join('')}</div></fieldset><details><summary>Seasonal rates</summary><p class="small muted">Overrides nightly and weekend rates. End dates are exclusive; ranges may not overlap.</p><div id="seasons"></div><button id="add-season" type="button" class="link-button">+ Add seasonal rate</button></details><p class="small muted">Optional numeric fields left blank stay unchanged when editing. To hide a listing without losing booking history, choose Draft or Archive.</p><p data-feedback hidden></p><div class="actions"><button type="submit" class="button primary">${id ? 'Save changes' : 'Create listing'}</button>${id ? '<button type="button" class="button danger" id="archive">Archive listing</button>' : ''}</div></form></section>${id ? '<section class="panel stack" id="media-tools"></section><section class="panel stack" id="calendar-tools"></section><section class="panel stack"><h2>Reservations</h2><p class="small muted">Confirm requests, record paid guest check-ins, and complete stays after checkout. Date and payment requirements are checked by the service.</p><div id="host-bookings" class="stack"></div><div id="host-booking-pages" class="pager"></div></section><section class="panel"><h2>Guest reviews</h2><div id="host-reviews"></div></section>' : ''}`;
        // Time inputs need HH:mm or HH:mm:ss; the API returns HH:mm:ss.
        let seasonIndex = 0;
        function seasonRow(s = {}) {
            const row = document.createElement('div'); row.className = 'season-row';
            const n = ++seasonIndex;
            row.innerHTML = `${field(`seasonStart${n}`, 'Start', { type: 'date', required: true, value: s.startDate || '' })}${field(`seasonEnd${n}`, 'End (exclusive)', { type: 'date', required: true, value: s.endDate || '' })}${field(`seasonPrice${n}`, 'Nightly rate ($)', { ...numeric(.01, 1000000, s.nightlyRate || '', '.01'), required: true })}<button type="button" class="link-button">Remove</button>`;
            $('button', row).onclick = () => row.remove(); $('#seasons').append(row);
        }
        r.seasonalRates?.forEach(seasonRow); $('#add-season').onclick = () => seasonRow();
        const form = $('#rental-form');
        window.TTown.addressAutocomplete(form);
        // Open any collapsed group containing an invalid field before browser validation focuses it.
        form.addEventListener('invalid', event => { for (let el = event.target.parentElement; el && el !== form; el = el.parentElement) if (el.tagName === 'DETAILS') el.open = true; }, true);
        bindForm(form, async (input, f) => {
            const body = {};
            for (const [, fields] of groups) for (const [name] of fields) if (input[name] !== null && input[name] !== undefined) body[name] = input[name];
            body.instantBookingEnabled = input.instantBookingEnabled;
            body.amenityIds = [...f.querySelectorAll('[data-amenity]:checked')].map(a => a.value);
            body.seasonalRates = [...f.querySelectorAll('.season-row')].map(row => { const fields = row.querySelectorAll('input'); return { startDate: fields[0].value, endDate: fields[1].value, nightlyRate: Number(fields[2].value) }; });
            for (const name of ['checkInWindowStart', 'checkInWindowEnd', 'checkOutWindowStart', 'checkOutWindowEnd']) if (body[name].length === 5) body[name] += ':00';
            if (body.minimumStayNights > body.maximumStayNights) throw new Error('Maximum nights must be at least the minimum.');
            const saved = await api(id ? `/rentals/${id}` : '/rentals', { method: id ? 'PATCH' : 'POST', body });
            selected = saved.rentalId; await refreshList(); await edit(saved.rentalId);
            notice($('#page-feedback'), saved.propertyStatus === 'Active' ? 'Listing saved and visible in Explore.' : 'Draft saved. Set visibility to Active when you’re ready for bookings.', 'success');
        });
        if (!id) return;
        action($('#archive'), async () => { if (!confirm('Hide this listing from search? Existing bookings and payment history will remain.')) return; await api(`/rentals/${id}`, { method: 'DELETE' }); await refreshList(); await edit(id); notice($('#page-feedback'), 'Listing archived as a draft.', 'success'); });
        await Promise.all([media(id), calendar(id, r), reservations(id, r), reviews(id)]);
    }
    async function media(id) {
        const list = await all(`/rentals/${id}/photos`);
        if (selected !== id) return;
        $('#media-tools').innerHTML = `<h2>Listing photos</h2><div class="gallery">${list.map(p => `<div>${photo(p.imageUrl, p.caption)}<p>${esc(p.caption)}</p><button class="link-button" type="button" data-delete-photo="${esc(p.photoId)}">Remove photo</button></div>`).join('')}</div><form id="photo-form" class="stack">${field('imageUrl', 'Photo URL', { type: 'url', required: true, maxLength: 2048, help: 'Use an HTTP(S) image URL. Or upload a file using the form above.' })}<div class="form-grid">${field('caption', 'Caption', {})}${field('displayOrder', 'Display order', { ...numeric(0, 1000, list.length), required: true })}</div><p data-feedback hidden></p><button class="button secondary" type="submit">Add photo</button></form>`;
        const upload = document.createElement('form'); upload.id = 'photo-upload-form'; upload.className = 'stack';
        upload.innerHTML = `<h3>Upload a rental photo</h3><div class="search-field"><label for="rental-image-file">Choose image</label><input id="rental-image-file" name="file" type="file" accept="image/jpeg,image/png,image/webp" required aria-describedby="upload-help"><p id="upload-help" class="input-help">JPEG, PNG, or WebP. Maximum 8 MB, 8000 pixels per side, and 24 megapixels. Images are public; upload property photos only.</p></div><img id="upload-preview" alt="Selected rental photo preview" hidden style="max-width:100%;max-height:240px;object-fit:contain">${field('caption', 'Photo caption', { maxLength: 300 })}${field('displayOrder', 'Photo order', { ...numeric(0, 1000, list.length), required: true })}<p data-feedback hidden></p><button class="button primary" type="submit">Upload photo</button>`;
        $('#photo-form').before(upload);
        let previewUrl;
        const fileInput = upload.elements.file;
        fileInput.addEventListener('change', () => {
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            const preview = $('#upload-preview'); preview.hidden = true; preview.removeAttribute('src');
            const file = fileInput.files[0];
            fileInput.setCustomValidity(file && (!file.size || file.size > 8 * 1024 * 1024) ? 'Choose an image between 1 byte and 8 MB.' : file && !['image/jpeg', 'image/png', 'image/webp'].includes(file.type) ? 'Choose a JPEG, PNG, or WebP image.' : '');
            if (file && fileInput.validity.valid) { previewUrl = URL.createObjectURL(file); preview.src = previewUrl; preview.hidden = false; }
        });
        bindForm(upload, async (_, form) => {
            await api(`/rentals/${id}/photos/upload`, { method: 'POST', body: new FormData(form) });
            if (previewUrl) URL.revokeObjectURL(previewUrl);
            await media(id);
            notice($('#photo-upload-form [data-feedback]'), 'Photo uploaded and saved on this API computer.', 'success');
        });
        bindForm($('#photo-form'), async data => { await api(`/rentals/${id}/photos`, { method: 'POST', body: data }); await media(id); });
        for (const b of document.querySelectorAll('[data-delete-photo]')) action(b, async () => { if (!confirm('Remove this photo from the listing?')) return; await api(`/rentals/${id}/photos/${b.dataset.deletePhoto}`, { method: 'DELETE' }); await media(id); });
    }
    async function calendar(id, r) {
        const start = today(r.propertyTimeZone);
        $('#calendar-tools').innerHTML = `<h2>Manage availability</h2><form id="calendar-form" class="stack"><div class="form-grid">${field('start', 'View from', { type: 'date', value: start, required: true })}${field('end', 'View until (exclusive)', { type: 'date', value: addDays(start, 30), required: true })}</div><p data-feedback hidden></p><button class="button secondary" type="submit">View dates</button></form><div id="calendar-days" class="calendar-days"></div><form id="block-form" class="stack"><h3>Block or reopen a date</h3><div class="form-grid">${field('date', 'Date', { type: 'date', required: true, min: start })}${field('isBlocked', 'Availability', { options: [['true', 'Block this date'], ['false', 'Remove manual block']] })}</div>${field('blockedReason', 'Reason (private)', { maxLength: 500 })}<p class="small muted">A reserved day cannot be blocked or reopened manually.</p><p data-feedback hidden></p><button class="button secondary" type="submit">Update date</button></form>`;
        const section = $('#calendar-tools');
        $('#editor').prepend(section);
        const rangeRoot = document.createElement('div'); rangeRoot.id = 'host-calendar';
        section.querySelector('h2').after(rangeRoot);
        const rangeForm = document.createElement('form'); rangeForm.id = 'range-block-form'; rangeForm.className = 'stack';
        rangeForm.innerHTML = `<div class="form-grid">${field('first', 'First night', { type: 'date', required: true, min: start })}${field('last', 'Last night (included)', { type: 'date', required: true, min: start })}</div>${field('blockedReason', 'Reason for blocking (private)', { maxLength: 500 })}<p class="small muted">Reserved dates cannot be changed. Changes apply to every night in the selected range.</p><p data-feedback hidden></p><div class="actions"><button type="submit" class="button primary" value="block">Block dates</button><button type="submit" class="button secondary" value="reopen">Reopen dates</button></div>`;
        rangeRoot.after(rangeForm);
        const rangeCalendar = window.TTown.calendar(rangeRoot, { rentalId: id, zone: r.propertyTimeZone, host: true,
            onSelect(a, b) { rangeForm.elements.first.value = a; rangeForm.elements.last.value = b; }
        });
        for (const name of ['first', 'last']) rangeForm.elements[name].addEventListener('input', () =>
            rangeCalendar.setRange(rangeForm.elements.first.value, rangeForm.elements.last.value));
        let mode = 'block';
        rangeForm.addEventListener('submit', event => { mode = event.submitter?.value || 'block'; });
        bindForm(rangeForm, async (d, form) => {
            const count = (Date.parse(d.last) - Date.parse(d.first)) / 86400000 + 1;
            if (!Number.isInteger(count) || count < 1 || count > 365) throw new Error('Choose 1 to 365 nights, with the last night on or after the first.');
            const list = await api(`/rentals/${id}/availability?start=${d.first}&end=${addDays(d.last, 1)}`);
            if (list.some(day => day.availabilityStatus === 'Reserved')) throw new Error('This range contains reserved nights. Select a range without reservations.');
            let saved = 0;
            try {
                for (let day = d.first; day <= d.last; day = addDays(day, 1)) {
                    await api(`/rentals/${id}/availability/${day}`, { method: 'PUT', body: { isBlocked: mode === 'block', blockedReason: d.blockedReason } });
                    saved++;
                }
                notice($('[data-feedback]', form), `${saved} nights ${mode === 'block' ? 'blocked' : 'reopened'}.`, 'success');
            } catch (e) { throw new Error(`${saved} of ${count} nights updated. ${e.message} Review the calendar before retrying.`); }
            finally { await Promise.all([rangeCalendar.refresh(), days()]); }
        });
        async function days() {
            const f = $('#calendar-form'), a = f.elements.start.value, b = f.elements.end.value;
            const list = await api(`/rentals/${id}/availability?start=${a}&end=${b}`);
            if (selected !== id) return;
            $('#calendar-days').innerHTML = list.map(d => `<div class="calendar-day ${d.availabilityStatus === 'Available' ? '' : 'unavailable'}"><strong>${date(d.date)}</strong><br>${esc(d.availabilityStatus)}</div>`).join('');
        }
        bindForm($('#calendar-form'), days);
        bindForm($('#block-form'), async (d, form) => { await api(`/rentals/${id}/availability/${d.date}`, { method: 'PUT', body: { isBlocked: d.isBlocked === 'true', blockedReason: d.blockedReason } }); notice($('[data-feedback]', form), 'Availability updated.', 'success'); await Promise.all([days(), rangeCalendar.refresh()]); });
        await Promise.all([days(), rangeCalendar.ready]);
    }
    async function reservations(id, r, page = 1) {
        const result = await api(`/rentals/${id}/bookings?page=${page}&pageSize=5`);
        if (selected !== id) return;
        $('#host-bookings').innerHTML = result.items.length ? result.items.map(b => `<article class="panel booking-record" id="host-${esc(b.bookingId)}">Loading reservation…</article>`).join('') : '<p class="muted">Your guest reservations will appear here.</p>';
        await Promise.all(result.items.map(b => bookingRecord(b, $(`#host-${b.bookingId}`), true, r)));
        if (selected === id) pager($('#host-booking-pages'), result, page => reservations(id, r, page));
    }
    async function reviews(id) {
        const list = await all(`/rentals/${id}/reviews`);
        if (selected !== id) return;
        $('#host-reviews').innerHTML = list.length ? list.map(review => `<div data-review="${esc(review.reviewId)}">${reviewCard(review)}<form class="stack">${field(`response-${review.reviewId}`, 'Your response', { type: 'textarea', maxLength: 4000, value: review.hostResponse || '', required: true })}<p data-feedback hidden></p><button class="button secondary" type="submit">Save response</button></form></div>`).join('') : '<p class="muted">Reviews appear after guests complete their stays.</p>';
        for (const row of document.querySelectorAll('[data-review]')) bindForm($('form', row), async (_, form) => { await api(`/reviews/${row.dataset.review}/host-response`, { method: 'PUT', body: { hostResponse: $('textarea', form).value.trim() } }); await reviews(id); });
    }
    action($('#add-property'), () => edit(null));
    await refreshList();
    if (rentals.length) await edit(rentals[0].rentalId); else await edit(null);
});

window.TTown.owner = {  };
})();
