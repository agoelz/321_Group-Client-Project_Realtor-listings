(() => {
'use strict';
window.TTown ||= {};
const { api, apiBase, setBase, session, signOut } = window.TTown.api;

const $ = (selector, root = document) => root.querySelector(selector);
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
const date = value => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
const words = value => String(value || '').replace(/([a-z])([A-Z])/g, '$1 $2');
const badge = value => `<span class="badge">${esc(words(value))}</span>`;
const params = new URLSearchParams(location.search);
const guid = value => /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value || '');
function today(zone) { return new Intl.DateTimeFormat('en-CA', { timeZone: zone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
function addDays(value, count) { const d = new Date(`${value}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + count); return d.toISOString().slice(0, 10); }
function safeImage(value) { try { const url = /^\/api\/rental-images\/[a-f0-9]{32}\.jpg$/.test(value) ? new URL(value, apiBase()) : new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } }
function photo(url, caption = 'Rental photo', className = '') {
    return safeImage(url) ? `<img class="${esc(className)}" src="${esc(safeImage(url))}" alt="${esc(caption)}" loading="lazy" referrerpolicy="no-referrer">` : '<div class="photo-placeholder"><span aria-hidden="true">⌂</span><span>Make room for your next stay</span></div>';
}
function notice(target, text, type = 'error') {
    target.innerHTML = '';
    target.className = `notice ${type}`;
    target.setAttribute('role', type === 'error' ? 'alert' : 'status');
    target.textContent = text;
    target.hidden = !text;
}
function empty(title, text, link = '') { return `<div class="empty-results"><h3>${esc(title)}</h3><p>${esc(text)}</p>${link}</div>`; }
let fieldSequence = 0;
function field(name, label, { type = 'text', value = '', required = false, min, max, step, options, full = false, help, maxLength = 300, autocomplete, pattern } = {}) {
    const id = `${name}-${++fieldSequence}`;
    const attrs = `name="${esc(name)}" id="${esc(id)}" ${required ? 'required' : ''} ${min !== undefined ? `min="${esc(min)}"` : ''} ${max !== undefined ? `max="${esc(max)}"` : ''} ${step ? `step="${esc(step)}"` : ''} maxlength="${maxLength}" ${autocomplete ? `autocomplete="${esc(autocomplete)}"` : ''} ${help ? `aria-describedby="${esc(id)}-help"` : ''}`;
    let control = options ? `<select ${attrs}>${options.map(o => { const [v, title] = Array.isArray(o) ? o : [o, words(o)]; return `<option value="${esc(v)}" ${String(v) === String(value) ? 'selected' : ''}>${esc(title)}</option>`; }).join('')}</select>` : type === 'textarea' ? `<textarea ${attrs} rows="3">${esc(value)}</textarea>` : `<input ${attrs} type="${type}" value="${esc(value)}">`;
    if (pattern) control = control.replace('<input ', `<input pattern="${esc(pattern)}" title="${esc(help || label)}" `);
    return `<div class="search-field ${full ? 'booking-full' : ''}"><label for="${esc(id)}">${esc(label)}</label>${control}${help ? `<p class="input-help" id="${esc(id)}-help">${esc(help)}</p>` : ''}</div>`;
}
function values(form) {
    const data = {};
    for (const element of form.elements) {
        if (!element.name || element.disabled || ['submit', 'button', 'fieldset'].includes(element.type)) continue;
        data[element.name] = element.type === 'checkbox' ? element.checked : element.type === 'number' ? (element.value === '' ? null : Number(element.value)) : element.type === 'password' ? element.value : element.value.trim();
    }
    return data;
}
// Keep requests single-flight and render API errors beside the action that caused them.
function bindForm(form, handler) {
    // Validate here so every invalid field is marked, including fields in closed sections.
    form.noValidate = true;
    let attempted = false;
    const serverErrors = new Map();
    const controls = () => [...form.elements].filter(el => el.matches('input, select, textarea') && el.willValidate);
    function mark(el) {
        const blank = el.required && !['checkbox', 'radio'].includes(el.type) && !el.value.trim();
        const message = serverErrors.get(el) || (blank ? 'Please fill out this field.' : el.validationMessage);
        el.setAttribute('aria-invalid', message ? 'true' : 'false');
        let hint = el.parentElement.querySelector('[data-field-error]');
        if (message && !hint) {
            hint = document.createElement('p');
            hint.dataset.fieldError = '';
            hint.className = 'field-error';
            hint.id = `field-error-${++fieldSequence}`;
            el.insertAdjacentElement('afterend', hint);
            el.setAttribute('aria-describedby', [el.getAttribute('aria-describedby'), hint.id].filter(Boolean).join(' '));
        }
        if (hint) { hint.textContent = message; hint.hidden = !message; }
        return !message;
    }
    function validate() {
        const invalid = controls().filter(el => !mark(el));
        for (const el of invalid) {
            for (let parent = el.parentElement; parent && parent !== form; parent = parent.parentElement)
                if (parent.tagName === 'DETAILS') parent.open = true;
        }
        invalid[0]?.focus();
        return invalid.length === 0;
    }
    for (const eventName of ['input', 'change']) form.addEventListener(eventName, event => {
        serverErrors.delete(event.target);
        if (attempted) controls().forEach(mark);
    });
    form.addEventListener('reset', () => {
        attempted = false;
        serverErrors.clear();
        controls().forEach(el => el.removeAttribute('aria-invalid'));
        form.querySelectorAll('[data-field-error]').forEach(hint => { hint.hidden = true; });
    });
    form.addEventListener('submit', async event => {
        event.preventDefault();
        if (form.dataset.busy) return;
        attempted = true;
        const error = $('[data-feedback]', form) || $('#page-feedback');
        if (!validate()) { notice(error, 'Please correct the highlighted fields.'); return; }
        notice(error, '');
        form.dataset.busy = 'true';
        const buttons = [...form.querySelectorAll('button[type="submit"], button:not([type])')];
        buttons.forEach(b => b.disabled = true);
        try { await handler(values(form), form); }
        catch (e) {
            for (const [name, messages] of Object.entries(e.errors || {})) {
                const el = controls().find(el => el.name.toLowerCase() === name.toLowerCase());
                if (el) serverErrors.set(el, [].concat(messages).join(' '));
            }
            validate();
            notice(error, e.message);
        }
        finally { delete form.dataset.busy; buttons.forEach(b => b.disabled = false); }
    });
}
function action(button, handler, feedback = $('#page-feedback')) {
    button.addEventListener('click', async () => {
        if (button.disabled) return;
        button.disabled = true;
        try { await handler(); } catch (e) { notice(feedback, e.message); }
        finally { button.disabled = false; }
    });
}
function datePair(form, startName = 'start', endName = 'end', required = false) {
    const start = form.elements[startName], end = form.elements[endName];
    function validate() {
        end.min = start.value ? addDays(start.value, 1) : '';
        end.setCustomValidity((required || start.value || end.value) && (!start.value || !end.value || end.value <= start.value) ? 'Choose both dates, with checkout after check-in.' : '');
    }
    start.addEventListener('input', validate); end.addEventListener('input', validate); validate();
}
function signInLink(text = 'Sign in to continue') { return `<a class="button primary" href="account.html?next=${encodeURIComponent(location.pathname.split('/').pop() + location.search)}">${esc(text)}</a>`; }
async function requireAccount(container) {
    if (!session()) { container.innerHTML = empty('A little more personal.', 'Sign in or create an account to manage your stays and properties.', signInLink()); return null; }
    return api('/customers/me');
}
function pager(container, result, onPage) {
    const last = Math.max(1, Math.ceil(result.totalCount / result.pageSize));
    container.innerHTML = `<button class="button secondary" type="button" ${result.page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${result.page} of ${last}</span><button class="button secondary" type="button" ${result.page >= last ? 'disabled' : ''}>Next</button>`;
    const buttons = container.querySelectorAll('button');
    action(buttons[0], () => onPage(result.page - 1)); action(buttons[1], () => onPage(result.page + 1));
    container.hidden = last <= 1;
}
function priceBreakdown(b) {
    return `<dl class="price-breakdown"><div><dt>${b.numberOfNights} nights</dt><dd>${money(b.accommodationTotal)}</dd></div><div><dt>Cleaning</dt><dd>${money(b.cleaningFee)}</dd></div><div><dt>Taxes</dt><dd>${money(b.taxes)}</dd></div><div><dt>Security deposit</dt><dd>${money(b.securityDeposit)}</dd></div>${b.discounts ? `<div><dt>Discounts</dt><dd>−${money(b.discounts)}</dd></div>` : ''}<div class="total"><dt>Total · USD</dt><dd>${money(b.totalBookingAmount)}</dd></div></dl>`;
}
function reviewCard(r) {
    return `<article class="review"><div class="row"><strong>${r.overallRating} / 5</strong><span class="muted">${date(r.reviewSubmissionDate)}</span></div><p class="preserve">${esc(r.reviewComments || 'No written comments.')}</p><p class="small muted">Cleanliness ${r.cleanlinessRating} · Accuracy ${r.accuracyRating} · Communication ${r.communicationRating} · Location ${r.locationRating} · Value ${r.valueRating}</p>${r.hostResponse ? `<blockquote><strong>Host response</strong><p class="preserve">${esc(r.hostResponse)}</p></blockquote>` : ''}</article>`;
}
function mount() {
    const page = document.body.dataset.page;
    $('header').innerHTML = `<a class="brand" href="index.html"><span aria-hidden="true">⌂</span> T-Town Rentals</a><nav aria-label="Main navigation">${[['results.html', 'Explore', 'search'], ['stays.html', 'My stays', 'stays'], ['owner.html', 'Host dashboard', 'owner']].map(([href, label, key]) => `<a href="${href}" ${page === key ? 'aria-current="page"' : ''}>${label}</a>`).join('')}<a class="button owner-link" href="account.html" id="account-nav">${session() ? 'My account' : 'Sign in'}</a>${session() ? '<button type="button" class="link-button" id="sign-out">Sign out</button>' : ''}</nav>`;
    $('footer').innerHTML = `<div><a class="brand" href="index.html">T-Town Rentals</a><p>A place for your next chapter.</p></div><div><p>Course demo · Records reset when the service restarts.</p><button class="link-button" id="connection">Connection settings</button></div>`;
    $('#sign-out')?.addEventListener('click', () => { signOut(); location.href = 'index.html'; });
    window.addEventListener('session-expired', () => {
        $('#account-nav').textContent = 'Sign in';
        if (['owner', 'stays', 'account'].includes(page)) {
            $('#app').innerHTML = empty('Your session has ended.', 'Sign in again to continue. The service may have restarted.', signInLink());
        }
        notice($('#page-feedback'), 'Your session has ended. Sign in again to continue.');
    });
    $('#connection').addEventListener('click', () => {
        const dialog = $('#connection-dialog');
        dialog.innerHTML = `<form class="stack"><div class="row"><h2>Connection settings</h2><button type="button" class="link-button" data-close>Close</button></div><p class="muted">Use the address of your running rental API. Changing servers signs you out.</p>${field('apiAddress', 'API address', { type: 'url', value: apiBase(), required: true })}<p data-feedback hidden></p><button class="button primary" type="submit">Save connection</button></form>`;
        $('[data-close]', dialog).onclick = () => dialog.close();
        bindForm($('form', dialog), data => { setBase(data.apiAddress); location.reload(); });
        dialog.showModal();
    });
    document.addEventListener('error', event => { if (event.target.id === 'upload-preview') { event.target.hidden = true; return; } if (event.target instanceof HTMLImageElement) event.target.replaceWith(Object.assign(document.createElement('div'), { className: 'photo-placeholder', textContent: 'Photo unavailable' })); }, true);
}
async function boot(render) {
    mount();
    try { await render(); } catch (e) { notice($('#page-feedback'), e.message); if ($('#app').textContent.trim() === 'Loading…') $('#app').innerHTML = empty('Unable to load this page.', 'Check the service connection, then try again.', '<button class="button secondary" type="button" onclick="location.reload()">Try again</button>'); }
}

window.TTown.ui = { $, esc, money, date, words, badge, params, guid, today, addDays, safeImage, photo, notice, empty, field, values, bindForm, action, datePair, signInLink, requireAccount, pager, priceBreakdown, reviewCard, mount, boot };
})();
