// Single-page client: API, shared UI, calendars, address suggestions, views, and routing.
(() => {
  'use strict';

  // HTTP requests, token storage, and cancellation when the active view changes.
  function createApiClient(context) {
    const sessionKey = 'ttown.session';
    const baseKey = 'ttown.api';
    const defaultBase = location.protocol === 'https:' ? 'https://localhost:7057' : 'http://localhost:5291';
    const apiBase = () => localStorage.getItem(baseKey) || defaultBase;
    function setBase(value) {
        const url = new URL(value);
        if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Enter an HTTP(S) server address without credentials, a query, or a fragment.');
        if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use HTTPS for a remote server.');
        localStorage.setItem(baseKey, url.href.replace(/\/$/, ''));
        signOut();
    }
    function session() {
        try {
            const s = JSON.parse(sessionStorage.getItem(sessionKey));
            if (s && s.base === apiBase() && s.expires > Date.now()) return s;
        } catch { /* A damaged or expired session is treated as signed out. */ }
        sessionStorage.removeItem(sessionKey);
        return null;
    }
    function saveSession(login) {
        sessionStorage.setItem(sessionKey, JSON.stringify({ token: login.accessToken, expires: Date.now() + login.expiresIn * 1000, base: apiBase() }));
    }
    function signOut() { sessionStorage.removeItem(sessionKey); }
    class ApiError extends Error {
        constructor(message, status, errors) { super(message); this.status = status; this.errors = errors; }
    }
    async function api(path, { method = 'GET', body, signal, anonymous = false } = {}) {
        context.ensureActive();
        const headers = { Accept: 'application/json' };
        if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
        const auth = !anonymous && session();
        if (auth) headers.Authorization = `Bearer ${auth.token}`;
        let response;
        try {
            response = await fetch(`${apiBase()}/api${path}`, {
                method, headers, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
                signal: AbortSignal.any([context.controller.signal, signal || AbortSignal.timeout(20000)]), credentials: 'omit', cache: 'no-store'
            });
        } catch (error) {
            if (error.name === 'AbortError') throw error;
            throw new ApiError('Cannot reach the rental service. Start the API and check Connection settings below. For HTTPS, trust the development certificate first.', 0);
        }
        context.ensureActive();
        if (response.status === 204) return null;
        const data = await response.json().catch(() => null);
        context.ensureActive();
        if (!response.ok) {
            if (response.status === 401 && !anonymous) {
                signOut();
                window.dispatchEvent(new Event('session-expired'));
            }
            const details = data?.errors ? [...new Set(Object.values(data.errors).flat())].join(' ') : data?.detail || data?.title;
            throw new ApiError(response.status === 401 && auth ? 'Your session has ended. Sign in again to continue.' : details || `Request failed (${response.status}).`, response.status, data?.errors);
        }
        return data;
    }
    async function all(path) {
        const items = [];
        for (let page = 1; ; page++) {
            const result = await api(`${path}${path.includes('?') ? '&' : '?'}page=${page}&pageSize=100`);
            items.push(...result.items);
            if (!result.items.length || items.length >= result.totalCount) return items;
        }
    }

    return { defaultBase, apiBase, setBase, session, saveSession, signOut, ApiError, api, all };
  }

  // Escaped markup, form validation, shared navigation, and feedback.
  function createUI(context) {
    const { api, apiBase, setBase, session, signOut } = context.api;

    const $ = (selector, root = document) => { context.ensureActive(); return root.querySelector(selector); };
    const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
    const money = value => new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(value || 0);
    const date = value => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '—';
    const words = value => String(value || '').replace(/([a-z])([A-Z])/g, '$1 $2');
    const badge = value => `<span class="badge">${esc(words(value))}</span>`;
    const params = context.params;
    const guid = value => /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value || '');
    function today(zone) { return new Intl.DateTimeFormat('en-CA', { timeZone: zone || undefined, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()); }
    function addDays(value, count) { const d = new Date(`${value}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + count); return d.toISOString().slice(0, 10); }
    function safeImage(value) { try { const url = /^\/api\/rental-images\/[a-f0-9]{32}\.jpg$/.test(value) ? new URL(value, apiBase()) : new URL(value); return ['https:', 'http:'].includes(url.protocol) ? url.href : ''; } catch { return ''; } }
    function photo(url, caption = 'Rental photo', className = '') {
        return safeImage(url) ? `<img class="${esc(className)}" src="${esc(safeImage(url))}" alt="${esc(caption)}" loading="lazy" referrerpolicy="no-referrer">` : '<div class="photo-placeholder"><span aria-hidden="true">⌂</span><span>Make room for your next stay</span></div>';
    }
    function notice(target, text, type = 'error') {
        if (!context.isActive() || !target?.isConnected) return;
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
                if (!context.isActive() || e.name === 'AbortError') return;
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
            try { await handler(); } catch (e) { if (context.isActive() && e.name !== 'AbortError') notice(feedback, e.message); }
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
    function signInLink(text = 'Sign in to continue') { return `<a class="button primary" href="#/account?next=${encodeURIComponent(currentHash())}">${esc(text)}</a>`; }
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
      $('header').innerHTML = `<a class="brand" href="#/"><span aria-hidden="true">⌂</span> T-Town Rentals</a><nav aria-label="Main navigation">${[['#/search', 'Explore', 'search'], ['#/stays', 'My stays', 'stays'], ['#/owner', 'Host dashboard', 'owner']].map(([href, label, key]) => `<a href="${href}" ${page === key ? 'aria-current="page"' : ''}>${label}</a>`).join('')}<a class="button owner-link" href="#/account" id="account-nav">${session() ? 'My account' : 'Sign in'}</a>${session() ? '<button type="button" class="link-button" id="sign-out">Sign out</button>' : ''}</nav>`;
      $('footer').innerHTML = `<div><a class="brand" href="#/">T-Town Rentals</a><p>A place for your next chapter.</p></div><div><p>Course demo · Payments are simulated.</p><button class="link-button" id="connection">Connection settings</button></div>`;
      $('#sign-out')?.addEventListener('click', () => {
        signOut();
        navigate('#/');
      });
      // Build the connection-settings dialog on demand and save changes through api.setBase.
      $('#connection').addEventListener('click', () => {
        const dialog = $('#connection-dialog');
        dialog.innerHTML = `<form class="stack"><div class="row"><h2>Connection settings</h2><button type="button" class="link-button" data-close>Close</button></div><p class="muted">Use the address of your running rental API. Changing servers signs you out.</p>${field('apiAddress', 'API address', {
          type: 'url',
          value: apiBase(),
          required: true
        })}<p data-feedback hidden></p><button class="button primary" type="submit">Save connection</button></form>`;
        $('[data-close]', dialog).onclick = () => dialog.close();
        bindForm($('form', dialog), data => {
          setBase(data.apiAddress);
          dialog.close();
          navigate(currentHash(), {
            replace: true
          });
        });
        dialog.showModal();
      });
    }

    return { $, esc, money, date, words, badge, params, guid, today, addDays, safeImage, photo, notice, empty, field, values, bindForm, action, datePair, signInLink, requireAccount, pager, priceBreakdown, reviewCard, mount };
  }

  // Shared guest and host calendar with inclusive host ranges and exclusive checkout.
  function createCalendar(context) {
    const { api } = context.api;
    const { esc, today, addDays, notice } = context.ui;
    return function (root, { rentalId, zone, host = false, onSelect }) {
        const earliest = today(zone);
        let month = earliest.slice(0, 7) + '-01', anchor = null, finish = null, pending = false;
        let generation = 0, pointer = null, dragged = false, suppressClick = false;
        let statuses = new Map();
        const shiftMonth = (value, n) => {
            const d = new Date(value + 'T12:00:00Z'); d.setUTCMonth(d.getUTCMonth() + n);
            return d.toISOString().slice(0, 10);
        };
        root.classList.add('range-calendar');
        root.innerHTML = `<div class="row"><h3>${host ? 'Manage your dates' : 'Choose your stay'}</h3><div class="actions"><button type="button" data-prev aria-label="Previous month">&#8592;</button><button type="button" data-next aria-label="Next month">&#8594;</button></div></div>
            <p class="small">${host ? 'Click the first and last dates, or drag across dates. Both end dates are included.' : 'Click check-in and checkout, or drag between them. Checkout is not an occupied night.'}</p>
            <div class="calendar-legend"><span>Available</span><span class="blocked">Blocked</span><span class="reserved">Reserved</span><span class="selected">Selected</span></div>
            <div class="calendar-months"></div><p class="calendar-selection" aria-live="polite">Select dates.</p><p data-calendar-feedback hidden></p><button type="button" data-clear class="link-button">Clear selection</button>`;
        const grid = root.querySelector('.calendar-months'), feedback = root.querySelector('[data-calendar-feedback]');
        function paint() {
            const a = anchor && finish ? [anchor, finish].sort()[0] : anchor;
            const b = anchor && finish ? [anchor, finish].sort()[1] : anchor;
            for (const button of grid.querySelectorAll('[data-day]')) {
                const selected = !!a && button.dataset.day >= a && button.dataset.day <= b;
                button.classList.toggle('selected', selected);
                button.setAttribute('aria-pressed', String(selected));
            }
            root.querySelector('.calendar-selection').textContent = a ? `${a}${b !== a ? ` to ${b}` : ''}${pending ? ' — choose the end date' : host ? ' (inclusive)' : ' (check-in to checkout)'}` : 'Select dates.';
        }
        async function load() {
            const run = ++generation;
            grid.setAttribute('aria-busy', 'true'); grid.innerHTML = '<p>Loading availability…</p>';
            root.querySelector('[data-prev]').disabled = month <= earliest.slice(0, 7) + '-01';
            try {
                const days = await api(`/rentals/${rentalId}/availability?start=${month}&end=${shiftMonth(month, 2)}`);
                if (run !== generation || !root.isConnected) return;
                statuses = new Map(days.map(d => [d.date.slice(0, 10), d.availabilityStatus]));
                grid.innerHTML = [0, 1].map(offset => {
                    const first = shiftMonth(month, offset), end = shiftMonth(first, 1);
                    let cells = '<span></span>'.repeat(new Date(first + 'T12:00:00Z').getUTCDay());
                    for (let d = first; d < end; d = addDays(d, 1)) {
                        const status = statuses.get(d) || 'Unknown', past = d < earliest;
                        cells += `<button type="button" class="calendar-cell ${status.toLowerCase()}" data-day="${d}" ${past || status === 'Unknown' || (host && status === 'Reserved') ? 'disabled' : ''} aria-label="${d}, ${past ? 'Past date' : esc(status)}"><strong>${Number(d.slice(-2))}</strong><small>${past ? 'Past' : esc(status)}</small></button>`;
                    }
                    const title = new Date(first + 'T12:00:00Z').toLocaleDateString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' });
                    return `<section><h4>${title}</h4><div class="calendar-grid">${['Su','Mo','Tu','We','Th','Fr','Sa'].map(d => `<span class="weekday">${d}</span>`).join('')}${cells}</div></section>`;
                }).join('');
                notice(feedback, ''); paint();
            } catch (e) { if (run === generation) { grid.innerHTML = ''; notice(feedback, `${e.message} Use the month arrows to retry.`); } }
            finally { if (run === generation) grid.removeAttribute('aria-busy'); }
        }
        async function commit(a, b) {
            [a, b] = [a, b].sort();
            onSelect('', '');
            anchor = a; finish = b; pending = false; paint();
            const end = host ? addDays(b, 1) : b;
            const nights = (Date.parse(end) - Date.parse(a)) / 86400000;
            if (nights < 1 || nights > 365) { notice(feedback, 'Select a range of 1 to 365 nights.'); return; }
            const selection = `${a}/${b}`;
            try {
                const days = await api(`/rentals/${rentalId}/availability?start=${a}&end=${end}`);
                if (`${anchor}/${finish}` !== selection || !root.isConnected) return;
                if (days.some(d => host ? d.availabilityStatus === 'Reserved' : d.availabilityStatus !== 'Available')) {
                    notice(feedback, host ? 'Reserved dates cannot be changed. Select a range without reservations.' : 'This stay includes blocked or reserved nights. Choose another range.'); return;
                }
                await onSelect(a, host ? b : end);
                notice(feedback, host ? 'Range selected. Choose Block dates or Reopen dates below.' : 'Dates selected. Review your stay below.', 'success');
            } catch (e) { notice(feedback, e.message); }
        }
        function choose(d) {
            if (!pending) {
                if (!host && statuses.get(d) !== 'Available') { notice(feedback, 'That night is unavailable. Choose an available check-in date.'); return; }
                onSelect('', '');
                anchor = d; finish = null; pending = true; notice(feedback, ''); paint();
            } else commit(anchor, d);
        }
        grid.addEventListener('pointerdown', event => {
            const button = event.target.closest('[data-day]');
            if (!button || button.disabled || event.button !== 0) return;
            pointer = { id: event.pointerId, start: button.dataset.day }; dragged = false;
            grid.setPointerCapture(event.pointerId);
        });
        grid.addEventListener('pointermove', event => {
            if (!pointer || pointer.id !== event.pointerId) return;
            const button = document.elementFromPoint(event.clientX, event.clientY)?.closest('[data-day]');
            if (!button || !grid.contains(button) || button.disabled) return;
            if (button.dataset.day !== pointer.start) {
                dragged = true; anchor = pointer.start; finish = button.dataset.day; pending = false; paint();
            }
        });
        grid.addEventListener('pointerup', event => {
            if (!pointer) return;
            const start = pointer.start; pointer = null;
            if (grid.hasPointerCapture(event.pointerId)) grid.releasePointerCapture(event.pointerId);
            // Pointer capture retargets clicks to the grid, so handle pointer taps here too.
            suppressClick = true; setTimeout(() => { suppressClick = false; }, 0);
            if (dragged) commit(start, finish); else choose(start);
        });
        grid.addEventListener('pointercancel', () => { pointer = null; anchor = finish = null; pending = false; paint(); });
        grid.addEventListener('click', event => {
            const button = event.target.closest('[data-day]');
            if (!suppressClick && event.detail === 0 && button && !button.disabled) choose(button.dataset.day);
        });
        root.querySelector('[data-prev]').onclick = () => { month = shiftMonth(month, -1); load(); };
        root.querySelector('[data-next]').onclick = () => { month = shiftMonth(month, 1); load(); };
        root.querySelector('[data-clear]').onclick = () => { anchor = finish = null; pending = false; paint(); notice(feedback, ''); onSelect('', ''); };
        const ready = load();
        return { ready, refresh: load, setRange(a, b) { anchor = a || null; finish = b || null; pending = false; paint(); } };
    };
  }

  // Debounced address and city suggestions; cancel work when leaving the view.
  function createAddressAutocomplete(context) {
    return (form, cityOnly = false) => {
        const input = cityOnly ? form.elements.city : form.elements.streetAddress;
        const noun = cityOnly ? 'city' : 'address';
        const list = document.createElement('div'); list.id = `${input.id}-suggestions`; list.setAttribute('role', 'listbox'); list.hidden = true;
        list.className = 'address-suggestions';
        const status = document.createElement('p'); status.className = 'input-help'; status.setAttribute('role', 'status');
        status.textContent = `Type at least 3 characters for US ${noun} suggestions, or enter the ${noun} manually.`;
        const credit = document.createElement('p'); credit.className = 'input-help';
        credit.innerHTML = 'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
        input.after(list, status, credit);
        if (cityOnly) {
            const control = document.createElement('div'); control.className = 'city-autocomplete-control';
            input.before(control); control.append(input, list);
        }
        input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', list.id); input.setAttribute('aria-expanded', 'false'); input.autocomplete = 'off';
        let timer, controller, sequence = 0, items = [], active = -1, selecting = false;
        function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
        function cancel() { clearTimeout(timer); controller?.abort(); sequence++; close(); }
        function choose(index) {
            const item = items[index]; if (!item) return;
            cancel(); selecting = true;
            if (cityOnly) {
                input.value = item.label;
                input.dataset.selectedCity = item.city;
                input.dataset.selectedState = item.state;
                input.dispatchEvent(new Event('input', { bubbles: true }));
            } else for (const name of ['streetAddress', 'city', 'state', 'zipCode', 'latitude', 'longitude', 'propertyTimeZone']) {
                form.elements[name].value = item[name] ?? '';
                form.elements[name].dispatchEvent(new Event('input', { bubbles: true }));
            }
            selecting = false; status.textContent = cityOnly ? `Selected ${item.label}.` : 'Address filled. Review the fields and enter any apartment or unit separately.';
            input.focus();
        }
        input.addEventListener('input', () => {
            if (selecting) return;
            if (cityOnly) { delete input.dataset.selectedCity; delete input.dataset.selectedState; }
            cancel(); const run = sequence, text = input.value.trim();
            if (text.length < 3) { status.textContent = 'Type at least 3 characters for suggestions.'; return; }
            status.textContent = `Looking for ${cityOnly ? 'cities' : 'addresses'}...`;
            timer = setTimeout(async () => {
                controller = new AbortController();
                try {
                    const results = await context.api.api(`/locations/${cityOnly ? 'cities' : 'autocomplete'}?text=${encodeURIComponent(text)}`, { signal: controller.signal });
                    if (run !== sequence || !input.isConnected) return;
                    items = results; list.replaceChildren();
                    items.forEach((item, index) => {
                        const option = document.createElement('div'); option.id = `${list.id}-${index}`; option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false'); option.textContent = item.label;
                        option.addEventListener('pointerdown', e => e.preventDefault()); option.addEventListener('click', () => choose(index)); list.append(option);
                    });
                    list.hidden = !items.length; input.setAttribute('aria-expanded', String(!!items.length));
                    status.textContent = items.length ? `Choose a ${noun} suggestion. Use arrow keys and Enter, or click a suggestion.` : `No matching ${noun} suggestions. Keep typing or enter the field manually.`;
                } catch (e) { if (run === sequence && e.name !== 'AbortError') { close(); status.textContent = e.message + ` You can still enter the ${noun} manually.`; } }
            }, 350);
        });
        input.addEventListener('keydown', event => {
            if (event.key === 'Escape') { cancel(); return; }
            if (list.hidden) return;
            if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
                event.preventDefault(); active = (active + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
                [...list.children].forEach((el, i) => el.setAttribute('aria-selected', String(i === active)));
                input.setAttribute('aria-activedescendant', list.children[active].id);
            } else if (event.key === 'Enter' && active >= 0) { event.preventDefault(); choose(active); }
        });
        input.addEventListener('blur', cancel);
        context.controller.signal.addEventListener('abort', cancel, { once: true });
    };
  }

  // Manual filters, paginated listings, and optional AI search.
  function createSearchPage(context) {
    const { api } = context.api;
    const { $, esc, money, field, bindForm, datePair, empty, pager, params, photo, notice } = context.ui;

    const render = async () => {
        $('#app').innerHTML = `${document.body.dataset.page === 'search' ? '<div class="page-heading"><span class="eyebrow">Find your place</span><h1>A stay that feels like you.</h1><p>Explore available homes, choose your dates, and settle in.</p></div>' : ''}
            <section class="search-panel"><h2>Plan your stay</h2><form id="search-form" class="stack"><div class="search-fields">
            ${field('city', 'Where to?', { value: params.get('city') || '', maxLength: 100 })}${field('start', 'Check-in', { type: 'date', value: params.get('start') || '' })}${field('end', 'Check-out', { type: 'date', value: params.get('end') || '' })}${field('guests', 'Guests', { type: 'number', min: 1, max: 100, value: params.get('guests') || '' })}<button class="button primary" type="submit">Find a rental</button></div>
            <details><summary>Price & amenities</summary><div class="form-grid">${field('minPrice', 'Minimum nightly rate ($)', { type: 'number', min: 0, max: 1000000, step: '.01', value: params.get('minPrice') || '' })}${field('maxPrice', 'Maximum nightly rate ($)', { type: 'number', min: 0, max: 1000000, step: '.01', value: params.get('maxPrice') || '' })}</div><p class="input-help">Filters use the base nightly rate. Weekend rates, seasonal prices, and fees may vary.</p><div class="chips" id="amenity-filters"></div></details><p data-feedback hidden></p></form></section>
            <div class="row results-toolbar"><div><span class="eyebrow">Room to make memories</span><h2>Find your next getaway</h2></div><p id="result-count" class="muted" role="status"></p></div><div id="results" class="property-grid"></div><div id="pagination" class="pager"></div>`;
        const form = $('#search-form'); datePair(form);
        if (params.get('city') && params.get('state')) {
            form.elements.city.value = `${params.get('city')}, ${params.get('state')}`;
            form.elements.city.dataset.selectedCity = params.get('city');
            form.elements.city.dataset.selectedState = params.get('state');
        }
        context.addressAutocomplete(form, true);
        function selectedLocation() {
            const input = form.elements.city;
            return { city: input.dataset.selectedCity || input.value.trim(), state: input.dataset.selectedState || '' };
        }
        function scrollToListings(selector) {
            if (!context.isActive()) return;
            $(selector)?.scrollIntoView({
                behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth',
                block: 'start'
            });
        }
        let amenities = [];
        const aiPanel = document.createElement('section'); aiPanel.className = 'panel ai-search-panel';
        aiPanel.innerHTML = `<h2>Find a stay with AI</h2><p>Describe what matters to you. AI can add filters from your request. Your manual selections take precedence.</p><form id="ai-search-form" class="stack">${field('query', 'What are you looking for?', { type: 'textarea', required: true, maxLength: 1000, help: 'For example: a quiet place with laundry and room for a family. Include a city, nightly budget, guest count, or required amenities. Use exact dates with a year. Review the applied filters below.' })}<label class="check"><input type="checkbox" name="petsAllowed">Only properties that allow pets</label><p class="small muted">Your query and public listing details are sent to OpenAI. AI explanations may be imperfect; verify the listing before booking.</p><p data-feedback hidden></p><button type="submit" class="button primary">Find AI matches</button></form><p id="ai-notice" role="status"></p><p id="ai-applied-filters" role="status"></p><div id="ai-results" class="property-grid"></div>`;
        document.querySelector('.search-panel').after(aiPanel);
        let aiGeneration = 0;
        form.addEventListener('input', () => { aiGeneration++; $('#ai-applied-filters').textContent = ''; $('#ai-results').replaceChildren(); $('#ai-notice').textContent = 'Filters changed. Run AI search again to apply them.'; });
        bindForm($('#ai-search-form'), async data => {
            if (!form.reportValidity()) throw new Error('Correct the manual filters first.');
            const filters = new FormData(form), body = { query: data.query, petsAllowed: data.petsAllowed, amenityIds: filters.getAll('amenityIds') };
            for (const key of ['start', 'end']) if (filters.get(key)) body[key] = filters.get(key);
            const selected = selectedLocation();
            if (selected.city) body.city = selected.city;
            if (selected.state) body.state = selected.state;
            for (const key of ['guests', 'minPrice', 'maxPrice']) if (filters.get(key)) body[key] = Number(filters.get(key));
            const run = ++aiGeneration;
            $('#ai-applied-filters').textContent = ''; $('#ai-results').replaceChildren(); $('#ai-results').setAttribute('aria-busy', 'true'); $('#ai-notice').textContent = 'Finding and comparing matching stays...';
            try {
                const result = await api('/rentals/ai-search', { method: 'POST', body, signal: AbortSignal.timeout(50000) });
                if (run !== aiGeneration) return;
                $('#ai-notice').textContent = result.notice;
                const applied = result.appliedFilters || body;
                const labels = [];
                if (applied.city) labels.push(`City: ${applied.city}${applied.state ? ', ' + applied.state : ''}`);
                if (applied.start && applied.end) labels.push(`Stay: ${applied.start} to ${applied.end}`);
                if (applied.guests != null) labels.push(`Guests: ${applied.guests}`);
                if (applied.minPrice != null) labels.push(`Minimum nightly rate: ${money(applied.minPrice)}`);
                if (applied.maxPrice != null) labels.push(`Maximum nightly rate: ${money(applied.maxPrice)}`);
                if (applied.petsAllowed) labels.push('Pets allowed');
                for (const id of applied.amenityIds || []) {
                    const amenity = amenities.find(a => a.amenityId === id);
                    if (amenity) labels.push(amenity.name);
                }
                $('#ai-applied-filters').textContent = `Applied filters: ${labels.join('; ') || 'None'}. Manual selections take precedence; AI may add requirements from your request.`;
                const claims = items => items.map(c => `<li>${esc(c.text)}${c.evidence ? `<details><summary>Listing evidence</summary><q>${esc(c.evidence)}</q></details>` : ''}</li>`).join('');
                $('#ai-results').innerHTML = result.items.length ? result.items.map(hit => {
                    const r = hit.rental, link = new URLSearchParams({ id: r.rentalId });
                    for (const key of ['start', 'end', 'guests']) if (applied[key]) link.set(key, applied[key]);
                    return `<article class="property-card panel" data-ai-rental="${esc(r.rentalId)}"><h3>${esc(r.listingTitle)}</h3><p>${esc(r.city)}, ${esc(r.state)} &middot; ${money(r.nightlyRate)} / night &middot; Up to ${r.maximumGuests} guests</p><h4>Matches</h4><ul>${claims(hit.matches)}</ul><h4>Tradeoffs or unknowns</h4><ul>${claims(hit.caveats)}</ul><a class="button secondary" href="#/booking?${esc(link)}">View this property</a></article>`;
                }).join('') : '<p>No AI matches to show. Try fewer filters or use manual search.</p>';
                scrollToListings('#ai-results');
            } catch (e) { if (run === aiGeneration) { $('#ai-notice').textContent = 'Manual search remains available.'; throw e; } }
            finally { if (context.isActive()) $('#ai-results').removeAttribute('aria-busy'); }
        });
        let current = new URLSearchParams(params), generation = 0;
        async function load(page = 1, scrollToResults = false) {
            const run = ++generation;
            current.set('page', page); current.set('pageSize', '9');
            $('#result-count').textContent = 'Finding your next stay…';
            $('#results').setAttribute('aria-busy', 'true');
            try {
                const result = await api(`/rentals?${current}`);
                if (run !== generation) return;
                $('#result-count').textContent = `${result.totalCount} ${result.totalCount === 1 ? 'rental' : 'rentals'} found`;
                $('#results').innerHTML = result.items.length ? result.items.map(r => {
                    const query = new URLSearchParams({ id: r.rentalId });
                    for (const key of ['start', 'end', 'guests']) if (current.get(key)) query.set(key, current.get(key));
                    return `<article class="property-card" data-rental="${esc(r.rentalId)}"><div data-photo>${photo('')}</div><div class="property-details"><div class="row"><p>${esc(r.city)}, ${esc(r.state)}</p><span class="small">${r.averageRating == null ? 'New listing' : `★ ${r.averageRating}`}</span></div><h3>${esc(r.listingTitle)}</h3><p class="price">${money(r.nightlyRate)} <span>/ night</span></p><p class="property-facts">Up to ${r.maximumGuests} guests<br>${r.amenities.map(a => esc(a.name)).join(' · ') || 'A space to make your own'}</p><a class="button secondary booking-button" href="#/booking?${esc(query)}">Explore this stay →</a></div></article>`;
                }).join('') : empty('No stays found just yet.', 'Try a different city, fewer filters, or new dates. Hosts can publish the first rental from their dashboard.', '<a class="text-link" href="#/owner">Manage properties →</a>');
                pager($('#pagination'), result, page => load(page, true));
                if (scrollToResults) scrollToListings('#results');
                // Photos are optional; a missing image does not hide a valid listing.
                await Promise.allSettled(result.items.map(async r => {
                    const photos = await api(`/rentals/${r.rentalId}/photos?pageSize=1`);
                    if (run === generation && photos.items[0]) $(`[data-rental="${r.rentalId}"] [data-photo]`).innerHTML = photo(photos.items[0].imageUrl, photos.items[0].caption || r.listingTitle);
                }));
            } finally { if (context.isActive() && run === generation) $('#results').removeAttribute('aria-busy'); }
        }
        bindForm(form, async (_, f) => {
            current = new URLSearchParams();
            for (const [key, value] of new FormData(f)) if (String(value).trim()) current.append(key, value);
            const selected = selectedLocation();
            current.delete('city');
            if (selected.city) current.set('city', selected.city);
            if (selected.state) current.set('state', selected.state);
            if (current.has('minPrice') && current.has('maxPrice') && Number(current.get('minPrice')) > Number(current.get('maxPrice'))) throw new Error('Maximum price must be at least the minimum price.');
            const address = new URL(location.href);
            address.hash = `${currentHash().split('?')[0]}?${current}`;
            history.replaceState(null, '', address.href);
            await load(1, true);
        });
        const outcomes = await Promise.allSettled([
            load(Number(params.get('page')) || 1),
            api('/amenities?pageSize=100').then(result => { amenities = result.items; $('#amenity-filters').innerHTML = result.items.map(a => `<label class="check"><input type="checkbox" name="amenityIds" value="${esc(a.amenityId)}" ${params.getAll('amenityIds').includes(a.amenityId) ? 'checked' : ''}>${esc(a.name)}</label>`).join(''); })
        ]);
        const failure = outcomes.find(r => r.status === 'rejected');
        if (failure) { $('#result-count').textContent = 'Unable to load rentals'; notice($('#page-feedback'), failure.reason.message); }
    };

    return render;
  }

  // Registration, sign-in return routes, profile editing, favorites, and notifications.
  function createAccountPage(context) {
    const { api, all, session, saveSession } = context.api;
    const { $, esc, field, bindForm, action, money, date, empty, params, notice, words } = context.ui;

    function nextPage() {
        const target = params.get('next') || '#/stays';
        const path = target.split('?')[0].slice(1);
        return target.startsWith('#/') && Object.hasOwn(pages, path) && path !== '/account' ? target : '#/stays';
    }
    async function login(email, password) {
        const result = await api('/auth/login', { method: 'POST', body: { email, password }, anonymous: true });
        saveSession(result); navigate(nextPage());
    }
    const render = async () => {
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
            $('#favorites').innerHTML = rows.length ? rows.map(({ f, rental: r }) => `<article class="panel"><h3>${esc(r?.listingTitle || 'Listing no longer available')}</h3><p class="muted">${r ? `${esc(r.city)} · ${money(r.nightlyRate)} / night` : 'This host may have archived the rental.'}</p><div class="actions">${r ? `<a class="text-link" href="#/booking?id=${esc(f.rentalId)}">Explore stay</a>` : ''}<button type="button" class="link-button" data-remove="${esc(f.rentalId)}">Remove</button></div></article>`).join('') : empty('Keep your favorites close.', 'Save a rental from its detail page to find it here.', '<a class="text-link" href="#/search">Explore rentals →</a>');
            for (const button of document.querySelectorAll('[data-remove]')) action(button, async () => { await api(`/customers/me/favorites/${button.dataset.remove}`, { method: 'DELETE' }); await favorites(); });
        }
        const tasks = await Promise.allSettled([favorites(), all('/customers/me/notifications').then(list => {
            $('#notifications').innerHTML = list.length ? `<ul class="notification-list">${list.map(n => `<li>${esc(words(n.notificationType))}${n.bookingId ? ` <a class="text-link small" href="#/stays?booking=${esc(n.bookingId)}">View stay</a>` : ''}</li>`).join('')}</ul>` : '<p class="input-help">You’re all caught up. Booking updates will appear here.</p>';
        })]);
        const failure = tasks.find(t => t.status === 'rejected'); if (failure) throw failure.reason;
    };

    return render;
  }

  // Rental details, availability, price estimates, and reservation creation.
  function createBookingPage(context) {
    const { api, all, session } = context.api;
    const { $, esc, money, date, field, bindForm, action, datePair, params, photo, notice, guid, today, addDays, signInLink, reviewCard, pager } = context.ui;

    const render = async () => {
        const id = params.get('id');
        if (!guid(id)) throw new Error('Choose a rental from Explore to view its details.');
        const r = await api(`/rentals/${id}`);
        const start = params.get('start') || '', end = params.get('end') || '';
        document.title = `${r.listingTitle} | T-Town Rentals`;
        $('#app').innerHTML = `<div class="page-heading"><a class="text-link" href="#/search">← Explore rentals</a><h1>${esc(r.listingTitle)}</h1><p>${esc(r.city)}, ${esc(r.state)} · ${r.averageRating == null ? 'New listing' : `★ ${r.averageRating} · ${r.totalReviews} reviews`}</p></div><div class="detail-layout"><div class="stack"><div id="gallery" class="gallery">${photo('')}</div><section class="panel stack"><h2>A little space for you</h2><p>${r.maximumGuests} guests · ${r.numberOfBeds} beds · ${r.numberOfBathrooms} baths</p><p class="preserve">${esc(r.description)}</p><div class="chips">${r.amenities.map(a => `<span class="badge">${esc(a.name)}</span>`).join('')}</div><button class="button secondary" id="save-rental" type="button">Save to favorites</button></section><section class="panel stack"><h2>Good to know</h2><p>${esc(r.streetAddress)}${r.apartmentNumber ? `, ${esc(r.apartmentNumber)}` : ''}, ${esc(r.city)}, ${esc(r.state)} ${esc(r.zipCode)}</p><p>Check-in ${esc(r.checkInWindowStart.slice(0, 5))}–${esc(r.checkInWindowEnd.slice(0, 5))} · Checkout ${esc(r.checkOutWindowStart.slice(0, 5))}–${esc(r.checkOutWindowEnd.slice(0, 5))}<br><span class="small muted">Local property time · ${esc(r.propertyTimeZone)}</span></p><p>${r.minimumStayNights}–${r.maximumStayNights} nights per stay · ${r.petPolicy === 'Allowed' ? 'Pets welcome' : 'No pets'}</p><p>${r.cancellationPolicy === 'Flexible' ? 'Cancel before the check-in date for a full simulated refund.' : 'Nonrefundable: guest cancellations before check-in return only the security deposit.'}</p>${['houseRules', 'parkingAvailability', 'accessibilityAccommodations', 'smokingPolicy', 'quietHours', 'eventRestrictions', 'sleepingArrangements', 'nearbyAttractions', 'checkInMethod'].filter(key => r[key]).map(key => `<div><h3>${esc(key.replace(/([A-Z])/g, ' $1').replace(/^./, c => c.toUpperCase()))}</h3><p class="preserve">${esc(r[key])}</p></div>`).join('')}</section><section class="panel"><h2>From previous guests</h2><div id="reviews"></div><div id="review-pages" class="pager"></div></section></div>
            <aside class="panel cream stack"><h2>${money(r.nightlyRate)} <span class="small">/ night</span></h2><p class="muted">${r.instantBookingEnabled ? 'Instant confirmation when your dates are available.' : 'Send a reservation request for the host to confirm.'}</p><form id="booking-form" class="stack"><div class="form-grid">${field('checkInDate', 'Check-in', { type: 'date', required: true, value: start, min: today(r.propertyTimeZone) })}${field('checkOutDate', 'Check-out', { type: 'date', required: true, value: end })}${field('numberOfAdults', 'Adults', { type: 'number', required: true, min: 1, max: r.maximumGuests, value: Math.min(Number(params.get('guests')) || 1, r.maximumGuests) })}${field('numberOfChildren', 'Children', { type: 'number', required: true, min: 0, max: r.maximumGuests, value: 0 })}${field('numberOfInfants', 'Infants', { type: 'number', required: true, min: 0, max: r.maximumGuests, value: 0 })}${field('numberOfPets', 'Pets', { type: 'number', required: true, min: 0, max: r.petPolicy === 'Allowed' ? 10 : 0, value: 0 })}</div><p class="small muted">Infants count toward the ${r.maximumGuests}-guest limit. Checkout is not an occupied night.</p><button id="check-dates" type="button" class="button secondary">Check availability</button><div id="availability" aria-live="polite"></div><div id="estimate" class="small"></div>${field('specialRequests', 'Special requests (optional)', { type: 'textarea', maxLength: 2000 })}<label class="check"><input type="checkbox" name="guestConfirmation" required>I agree to the house rules, cancellation policy, and the price being calculated for this reservation.</label><p class="small muted">No real payment is taken. Review your exact booking total in My stays before making a simulated payment.</p><p data-feedback hidden></p>${session() ? `<button class="button primary" type="submit">${r.instantBookingEnabled ? 'Reserve this stay' : 'Request this stay'}</button>` : signInLink('Sign in to reserve')}</form></aside></div>`;
        const form = $('#booking-form'); datePair(form, 'checkInDate', 'checkOutDate', true);
        const calendarRoot = document.createElement('section');
        calendarRoot.id = 'booking-calendar'; calendarRoot.className = 'panel booking-calendar';
        document.querySelector('.detail-layout').before(calendarRoot);
        const bookingCalendar = context.calendar(calendarRoot, {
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
            navigate(`#/stays?booking=${booking.bookingId}&created=1`);
        });
        action($('#save-rental'), async () => {
            if (!session()) { navigate(`#/account?next=${encodeURIComponent(`#/booking?id=${id}`)}`); return; }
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
    };

    return render;
  }

  // Guest bookings and reservation cards shared with the host dashboard.
  function createStaysPage(context) {
    const { api, all } = context.api;
    const { $, esc, money, date, field, bindForm, action, empty, params, notice, requireAccount, priceBreakdown, badge, pager, guid, reviewCard } = context.ui;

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

    const render = async () => {
        if (!await requireAccount($('#app'))) return;
        $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Your travel notebook</span><h1>Good stays. Great memories.</h1><p>Your reservations, payments, and arrival details, all in one place.</p></div>${params.has('created') ? '<p class="notice success">Your reservation has been saved. Review the exact total below. Pending requests need host confirmation before payment.</p>' : ''}<div id="bookings" class="stack"></div><div id="booking-pages" class="pager"></div>`;
        async function load(page = 1) {
            const result = await api(`/bookings/mine?page=${page}&pageSize=5`);
            if (page === 1 && guid(params.get('booking')) && !result.items.some(b => b.bookingId === params.get('booking'))) result.items.unshift(await api(`/bookings/${params.get('booking')}`));
            $('#bookings').innerHTML = result.items.length ? result.items.map(b => `<article class="panel booking-record" id="booking-${esc(b.bookingId)}">Loading reservation…</article>`).join('') : empty('Your next trip is waiting.', 'When you reserve a rental, it will appear here.', '<a class="button primary" href="#/search">Find a stay</a>');
            await Promise.all(result.items.map(b => bookingRecord(b, $(`#booking-${b.bookingId}`))));
            pager($('#booking-pages'), result, load);
            if (params.get('booking')) document.getElementById(`booking-${params.get('booking')}`)?.scrollIntoView({ block: 'start' });
        }
        await load();
    };

    return { render, bookingRecord };
  }

  // Host profile, listing editor, uploads, calendar, and reservation management.
  function createOwnerPage(context) {
    const { api, all } = context.api;
    const { $, esc, field, bindForm, action, empty, notice, requireAccount, photo, today, addDays, date, reviewCard, pager } = context.ui;
    const { bookingRecord } = context.stays;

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

    const render = async () => {
        const account = await requireAccount($('#app')); if (!account) return;
        let host;
        try { host = await api('/hosts/me'); } catch (e) { if (e.status !== 403) throw e; }
        const hostForm = () => `<form id="host-form" class="stack"><div class="form-grid">${['firstName', 'lastName', 'email', 'phoneNumber'].map(name => field(name, ({ firstName: 'First name', lastName: 'Last name', email: 'Host email', phoneNumber: 'Phone' })[name], { value: host?.[name] ?? account[name], type: name === 'email' ? 'email' : 'text', required: name !== 'phoneNumber', maxLength: name === 'email' ? 254 : name === 'phoneNumber' ? 30 : 80 })).join('')}${field('hostDescription', 'About you as a host', { type: 'textarea', full: true, value: host?.hostDescription || '', maxLength: 2000 })}</div><p data-feedback hidden></p><button class="button primary" type="submit">${host ? 'Save host profile' : 'Create host profile'}</button></form>`;
        $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">A warm welcome starts with you</span><h1>Your hosting, all in one place.</h1><p>Create a space worth staying in. Manage listings, availability, and guest reservations.</p></div><details class="panel" ${host ? '' : 'open'}><summary>${host ? 'Your host profile' : 'Let’s set up your host profile'}</summary>${hostForm()}</details><div id="dashboard" class="owner-dashboard"></div>`;
        bindForm($('#host-form'), async (data, form) => {
            const isNew = !host;
            host = await api(host ? `/hosts/${host.hostId}` : '/hosts', { method: host ? 'PATCH' : 'POST', body: data });
            if (isNew) navigate(currentHash(), { replace: true }); else notice($('[data-feedback]', form), 'Host profile updated.', 'success');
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
            $('#editor').innerHTML = `<section class="panel"><div class="row"><h2>${id ? 'Edit your listing' : 'Create a new listing'}</h2>${id ? `<a class="text-link" href="#/booking?id=${esc(id)}">View listing</a>` : ''}</div><form id="rental-form" class="stack">${groups.map(([title, fields], i) => `<details ${i === 0 ? 'open' : ''}><summary>${title}</summary><div class="form-grid">${fields.map(([name, label, options]) => field(name, label, { ...options, value: data[name] ?? options.value ?? '' })).join('')}</div></details>`).join('')}<label class="check"><input type="checkbox" name="instantBookingEnabled" ${r.instantBookingEnabled !== false ? 'checked' : ''}>Instant booking (otherwise you must confirm each request)</label><fieldset><legend>Amenities</legend><div class="chips">${amenities.map(a => `<label class="check"><input type="checkbox" data-amenity value="${esc(a.amenityId)}" ${r.amenities?.some(item => item.amenityId === a.amenityId) ? 'checked' : ''}>${esc(a.name)}</label>`).join('')}</div></fieldset><details><summary>Seasonal rates</summary><p class="small muted">Overrides nightly and weekend rates. End dates are exclusive; ranges may not overlap.</p><div id="seasons"></div><button id="add-season" type="button" class="link-button">+ Add seasonal rate</button></details><p class="small muted">Optional numeric fields left blank stay unchanged when editing. To hide a listing without losing booking history, choose Draft or Archive.</p><p data-feedback hidden></p><div class="actions"><button type="submit" class="button primary">${id ? 'Save changes' : 'Create listing'}</button>${id ? '<button type="button" class="button danger" id="archive">Archive listing</button>' : ''}</div></form></section>${id ? '<section class="panel stack" id="media-tools"></section><section class="panel stack" id="calendar-tools"></section><section class="panel stack"><h2>Reservations</h2><p class="small muted">Confirm requests, record paid guest check-ins, and complete stays after checkout. Date and payment requirements are checked by the service.</p><div id="host-bookings" class="stack"></div><div id="host-booking-pages" class="pager"></div></section><section class="panel"><h2>Guest reviews</h2><div id="host-reviews"></div></section>' : ''}`;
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
            context.addressAutocomplete(form);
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
            context.controller.signal.addEventListener('abort', () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, { once: true });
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
            const rangeCalendar = context.calendar(rangeRoot, { rentalId: id, zone: r.propertyTimeZone, host: true,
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
    };

    return render;
  }

  // Routes use the URL hash so links and refreshes also work from file:// without a server rewrite.
  const pages = {
    '/': {
      name: 'home',
      title: 'Find your next stay',
      create: createSearchPage
    },
    '/search': {
      name: 'search',
      title: 'Explore rentals',
      create: createSearchPage
    },
    '/account': {
      name: 'account',
      title: 'Your account',
      create: createAccountPage
    },
    '/booking': {
      name: 'booking',
      title: 'Your next stay',
      create: createBookingPage
    },
    '/stays': {
      name: 'stays',
      title: 'My stays',
      create: context => context.stays.render
    },
    '/owner': {
      name: 'owner',
      title: 'Host dashboard',
      create: createOwnerPage
    }
  };
  let activeContext;
  const currentHash = () => location.hash.startsWith('#/') ? location.hash : '#/';
  function navigate(hash, {
    replace = false
  } = {}) {
    const destination = hash.startsWith('#/') ? hash : '#/';
    if (destination !== location.hash) {
      history[replace ? 'replaceState' : 'pushState'](null, '', destination);
    }
    void renderRoute();
  }
  async function renderRoute({
    sessionExpired = false
  } = {}) {
    activeContext?.controller.abort();
    const hash = currentHash().slice(1);
    const question = hash.indexOf('?');
    const routePath = question < 0 ? hash : hash.slice(0, question);
    const page = Object.hasOwn(pages, routePath) ? pages[routePath] : null;
    const controller = new AbortController();
    const context = {
      controller,
      page: page?.name || 'not-found',
      params: new URLSearchParams(question < 0 ? '' : hash.slice(question + 1)),
      isActive: () => activeContext === context && !controller.signal.aborted,
      ensureActive: () => {
        if (!context.isActive()) throw new DOMException('Page navigation cancelled this operation.', 'AbortError');
      }
    };
    activeContext = context;
    context.api = createApiClient(context);
    context.ui = createUI(context);
    context.stays = createStaysPage(context);
    context.calendar = createCalendar(context);
    context.addressAutocomplete = createAddressAutocomplete(context);
    const app = document.getElementById('app');
    const feedback = document.getElementById('page-feedback');
    document.body.dataset.page = context.page;
    document.title = `${page?.title || 'Page not found'} | T-Town Rentals`;
    document.getElementById('hero').replaceChildren(...(context.page === 'home' ? [document.getElementById('home-hero').content.cloneNode(true)] : []));
    app.textContent = 'Loading…';
    app.setAttribute('aria-busy', 'true');
    context.ui.notice(feedback, '');
    const dialog = document.getElementById('connection-dialog');
    if (dialog.open) dialog.close();
    context.ui.mount();
    app.focus({
      preventScroll: true
    });
    window.scrollTo(0, 0);
    try {
      if (!page) {
        app.innerHTML = context.ui.empty('Page not found.', 'Choose a page from the navigation.', '<a class="button primary" href="#/">Go home</a>');
      } else if (sessionExpired && ['owner', 'stays', 'account'].includes(context.page)) {
        app.innerHTML = context.ui.empty('Your session has ended.', 'Sign in again to continue. The service may have restarted.', context.ui.signInLink());
      } else {
        await page.create(context)();
      }
      if (sessionExpired) context.ui.notice(feedback, 'Your session has ended. Sign in again to continue.');
    } catch (error) {
      if (!context.isActive() || error.name === 'AbortError') return;
      context.ui.notice(feedback, error.message);
      if (app.textContent.trim() === 'Loading…') {
        app.innerHTML = context.ui.empty('Unable to load this page.', 'Check the service connection, then try again.', '<button class="button secondary" type="button" data-retry>Try again</button>');
      }
    } finally {
      if (context.isActive()) app.removeAttribute('aria-busy');
    }
  }

  // Install global listeners once; view-specific handlers disappear with their old DOM elements.
  window.addEventListener('hashchange', () => void renderRoute());
  window.addEventListener('session-expired', () => void renderRoute({
    sessionExpired: true
  }));
  document.addEventListener('click', event => {
    if (!(event.target instanceof Element)) return;
    if (event.target.closest('[data-retry]')) {
      void renderRoute();
      return;
    }
    const link = event.target.closest('a');
    if (!link || event.button !== 0 || event.ctrlKey || event.metaKey || event.shiftKey || event.altKey || link.target || link.hasAttribute('download')) return;
    if (link.hasAttribute('data-focus-app') || link.getAttribute('href') === '#app') {
      event.preventDefault();
      document.getElementById('app').focus();
      document.getElementById('search-form')?.scrollIntoView();
    } else if (link.getAttribute('href')?.startsWith('#/')) {
      event.preventDefault();
      navigate(link.getAttribute('href'));
    }
  });
  document.addEventListener('error', event => {
    if (event.target.id === 'upload-preview') { event.target.hidden = true; return; }
    if (event.target instanceof HTMLImageElement) event.target.replaceWith(Object.assign(document.createElement('div'), {
      className: 'photo-placeholder',
      textContent: 'Photo unavailable'
    }));
  }, true);
  void renderRoute();
})();
