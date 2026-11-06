(() => {
'use strict';
window.TTown ||= {};
const { api, all } = window.TTown.api;
const { $, esc, money, date, field, bindForm, action, empty, params, boot, notice, requireAccount, priceBreakdown, badge, pager, guid, reviewCard } = window.TTown.ui;

async function bookingRecord(b, container, host = false, rental = null) {
    const payments = await all(`/bookings/${b.bookingId}/payments`);
    let r = rental;
    if (!r) { try { r = await api(`/rentals/${b.rentalId}`); } catch (e) { if (e.status !== 404) throw e; } }
    const netPaid = payments.filter(p => ['Succeeded', 'Refunded', 'PartiallyRefunded'].includes(p.paymentStatus)).reduce((sum, p) => sum + p.paymentAmount - p.refundAmount, 0);
    container.innerHTML = `<div class="row"><div><span class="eyebrow">${host ? 'Guest reservation' : 'Your reservation'}</span><h2>${esc(r?.listingTitle || 'Archived rental')}</h2><p>${date(b.checkInDate)} → ${date(b.checkOutDate)} · ${b.numberOfGuests} guests</p></div>${badge(b.bookingStatus)}</div><p class="small muted">Reservation ${esc(b.bookingId)}</p><div class="split"><div>${priceBreakdown(b)}<p class="small muted">${esc(b.cancellationPolicy)} cancellation policy · Prices saved at booking.</p></div><div class="stack"><p>${b.numberOfAdults} adults · ${b.numberOfChildren} children · ${b.numberOfInfants} infants · ${b.numberOfPets} pets</p>${b.specialRequests ? `<p class="preserve"><strong>Special requests</strong><br>${esc(b.specialRequests)}</p>` : ''}<p>Check-in: ${b.checkInCompletionStatus ? 'Complete' : 'Not completed'}<br>Check-out: ${b.checkOutCompletionStatus ? 'Complete' : 'Not completed'}</p>${b.cancellationReason ? `<p class="preserve">Cancellation: ${esc(b.cancellationReason)}</p>` : ''}<p><strong>Net simulated payments: ${money(netPaid)}</strong></p></div></div><p data-feedback hidden></p><div class="actions" data-actions></div><div data-extra class="stack"></div><details><summary>Payment history (${payments.length})</summary>${payments.length ? `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Status</th><th>Amount</th><th>Refund</th></tr></thead><tbody>${payments.map(p => `<tr><td>${date(p.paymentDate)}</td><td>${esc(p.paymentStatus)}</td><td>${money(p.paymentAmount)}</td><td>${money(p.refundAmount)}</td></tr>`).join('')}</tbody></table></div><p class="small muted">All transactions are simulated. No real funds moved.</p>` : '<p class="muted">No payment attempts yet.</p>'}</details>`;
    const feedback = $('[data-feedback]', container), actions = $('[data-actions]', container), extra = $('[data-extra]', container);
    const refresh = async () => bookingRecord(await api(`/bookings/${b.bookingId}`), container, host, r);
    const add = (label, handler, className = 'secondary') => {
        const button = document.createElement('button'); button.type = 'button'; button.className = `button ${className}`; button.textContent = label; actions.append(button); action(button, handler, feedback);
    };
    if (!host && b.bookingStatus === 'Confirmed' && netPaid < b.totalBookingAmount - .001) {
        add('Make simulated payment', async () => {
            if (!confirm(`Record a simulated payment of ${money(b.totalBookingAmount - netPaid)}? No real funds will move.`)) return;
            await api(`/bookings/${b.bookingId}/payments`, { method: 'POST', body: { paymentMethod: 'Simulated', currency: 'USD', simulateFailure: false } }); await refresh();
        }, 'primary');
        add('Test failed payment', async () => { await api(`/bookings/${b.bookingId}/payments`, { method: 'POST', body: { simulateFailure: true } }); await refresh(); });
    }
    if (['Pending', 'Confirmed'].includes(b.bookingStatus)) {
        add('Cancel reservation', () => {
            extra.innerHTML = `<form class="panel stack" data-cancel>${field('reason', 'Why are you cancelling?', { type: 'textarea', required: true, maxLength: 1000 })}<p class="small">Cancellation is available before the check-in date. ${host || b.cancellationPolicy === 'Flexible' ? 'Successful simulated payments will be fully refunded.' : 'Only the security deposit will be refunded.'}</p><p data-feedback hidden></p><button class="button danger" type="submit">Confirm cancellation</button></form>`;
            bindForm($('[data-cancel]', extra), async data => { await api(`/bookings/${b.bookingId}/cancel`, { method: 'POST', body: data }); await refresh(); });
        });
    }
    if (host) {
        const transitions = b.bookingStatus === 'Pending' ? ['Confirm'] : b.bookingStatus === 'Confirmed' ? (b.checkInCompletionStatus ? ['Complete'] : ['CheckIn', 'NoShow']) : [];
        for (const transition of transitions) add(({ Confirm: 'Confirm request', CheckIn: 'Record check-in', Complete: 'Complete stay', NoShow: 'Record no-show' })[transition], async () => {
            if (!confirm(`Apply “${transition}” to this reservation? The service will check date and payment eligibility.`)) return;
            await api(`/bookings/${b.bookingId}/transitions`, { method: 'POST', body: { action: transition } }); await refresh();
        });
    }
    if (!host && b.bookingStatus === 'Confirmed') add('Arrival instructions', async () => {
        const details = await api(`/rentals/${b.rentalId}/private`);
        extra.innerHTML = `<div class="panel cream"><h3>Arrival instructions</h3><p class="preserve">${esc(details.accessInstructions || 'Contact your host for arrival details.')}</p></div>`;
    });
    if (!host && b.bookingStatus === 'Completed') add('Review your stay', async () => {
        const list = await all(`/rentals/${b.rentalId}/reviews`), existing = list.find(review => review.bookingId === b.bookingId);
        extra.innerHTML = `<form class="panel stack" data-review><h3>${existing ? 'Edit your comments' : 'How was your stay?'}</h3>${existing ? reviewCard(existing) : `<div class="form-grid">${['Overall', 'Cleanliness', 'Accuracy', 'Communication', 'Location', 'Value'].map(name => field(`${name.toLowerCase()}Rating`, name, { options: [['', 'Choose rating'], ...[1, 2, 3, 4, 5].map(n => [n, `${n} / 5`])], required: true })).join('')}</div>`}${field('reviewComments', 'Comments', { type: 'textarea', value: existing?.reviewComments || '', maxLength: 4000, required: Boolean(existing) })}<p data-feedback hidden></p><button class="button primary" type="submit">${existing ? 'Save comments' : 'Submit review'}</button></form>`;
        bindForm($('[data-review]', extra), async data => {
            for (const key of Object.keys(data)) if (key.endsWith('Rating')) data[key] = Number(data[key]);
            await api(existing ? `/reviews/${existing.reviewId}` : `/bookings/${b.bookingId}/review`, { method: existing ? 'PATCH' : 'POST', body: data });
            await refresh(); notice($('[data-feedback]', container), 'Your review has been saved.', 'success');
        });
    });
}

if (document.body.dataset.page === 'stays') boot(async () => {
    if (!await requireAccount($('#app'))) return;
    $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Your travel notebook</span><h1>Good stays. Great memories.</h1><p>Your reservations, payments, and arrival details, all in one place.</p></div>${params.has('created') ? '<p class="notice success">Your reservation has been saved. Review the exact total below. Pending requests need host confirmation before payment.</p>' : ''}<div id="bookings" class="stack"></div><div id="booking-pages" class="pager"></div>`;
    async function load(page = 1) {
        const result = await api(`/bookings/mine?page=${page}&pageSize=5`);
        if (page === 1 && guid(params.get('booking')) && !result.items.some(b => b.bookingId === params.get('booking'))) result.items.unshift(await api(`/bookings/${params.get('booking')}`));
        $('#bookings').innerHTML = result.items.length ? result.items.map(b => `<article class="panel booking-record" id="booking-${esc(b.bookingId)}">Loading reservation…</article>`).join('') : empty('Your next trip is waiting.', 'When you reserve a rental, it will appear here.', '<a class="button primary" href="results.html">Find a stay</a>');
        await Promise.all(result.items.map(b => bookingRecord(b, $(`#booking-${b.bookingId}`))));
        pager($('#booking-pages'), result, load);
        if (params.get('booking')) document.getElementById(`booking-${params.get('booking')}`)?.scrollIntoView({ block: 'start' });
    }
    await load();
});

window.TTown.stays = { bookingRecord };
})();
