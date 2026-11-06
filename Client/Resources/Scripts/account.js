(() => {
'use strict';
window.TTown ||= {};
const { api, all, session, saveSession } = window.TTown.api;
const { $, esc, field, bindForm, action, money, date, empty, params, boot, notice, words } = window.TTown.ui;

function nextPage() {
    const target = new URL(params.get('next') || 'stays.html', location.href);
    const allowed = ['index.html', 'results.html', 'booking.html', 'stays.html', 'owner.html', 'account.html'];
    const directory = new URL('.', location.href);
    return target.protocol === directory.protocol && target.origin === directory.origin
        && new URL('.', target).href === directory.href
        && allowed.includes(target.pathname.split('/').pop()) ? target.href : 'stays.html';
}
async function login(email, password) {
    const result = await api('/auth/login', { method: 'POST', body: { email, password }, anonymous: true });
    saveSession(result); location.href = nextPage();
}
boot(async () => {
    if (!session()) {
        $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Welcome to T-Town</span><h1>Your next stay starts here.</h1><p>Save your favorites, plan a visit, or share a place of your own.</p></div><div class="auth-layout"><section class="panel"><h2>Welcome back</h2><form id="login-form" class="stack">${field('email', 'Email', { type: 'email', required: true, maxLength: 254, autocomplete: 'email' })}${field('password', 'Password', { type: 'password', required: true, maxLength: 128, autocomplete: 'current-password' })}<p data-feedback hidden></p><button class="button primary" type="submit">Sign in</button></form></section><section class="panel cream"><h2>Make yourself at home</h2><form id="register-form" class="stack"><div class="form-grid">${field('firstName', 'First name', { required: true, maxLength: 80, autocomplete: 'given-name' })}${field('lastName', 'Last name', { required: true, maxLength: 80, autocomplete: 'family-name' })}</div>${field('email', 'Email', { type: 'email', required: true, maxLength: 254, autocomplete: 'email' })}${field('password', 'Choose a password', { type: 'password', required: true, maxLength: 128, autocomplete: 'new-password', help: 'Use at least 12 characters.' })}<p data-feedback hidden></p><button class="button primary" type="submit">Create account</button></form></section></div>`;
        $('#register-form').elements.password.minLength = 12;
        bindForm($('#login-form'), d => login(d.email, d.password));
        bindForm($('#register-form'), async d => {
            await api('/auth/register', { method: 'POST', body: d, anonymous: true });
            notice($('[data-feedback]', $('#register-form')), 'Account created. Signing you in…', 'success');
            await login(d.email, d.password);
        });
        return;
    }
    const me = await api('/customers/me');
    $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Your account</span><h1>Good to see you, ${esc(me.firstName)}.</h1><p>${esc(me.email)} · Joined ${date(me.accountCreationDate)}</p></div><div class="stats"><div><strong>${me.totalBookings}</strong>Total bookings</div><div><strong>${money(me.totalAmountSpent)}</strong>Net simulated payments</div></div><div class="detail-layout"><section class="panel"><h2>The details that make it yours</h2><form id="profile-form" class="stack"><div class="form-grid">${field('firstName', 'First name', { value: me.firstName, required: true, maxLength: 80 })}${field('lastName', 'Last name', { value: me.lastName, required: true, maxLength: 80 })}${field('phoneNumber', 'Phone', { type: 'tel', value: me.phoneNumber, maxLength: 30 })}${field('preferredCommunicationMethod', 'Communication preference', { value: me.preferredCommunicationMethod, options: ['Email', 'Phone', ['InApp', 'In app']] })}${field('billingAddress', 'Billing address', { value: me.billingAddress, type: 'textarea', maxLength: 500, full: true })}${field('emergencyContact', 'Emergency contact', { value: me.emergencyContact, full: true })}</div><p data-feedback hidden></p><button class="button primary" type="submit">Save profile</button></form></section><section class="panel cream"><h2>Updates for you</h2><p class="small muted">In-app records only. No email or SMS is sent.</p><div id="notifications"></div></section></div><section class="listings"><h2>Places you’ve saved</h2><div id="favorites" class="property-grid"></div></section>`;
    bindForm($('#profile-form'), async (d, form) => { await api('/customers/me', { method: 'PATCH', body: d }); notice($('[data-feedback]', form), 'Profile updated.', 'success'); });
    async function favorites() {
        const list = await all('/customers/me/favorites');
        const rows = await Promise.all(list.map(async f => {
            try { return { f, rental: await api(`/rentals/${f.rentalId}`) }; }
            catch (e) { if (e.status === 404) return { f, rental: null }; throw e; }
        }));
        $('#favorites').innerHTML = rows.length ? rows.map(({ f, rental: r }) => `<article class="panel"><h3>${esc(r?.listingTitle || 'Listing no longer available')}</h3><p class="muted">${r ? `${esc(r.city)} · ${money(r.nightlyRate)} / night` : 'This host may have archived the rental.'}</p><div class="actions">${r ? `<a class="text-link" href="booking.html?id=${esc(f.rentalId)}">Explore stay</a>` : ''}<button type="button" class="link-button" data-remove="${esc(f.rentalId)}">Remove</button></div></article>`).join('') : empty('Keep your favorites close.', 'Save a rental from its detail page to find it here.', '<a class="text-link" href="results.html">Explore rentals →</a>');
        for (const button of document.querySelectorAll('[data-remove]')) action(button, async () => { await api(`/customers/me/favorites/${button.dataset.remove}`, { method: 'DELETE' }); await favorites(); });
    }
    const tasks = await Promise.allSettled([favorites(), all('/customers/me/notifications').then(list => {
        $('#notifications').innerHTML = list.length ? `<ul class="notification-list">${list.map(n => `<li>${esc(words(n.notificationType))}${n.bookingId ? ` <a class="text-link small" href="stays.html?booking=${esc(n.bookingId)}">View stay</a>` : ''}</li>`).join('')}</ul>` : '<p class="input-help">You’re all caught up. Booking updates will appear here.</p>';
    })]);
    const failure = tasks.find(t => t.status === 'rejected'); if (failure) throw failure.reason;
});

window.TTown.account = {  };
})();
