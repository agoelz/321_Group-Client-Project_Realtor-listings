// Single-page client: routing, API access, shared UI, then each page's renderer.
(() => {
  'use strict';

  function createApiClient(routeSignal) {
    // Use separate browser storage keys for the login session and preferred API server.
    const sessionKey = 'ttown.session';
    const baseKey = 'ttown.api';

    // Choose the local development API address to match the page's HTTP/HTTPS context.
    const defaultBase = location.protocol === 'https:' ? 'https://localhost:7057' : 'http://localhost:5291';
    const apiBase = () => localStorage.getItem(baseKey) || defaultBase;

    // Validate a new server address, persist it, and sign out so a token is not reused for another server.
    function setBase(value) {
      const url = new URL(value);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash) throw new Error('Enter an HTTP(S) server address without credentials, a query, or a fragment.');
      if (url.protocol === 'http:' && !['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)) throw new Error('Use HTTPS for a remote server.');
      localStorage.setItem(baseKey, url.href.replace(/\/$/, ''));
      signOut();
    }

    // Read this tab's login only when it belongs to the selected server and has not expired.
    function session() {
      try {
        const savedSession = JSON.parse(sessionStorage.getItem(sessionKey));
        if (savedSession && savedSession.base === apiBase() && savedSession.expires > Date.now()) return savedSession;
      } catch {/* A damaged or expired session is treated as signed out. */}
      sessionStorage.removeItem(sessionKey);
      return null;
    }

    // Convert the API's seconds-to-expiration to a timestamp in milliseconds and save the protected token.
    function saveSession(login) {
      sessionStorage.setItem(sessionKey, JSON.stringify({
        token: login.accessToken,
        expires: Date.now() + login.expiresIn * 1000,
        base: apiBase()
      }));
    }

    // Remove the local session; this does not revoke the token at the server.
    function signOut() {
      sessionStorage.removeItem(sessionKey);
    }

    // Keep an HTTP status alongside the message so pages can handle cases such as 403/404 differently.
    class ApiError extends Error {
      constructor(message, status) {
        super(message);
        this.status = status;
      }
    }

    // Central request helper. Callers supply a path and optionally a method/body/cancellation signal.
    async function api(path, {
      method = 'GET',
      body,
      signal,
      anonymous = false
    } = {}) {
      // Ask for JSON responses; label the request as JSON only when a body is present.
      routeSignal?.throwIfAborted();
      const headers = {
        Accept: 'application/json'
      };
      if (body !== undefined) headers['Content-Type'] = 'application/json';
      // Attach the saved bearer token unless this is explicitly an anonymous request (such as login).
      const auth = !anonymous && session();
      if (auth) headers.Authorization = `Bearer ${auth.token}`;
      let response;
      try {
        // Build the full /api URL and serialize the request DTO as JSON. Use a 20-second default timeout.
        // Authentication is in the header, so browser cookies are omitted.
        response = await fetch(`${apiBase()}/api${path}`, {
          method,
          headers,
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: AbortSignal.any([routeSignal, signal, AbortSignal.timeout(20000)].filter(Boolean)),
          credentials: 'omit',
          cache: 'no-store'
        });
      } catch (error) {
        if (error.name === 'AbortError') throw error;
        throw new ApiError('Cannot reach the rental service. Start the API and check Connection settings below. For HTTPS, trust the development certificate first.', 0);
      }
      // A successful delete may have no body; do not try to parse empty content as JSON.
      routeSignal?.throwIfAborted();
      if (response.status === 204) return null;
      const data = await response.json().catch(() => null);
      routeSignal?.throwIfAborted();
      // Convert failed HTTP responses into exceptions consumed by the active page and shared form handlers.
      if (!response.ok) {
        // Clear a rejected session and notify the shared UI so private pages stop displaying account data.
        if (response.status === 401 && !anonymous) {
          signOut();
          window.dispatchEvent(new Event('session-expired'));
        }
        // Flatten field-validation errors, or use the API's ProblemDetails explanation.
        const details = data?.errors ? [...new Set(Object.values(data.errors).flat())].join(' ') : data?.detail || data?.title;
        throw new ApiError(response.status === 401 && auth ? 'Your session has ended. Sign in again to continue.' : details || `Request failed (${response.status}).`, response.status);
      }
      return data;
    }

    // Collect every page for screens needing a complete list, stopping once TotalCount is reached.
    async function all(path) {
      const items = [];
      for (let page = 1;; page++) {
        const result = await api(`${path}${path.includes('?') ? '&' : '?'}page=${page}&pageSize=100`);
        items.push(...result.items);
        if (!result.items.length || items.length >= result.totalCount) return items;
      }
    }
    return {
      defaultBase,
      apiBase,
      setBase,
      session,
      saveSession,
      signOut,
      ApiError,
      api,
      all
    };
  }
  function createUI(context) {
    const {
      api,
      apiBase,
      setBase,
      session,
      signOut
    } = context.api;

    // Short form of querySelector; an optional root limits the search to a form/card/dialog.
    const $ = (selector, root = document) => {
      context.ensureActive();
      return root.querySelector(selector);
    };

    // Escape untrusted text before interpolating it into HTML, including attribute values.
    const esc = value => String(value ?? '').replace(/[&<>"']/g, character => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;'
    })[character]);

    // Presentation helpers format currency, calendar dates, enum labels, and status badges.
    const money = value => new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: 'USD'
    }).format(value || 0);

    // Use local noon for a date-only label so parsing it does not shift the displayed calendar day.
    const date = value => value ? new Date(`${value.slice(0, 10)}T12:00:00`).toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    }) : '—';
    const words = value => String(value || '').replace(/([a-z])([A-Z])/g, '$1 $2');
    const badge = value => `<span class="badge">${esc(words(value))}</span>`;

    // Read URL query parameters such as rental ID, selected dates, and post-login destination.
    const params = context.params;

    // Check GUID text format before constructing a resource request from a URL parameter.
    const guid = value => /^[a-f\d]{8}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{4}-[a-f\d]{12}$/i.test(value || '');

    // Format today in the property's time zone when provided.
    function today(zone) {
      return new Intl.DateTimeFormat('en-CA', {
        timeZone: zone || undefined,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit'
      }).format(new Date());
    }

    // Use UTC date arithmetic to avoid daylight-saving clock changes when adding calendar days.
    function addDays(value, count) {
      const calendarDate = new Date(`${value}T12:00:00Z`);
      calendarDate.setUTCDate(calendarDate.getUTCDate() + count);
      return calendarDate.toISOString().slice(0, 10);
    }

    // Accept only absolute HTTP(S) image URLs; invalid/unsupported URLs become an empty string.
    function safeImage(value) {
      try {
        const url = new URL(value);
        return ['https:', 'http:'].includes(url.protocol) ? url.href : '';
      } catch {
        return '';
      }
    }

    // Render a lazy-loading image with escaped values, or a standard missing-photo placeholder.
    function photo(url, caption = 'Rental photo', className = '') {
      return safeImage(url) ? `<img class="${esc(className)}" src="${esc(safeImage(url))}" alt="${esc(caption)}" loading="lazy" referrerpolicy="no-referrer">` : '<div class="photo-placeholder"><span aria-hidden="true">⌂</span><span>Make room for your next stay</span></div>';
    }

    // Replace feedback with plain text and an accessible alert/status role; empty feedback is hidden.
    function notice(target, text, type = 'error') {
      if (!context.isActive() || !target) return;
      target.innerHTML = '';
      target.className = `notice ${type}`;
      target.setAttribute('role', type === 'error' ? 'alert' : 'status');
      target.textContent = text;
      target.hidden = !text;
    }

    // Build an empty-state message. The optional link argument is trusted markup constructed by this app.
    function empty(title, text, link = '') {
      return `<div class="empty-results"><h3>${esc(title)}</h3><p>${esc(text)}</p>${link}</div>`;
    }

    // Unique field IDs connect labels/help text to the correct input even across repeated forms.
    let fieldSequence = 0;

    // Render one labeled input/select/textarea from a small options object; page scripts reuse this builder.
    function field(name, label, {
      type = 'text',
      value = '',
      required = false,
      min,
      max,
      step,
      options,
      full = false,
      help,
      maxLength = 300,
      autocomplete
    } = {}) {
      const id = `${name}-${++fieldSequence}`;
      const attrs = `name="${esc(name)}" id="${esc(id)}" ${required ? 'required' : ''} ${min !== undefined ? `min="${esc(min)}"` : ''} ${max !== undefined ? `max="${esc(max)}"` : ''} ${step ? `step="${esc(step)}"` : ''} maxlength="${maxLength}" ${autocomplete ? `autocomplete="${esc(autocomplete)}"` : ''} ${help ? `aria-describedby="${esc(id)}-help"` : ''}`;
      let control;
      if (options) {
        const optionMarkup = options.map(option => {
          const [optionValue, title] = Array.isArray(option) ? option : [option, words(option)];
          return `<option value="${esc(optionValue)}" ${String(optionValue) === String(value) ? 'selected' : ''}>${esc(title)}</option>`;
        }).join('');
        control = `<select ${attrs}>${optionMarkup}</select>`;
      } else if (type === 'textarea') {
        control = `<textarea ${attrs} rows="3">${esc(value)}</textarea>`;
      } else {
        control = `<input ${attrs} type="${type}" value="${esc(value)}">`;
      }
      return `<div class="search-field ${full ? 'booking-full' : ''}"><label for="${esc(id)}">${esc(label)}</label>${control}${help ? `<p class="input-help" id="${esc(id)}-help">${esc(help)}</p>` : ''}</div>`;
    }

    // Convert named form controls into a request-shaped object. Preserve passwords exactly,
    // convert numbers/checkboxes to their JSON types, and trim ordinary text.
    function values(form) {
      const data = {};
      for (const element of form.elements) {
        if (!element.name || element.disabled || ['submit', 'button', 'fieldset'].includes(element.type)) continue;
        switch (element.type) {
          case 'checkbox':
            data[element.name] = element.checked;
            break;
          case 'number':
            data[element.name] = element.value === '' ? null : Number(element.value);
            break;
          case 'password':
            data[element.name] = element.value;
            break;
          default:
            data[element.name] = element.value.trim();
        }
      }
      return data;
    }

    // Keep requests single-flight and render API errors beside the action that caused them.
    // Intercept submit, run browser validation, and await the supplied handler without reloading the page.
    function bindForm(form, handler) {
      form.addEventListener('submit', async event => {
        event.preventDefault();
        if (!context.isActive() || form.dataset.busy || !form.reportValidity()) return;
        const feedback = $('[data-feedback]', form) || $('#page-feedback');
        notice(feedback, '');
        // Mark the form busy and disable submit buttons to prevent duplicate submissions while a request runs.
        form.dataset.busy = 'true';
        const buttons = [...form.querySelectorAll('button[type="submit"], button:not([type])')];
        buttons.forEach(button => button.disabled = true);
        try {
          await handler(values(form), form);
        } catch (error) {
          notice(feedback, error.message);
        }
        // Always restore the controls, whether the handler succeeds or throws.
        finally {
          delete form.dataset.busy;
          buttons.forEach(button => button.disabled = false);
        }
      });
    }

    // Apply the same disable/await/error-display pattern to a single button click.
    function action(button, handler, feedback = $('#page-feedback')) {
      button.addEventListener('click', async () => {
        if (!context.isActive() || button.disabled) return;
        button.disabled = true;
        try {
          await handler();
        } catch (error) {
          notice(feedback, error.message);
        } finally {
          button.disabled = false;
        }
      });
    }

    // Keep checkout after check-in and require both dates when either is provided (or required is true).
    function datePair(form, startName = 'start', endName = 'end', required = false) {
      const start = form.elements[startName],
        end = form.elements[endName];
      function validate() {
        end.min = start.value ? addDays(start.value, 1) : '';
        end.setCustomValidity((required || start.value || end.value) && (!start.value || !end.value || end.value <= start.value) ? 'Choose both dates, with checkout after check-in.' : '');
      }
      start.addEventListener('input', validate);
      end.addEventListener('input', validate);
      validate();
    }

    // Preserve the current page in a next parameter so successful login can return the visitor here.
    function signInLink(text = 'Sign in to continue') {
      return `<a class="button primary" href="#/account?next=${encodeURIComponent(currentHash())}">${esc(text)}</a>`;
    }

    // Show a sign-in prompt without a session; otherwise ask the API for the authenticated profile.
    async function requireAccount(container) {
      if (!session()) {
        container.innerHTML = empty('A little more personal.', 'Sign in or create an account to manage your stays and properties.', signInLink());
        return null;
      }
      return api('/customers/me');
    }

    // Calculate the last page from TotalCount and wire Previous/Next buttons to the page loader.
    function pager(container, result, onPage) {
      const last = Math.max(1, Math.ceil(result.totalCount / result.pageSize));
      container.innerHTML = `<button class="button secondary" type="button" ${result.page <= 1 ? 'disabled' : ''}>Previous</button><span>Page ${result.page} of ${last}</span><button class="button secondary" type="button" ${result.page >= last ? 'disabled' : ''}>Next</button>`;
      const buttons = container.querySelectorAll('button');
      action(buttons[0], () => onPage(result.page - 1));
      action(buttons[1], () => onPage(result.page + 1));
      container.hidden = last <= 1;
    }

    // Display the server's saved booking amounts; do not recalculate the authoritative total here.
    function priceBreakdown(booking) {
      return `<dl class="price-breakdown"><div><dt>${booking.numberOfNights} nights</dt><dd>${money(booking.accommodationTotal)}</dd></div><div><dt>Cleaning</dt><dd>${money(booking.cleaningFee)}</dd></div><div><dt>Taxes</dt><dd>${money(booking.taxes)}</dd></div><div><dt>Security deposit</dt><dd>${money(booking.securityDeposit)}</dd></div>${booking.discounts ? `<div><dt>Discounts</dt><dd>−${money(booking.discounts)}</dd></div>` : ''}<div class="total"><dt>Total · USD</dt><dd>${money(booking.totalBookingAmount)}</dd></div></dl>`;
    }

    // Render escaped review comments and an optional host reply with the six rating dimensions.
    function reviewCard(review) {
      return `<article class="review"><div class="row"><strong>${review.overallRating} / 5</strong><span class="muted">${date(review.reviewSubmissionDate)}</span></div><p class="preserve">${esc(review.reviewComments || 'No written comments.')}</p><p class="small muted">Cleanliness ${review.cleanlinessRating} · Accuracy ${review.accuracyRating} · Communication ${review.communicationRating} · Location ${review.locationRating} · Value ${review.valueRating}</p>${review.hostResponse ? `<blockquote><strong>Host response</strong><p class="preserve">${esc(review.hostResponse)}</p></blockquote>` : ''}</article>`;
    }

    // Populate the empty HTML header/footer, highlight the current page, and connect shared UI events.
    function mount() {
      const page = document.body.dataset.page;
      $('header').innerHTML = `<a class="brand" href="#/"><span aria-hidden="true">⌂</span> T-Town Rentals</a><nav aria-label="Main navigation">${[['#/search', 'Explore', 'search'], ['#/stays', 'My stays', 'stays'], ['#/owner', 'Host dashboard', 'owner']].map(([href, label, key]) => `<a href="${href}" ${page === key ? 'aria-current="page"' : ''}>${label}</a>`).join('')}<a class="button owner-link" href="#/account" id="account-nav">${session() ? 'My account' : 'Sign in'}</a>${session() ? '<button type="button" class="link-button" id="sign-out">Sign out</button>' : ''}</nav>`;
      $('footer').innerHTML = `<div><a class="brand" href="#/">T-Town Rentals</a><p>A place for your next chapter.</p></div><div><p>Course demo · Records reset when the service restarts.</p><button class="link-button" id="connection">Connection settings</button></div>`;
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
    return {
      $,
      esc,
      money,
      date,
      words,
      badge,
      params,
      guid,
      today,
      addDays,
      safeImage,
      photo,
      notice,
      empty,
      field,
      values,
      bindForm,
      action,
      datePair,
      signInLink,
      requireAccount,
      pager,
      priceBreakdown,
      reviewCard,
      mount
    };
  }
  function createSearchPage(context) {
    const {
      api
    } = context.api;
    const {
      $,
      esc,
      money,
      field,
      bindForm,
      datePair,
      empty,
      pager,
      params,
      photo,
      notice
    } = context.ui;

    // Build the search form independently of loading results.
    function searchMarkup() {
      return `${document.body.dataset.page === 'search' ? '<div class="page-heading"><span class="eyebrow">Find your place</span><h1>A stay that feels like you.</h1><p>Explore available homes, choose your dates, and settle in.</p></div>' : ''}
        <section class="search-panel"><h2>Plan your stay</h2><form id="search-form" class="stack"><div class="search-fields">
        ${field('city', 'Where to?', {
        value: params.get('city') || '',
        maxLength: 100
      })}${field('start', 'Check-in', {
        type: 'date',
        value: params.get('start') || ''
      })}${field('end', 'Check-out', {
        type: 'date',
        value: params.get('end') || ''
      })}${field('guests', 'Guests', {
        type: 'number',
        min: 1,
        max: 100,
        value: params.get('guests') || ''
      })}<button class="button primary" type="submit">Find a rental</button></div>
        <details><summary>Price & amenities</summary><div class="form-grid">${field('minPrice', 'Minimum nightly rate ($)', {
        type: 'number',
        min: 0,
        max: 1000000,
        step: '.01',
        value: params.get('minPrice') || ''
      })}${field('maxPrice', 'Maximum nightly rate ($)', {
        type: 'number',
        min: 0,
        max: 1000000,
        step: '.01',
        value: params.get('maxPrice') || ''
      })}</div><p class="input-help">Filters use the base nightly rate. Weekend rates, seasonal prices, and fees may vary.</p><div class="chips" id="amenity-filters"></div></details><p data-feedback hidden></p></form></section>
        <div class="row results-toolbar"><div><span class="eyebrow">Room to make memories</span><h2>Find your next getaway</h2></div><p id="result-count" class="muted" role="status"></p></div><div id="results" class="property-grid"></div><div id="pagination" class="pager"></div>`;
    }
    const render = async () => {
      $('#app').innerHTML = context.page === 'home' ? homeHero() + `<div class="container page-content">${searchMarkup()}</div>` : searchMarkup();
      // Link check-in/check-out validation and initialize filters from the current page URL.
      const form = $('#search-form');
      datePair(form);
      // generation numbers identify the newest search so a slow older response cannot overwrite it.
      let current = new URLSearchParams(params),
        generation = 0;
      // Request one page of nine rental summaries and update the loading indicator.
      async function load(page = 1) {
        const run = ++generation;
        current.set('page', page);
        current.set('pageSize', '9');
        $('#result-count').textContent = 'Finding your next stay…';
        $('#results').setAttribute('aria-busy', 'true');
        try {
          const result = await api(`/rentals?${current}`);
          // Ignore results belonging to a superseded search.
          if (run !== generation) return;
          $('#result-count').textContent = `${result.totalCount} ${result.totalCount === 1 ? 'rental' : 'rentals'} found`;
          // Map RentalSummaryResponse items to cards; carry dates/guest count into each detail-page link.
          $('#results').innerHTML = result.items.length ? result.items.map(rental => {
            const query = new URLSearchParams({
              id: rental.rentalId
            });
            for (const key of ['start', 'end', 'guests']) if (current.get(key)) query.set(key, current.get(key));
            return `<article class="property-card" data-rental="${esc(rental.rentalId)}"><div data-photo>${photo('')}</div><div class="property-details"><div class="row"><p>${esc(rental.city)}, ${esc(rental.state)}</p><span class="small">${rental.averageRating == null ? 'New listing' : `★ ${rental.averageRating}`}</span></div><h3>${esc(rental.listingTitle)}</h3><p class="price">${money(rental.nightlyRate)} <span>/ night</span></p><p class="property-facts">Up to ${rental.maximumGuests} guests<br>${rental.amenities.map(amenity => esc(amenity.name)).join(' · ') || 'A space to make your own'}</p><a class="button secondary booking-button" href="#/booking?${esc(query)}">Explore this stay →</a></div></article>`;
          }).join('') : empty('No stays found just yet.', 'Try a different city, fewer filters, or new dates. Hosts can publish the first rental from their dashboard.', '<a class="text-link" href="#/owner">Manage properties →</a>');
          // Connect the shared pagination buttons to this same loader.
          pager($('#pagination'), result, load);
          // Photos are optional; a missing image does not hide a valid listing.
          // Fetch the first photo for each listing independently; a photo failure does not discard the listing.
          await Promise.allSettled(result.items.map(async rental => {
            const photos = await api(`/rentals/${rental.rentalId}/photos?pageSize=1`);
            if (run === generation && photos.items[0]) $(`[data-rental="${rental.rentalId}"] [data-photo]`).innerHTML = photo(photos.items[0].imageUrl, photos.items[0].caption || rental.listingTitle);
          }));
        } finally {
          if (run === generation) $('#results').removeAttribute('aria-busy');
        }
      }
      // Collect nonempty filters (including repeated amenity IDs), update the shareable URL, and search again.
      bindForm(form, async (_, submittedForm) => {
        current = new URLSearchParams();
        for (const [key, value] of new FormData(submittedForm)) if (String(value).trim()) current.append(key, value);
        if (current.has('minPrice') && current.has('maxPrice') && Number(current.get('minPrice')) > Number(current.get('maxPrice'))) throw new Error('Maximum price must be at least the minimum price.');
        history.replaceState(null, '', `#/${context.page === 'home' ? '' : 'search'}?${current}`);
        await load();
      });
      // Start the initial search and amenity-catalog load together, then report either failure.
      const outcomes = await Promise.allSettled([load(Number(params.get('page')) || 1), api('/amenities?pageSize=100').then(result => {
        $('#amenity-filters').innerHTML = result.items.map(amenity => `<label class="check"><input type="checkbox" name="amenityIds" value="${esc(amenity.amenityId)}" ${params.getAll('amenityIds').includes(amenity.amenityId) ? 'checked' : ''}>${esc(amenity.name)}</label>`).join('');
      })]);
      const failure = outcomes.find(outcome => outcome.status === 'rejected');
      if (failure) {
        $('#result-count').textContent = 'Unable to load rentals';
        notice($('#page-feedback'), failure.reason.message);
      }
    };
    return render;
  }
  function createAccountPage(context) {
    const {
      api,
      all,
      session,
      saveSession
    } = context.api;
    const {
      $,
      esc,
      field,
      bindForm,
      action,
      money,
      date,
      empty,
      params,
      notice,
      words
    } = context.ui;

    // Accept a post-login destination only within this client directory and its known page list.
    function nextPage() {
      const next = params.get('next') || '#/stays';
      return /^#\/(?:search|booking|stays|owner|account)?(?:\?[^#]*)?$/.test(next) ? next : '#/stays';
    }

    // POST LoginRequest fields, store LoginResponse as a browser session, then navigate to the destination.
    async function login(email, password) {
      const result = await api('/auth/login', {
        method: 'POST',
        body: {
          email,
          password
        },
        anonymous: true
      });
      saveSession(result);
      navigate(nextPage());
    }

    // Mount the shared page chrome, then choose the logged-out or signed-in view.
    function renderSignIn() {
      $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Welcome to T-Town</span><h1>Your next stay starts here.</h1><p>Save your favorites, plan a visit, or share a place of your own.</p></div><div class="auth-layout"><section class="panel"><h2>Welcome back</h2><form id="login-form" class="stack">${field('email', 'Email', {
        type: 'email',
        required: true,
        maxLength: 254,
        autocomplete: 'email'
      })}${field('password', 'Password', {
        type: 'password',
        required: true,
        maxLength: 128,
        autocomplete: 'current-password'
      })}<p data-feedback hidden></p><button class="button primary" type="submit">Sign in</button></form></section><section class="panel cream"><h2>Make yourself at home</h2><form id="register-form" class="stack"><div class="form-grid">${field('firstName', 'First name', {
        required: true,
        maxLength: 80,
        autocomplete: 'given-name'
      })}${field('lastName', 'Last name', {
        required: true,
        maxLength: 80,
        autocomplete: 'family-name'
      })}</div>${field('email', 'Email', {
        type: 'email',
        required: true,
        maxLength: 254,
        autocomplete: 'email'
      })}${field('password', 'Choose a password', {
        type: 'password',
        required: true,
        maxLength: 128,
        autocomplete: 'new-password',
        help: 'Use at least 12 characters.'
      })}<p data-feedback hidden></p><button class="button primary" type="submit">Create account</button></form></section></div>`;
      $('#register-form').elements.password.minLength = 12;
      bindForm($('#login-form'), data => login(data.email, data.password));
      // Register first, then sign in separately because registration itself does not issue a token.
      bindForm($('#register-form'), async data => {
        await api('/auth/register', {
          method: 'POST',
          body: data,
          anonymous: true
        });
        notice($('[data-feedback]', $('#register-form')), 'Account created. Signing you in…', 'success');
        await login(data.email, data.password);
      });
    }
    async function renderAccount() {
      // Load CustomerResponse and populate the profile form, statistics, notifications, and favorites containers.
      const me = await api('/customers/me');
      $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Your account</span><h1>Good to see you, ${esc(me.firstName)}.</h1><p>${esc(me.email)} · Joined ${date(me.accountCreationDate)}</p></div><div class="stats"><div><strong>${me.totalBookings}</strong>Total bookings</div><div><strong>${money(me.totalAmountSpent)}</strong>Net simulated payments</div></div><div class="detail-layout"><section class="panel"><h2>The details that make it yours</h2><form id="profile-form" class="stack"><div class="form-grid">${field('firstName', 'First name', {
        value: me.firstName,
        required: true,
        maxLength: 80
      })}${field('lastName', 'Last name', {
        value: me.lastName,
        required: true,
        maxLength: 80
      })}${field('phoneNumber', 'Phone', {
        type: 'tel',
        value: me.phoneNumber,
        maxLength: 30
      })}${field('preferredCommunicationMethod', 'Communication preference', {
        value: me.preferredCommunicationMethod,
        options: ['Email', 'Phone', ['InApp', 'In app']]
      })}${field('billingAddress', 'Billing address', {
        value: me.billingAddress,
        type: 'textarea',
        maxLength: 500,
        full: true
      })}${field('emergencyContact', 'Emergency contact', {
        value: me.emergencyContact,
        full: true
      })}</div><p data-feedback hidden></p><button class="button primary" type="submit">Save profile</button></form></section><section class="panel cream"><h2>Updates for you</h2><p class="small muted">In-app records only. No email or SMS is sent.</p><div id="notifications"></div></section></div><section class="listings"><h2>Places you’ve saved</h2><div id="favorites" class="property-grid"></div></section>`;
      // PATCH the editable fields as CustomerUpdateRequest and show success beside the form.
      bindForm($('#profile-form'), async (data, form) => {
        await api('/customers/me', {
          method: 'PATCH',
          body: data
        });
        notice($('[data-feedback]', form), 'Profile updated.', 'success');
      });
      // Fetch saved-rental links, then fetch the rental details needed to display each card.
      async function favorites() {
        const list = await all('/customers/me/favorites');
        const rows = await Promise.all(list.map(async favorite => {
          try {
            return {
              favorite,
              rental: await api(`/rentals/${favorite.rentalId}`)
            };
          }
          // Keep unavailable favorites visible so the user can remove them even after a rental is archived.
          catch (error) {
            if (error.status === 404) return {
              favorite,
              rental: null
            };
            throw error;
          }
        }));
        $('#favorites').innerHTML = rows.length ? rows.map(({
          favorite,
          rental
        }) => `<article class="panel"><h3>${esc(rental?.listingTitle || 'Listing no longer available')}</h3><p class="muted">${rental ? `${esc(rental.city)} · ${money(rental.nightlyRate)} / night` : 'This host may have archived the rental.'}</p><div class="actions">${rental ? `<a class="text-link" href="#/booking?id=${esc(favorite.rentalId)}">Explore stay</a>` : ''}<button type="button" class="link-button" data-remove="${esc(favorite.rentalId)}">Remove</button></div></article>`).join('') : empty('Keep your favorites close.', 'Save a rental from its detail page to find it here.', '<a class="text-link" href="#/search">Explore rentals →</a>');
        // Wire each removal button to its own rental ID and refresh the list after deletion.
        for (const button of document.querySelectorAll('[data-remove]')) action(button, async () => {
          await api(`/customers/me/favorites/${button.dataset.remove}`, {
            method: 'DELETE'
          });
          await favorites();
        });
      }
      // Load independent favorites/notifications together; inspect failures after both finish.
      const tasks = await Promise.allSettled([favorites(), all('/customers/me/notifications').then(list => {
        $('#notifications').innerHTML = list.length ? `<ul class="notification-list">${list.map(notification => `<li>${esc(words(notification.notificationType))}${notification.bookingId ? ` <a class="text-link small" href="#/stays?booking=${esc(notification.bookingId)}">View stay</a>` : ''}</li>`).join('')}</ul>` : '<p class="input-help">You’re all caught up. Booking updates will appear here.</p>';
      })]);
      const failure = tasks.find(outcome => outcome.status === 'rejected');
      if (failure) throw failure.reason;
    }
    const render = async () => {
      // Render registration/login forms when no usable session is stored in this tab.
      if (!session()) {
        renderSignIn();
        return;
      }
      await renderAccount();
    };
    return render;
  }
  function createBookingPage(context) {
    const {
      api,
      all,
      session
    } = context.api;
    const {
      $,
      esc,
      money,
      date,
      field,
      bindForm,
      action,
      datePair,
      params,
      photo,
      notice,
      guid,
      today,
      addDays,
      signInLink,
      reviewCard,
      pager
    } = context.ui;
    function estimateTotal(rental, checkIn, nights) {
      let cents = 0;
      // Match the server's rate priority for each night: seasonal, weekend, then base rate.
      for (let i = 0; i < nights; i++) {
        const calendarDate = addDays(checkIn, i),
          day = new Date(`${calendarDate}T12:00:00Z`).getUTCDay();
        const rate = rental.seasonalRates.find(seasonalRate => seasonalRate.startDate <= calendarDate && calendarDate < seasonalRate.endDate)?.nightlyRate ?? ([5, 6].includes(day) ? rental.weekendRate ?? rental.nightlyRate : rental.nightlyRate);
        // Use integer cents when adding prices in JavaScript; the authoritative API uses decimal.
        cents += Math.round(rate * 100);
      }
      const cleaning = Math.round(rental.cleaningFee * 100),
        deposit = Math.round(rental.securityDeposit * 100);
      const total = (cents + cleaning + deposit + Math.round((cents + cleaning) * rental.localTaxRate)) / 100;
      return total;
    }

    // Render listing details separately from loading data and binding reservation actions.
    function rentalMarkup({
      rental,
      start,
      end
    }) {
      return `<div class="page-heading"><a class="text-link" href="#/search">← Explore rentals</a><h1>${esc(rental.listingTitle)}</h1><p>${esc(rental.city)}, ${esc(rental.state)} · ${rental.averageRating == null ? 'New listing' : `★ ${rental.averageRating} · ${rental.totalReviews} reviews`}</p></div><div class="detail-layout"><div class="stack"><div id="gallery" class="gallery">${photo('')}</div><section class="panel stack"><h2>A little space for you</h2><p>${rental.maximumGuests} guests · ${rental.numberOfBeds} beds · ${rental.numberOfBathrooms} baths</p><p class="preserve">${esc(rental.description)}</p><div class="chips">${rental.amenities.map(amenity => `<span class="badge">${esc(amenity.name)}</span>`).join('')}</div><button class="button secondary" id="save-rental" type="button">Save to favorites</button></section><section class="panel stack"><h2>Good to know</h2><p>${esc(rental.streetAddress)}${rental.apartmentNumber ? `, ${esc(rental.apartmentNumber)}` : ''}, ${esc(rental.city)}, ${esc(rental.state)} ${esc(rental.zipCode)}</p><p>Check-in ${esc(rental.checkInWindowStart.slice(0, 5))}–${esc(rental.checkInWindowEnd.slice(0, 5))} · Checkout ${esc(rental.checkOutWindowStart.slice(0, 5))}–${esc(rental.checkOutWindowEnd.slice(0, 5))}<br><span class="small muted">Local property time · ${esc(rental.propertyTimeZone)}</span></p><p>${rental.minimumStayNights}–${rental.maximumStayNights} nights per stay · ${rental.petPolicy === 'Allowed' ? 'Pets welcome' : 'No pets'}</p><p>${rental.cancellationPolicy === 'Flexible' ? 'Cancel before the check-in date for a full simulated refund.' : 'Nonrefundable: guest cancellations before check-in return only the security deposit.'}</p>${['houseRules', 'parkingAvailability', 'accessibilityAccommodations', 'smokingPolicy', 'quietHours', 'eventRestrictions', 'sleepingArrangements', 'nearbyAttractions', 'checkInMethod'].filter(key => rental[key]).map(key => `<div><h3>${esc(key.replace(/([A-Z])/g, ' $1').replace(/^./, character => character.toUpperCase()))}</h3><p class="preserve">${esc(rental[key])}</p></div>`).join('')}</section><section class="panel"><h2>From previous guests</h2><div id="reviews"></div><div id="review-pages" class="pager"></div></section></div>
        <aside class="panel cream stack"><h2>${money(rental.nightlyRate)} <span class="small">/ night</span></h2><p class="muted">${rental.instantBookingEnabled ? 'Instant confirmation when your dates are available.' : 'Send a reservation request for the host to confirm.'}</p><form id="booking-form" class="stack"><div class="form-grid">${field('checkInDate', 'Check-in', {
        type: 'date',
        required: true,
        value: start,
        min: today(rental.propertyTimeZone)
      })}${field('checkOutDate', 'Check-out', {
        type: 'date',
        required: true,
        value: end
      })}${field('numberOfAdults', 'Adults', {
        type: 'number',
        required: true,
        min: 1,
        max: rental.maximumGuests,
        value: Math.min(Number(params.get('guests')) || 1, rental.maximumGuests)
      })}${field('numberOfChildren', 'Children', {
        type: 'number',
        required: true,
        min: 0,
        max: rental.maximumGuests,
        value: 0
      })}${field('numberOfInfants', 'Infants', {
        type: 'number',
        required: true,
        min: 0,
        max: rental.maximumGuests,
        value: 0
      })}${field('numberOfPets', 'Pets', {
        type: 'number',
        required: true,
        min: 0,
        max: rental.petPolicy === 'Allowed' ? 10 : 0,
        value: 0
      })}</div><p class="small muted">Infants count toward the ${rental.maximumGuests}-guest limit. Checkout is not an occupied night.</p><button id="check-dates" type="button" class="button secondary">Check availability</button><div id="availability" aria-live="polite"></div><div id="estimate" class="small"></div>${field('specialRequests', 'Special requests (optional)', {
        type: 'textarea',
        maxLength: 2000
      })}<label class="check"><input type="checkbox" name="guestConfirmation" required>I agree to the house rules, cancellation policy, and the price being calculated for this reservation.</label><p class="small muted">No real payment is taken. Review your exact booking total in My stays before making a simulated payment.</p><p data-feedback hidden></p>${session() ? `<button class="button primary" type="submit">${rental.instantBookingEnabled ? 'Reserve this stay' : 'Request this stay'}</button>` : signInLink('Sign in to reserve')}</form></aside></div>`;
    }
    const render = async () => {
      const id = params.get('id');
      if (!guid(id)) throw new Error('Choose a rental from Explore to view its details.');
      const rental = await api(`/rentals/${id}`);
      const start = params.get('start') || '',
        end = params.get('end') || '';
      document.title = `${rental.listingTitle} | T-Town Rentals`;
      // Build listing/policy/gallery/review sections and the reservation form from the response DTO.
      $('#app').innerHTML = rentalMarkup({
        rental,
        start,
        end
      });
      const form = $('#booking-form');
      datePair(form, 'checkInDate', 'checkOutDate', true);
      // Read and validate stay length from date inputs; UTC arithmetic gives a count of calendar nights.
      function dates() {
        const checkIn = form.elements.checkInDate.value,
          checkOut = form.elements.checkOutDate.value;
        const nights = (Date.parse(`${checkOut}T00:00:00Z`) - Date.parse(`${checkIn}T00:00:00Z`)) / 86400000;
        if (!checkIn || !checkOut || !Number.isInteger(nights) || nights < rental.minimumStayNights || nights > rental.maximumStayNights) throw new Error(`Choose a stay of ${rental.minimumStayNights}–${rental.maximumStayNights} nights.`);
        return {
          checkIn,
          checkOut,
          nights
        };
      }
      // Calculate a display-only estimate and clear any availability result for previously selected dates.
      function estimate() {
        $('#availability').innerHTML = '';
        try {
          const {
            checkIn,
            nights
          } = dates();
          const total = estimateTotal(rental, checkIn, nights);
          $('#estimate').textContent = `Estimated total: ${money(total)} for ${nights} nights, including cleaning, taxes, and deposit. The reservation total is confirmed by the service.`;
        } catch {
          $('#estimate').textContent = 'Choose dates to see an estimated total.';
        }
      }
      form.elements.checkInDate.addEventListener('input', estimate);
      form.elements.checkOutDate.addEventListener('input', estimate);
      estimate();
      // Ask the calendar endpoint for the current state of every night in the selected interval.
      action($('#check-dates'), async () => {
        const {
          checkIn,
          checkOut
        } = dates();
        const days = await api(`/rentals/${id}/availability?start=${checkIn}&end=${checkOut}`);
        const unavailable = days.filter(availability => availability.availabilityStatus !== 'Available');
        notice($('#availability'), unavailable.length ? `Unavailable: ${unavailable.map(calendarDate => date(calendarDate.date)).join(', ')}. Choose other dates.` : 'These dates are currently available. Availability is checked again when you reserve.', unavailable.length ? 'error' : 'success');
      }, $('[data-feedback]', form));
      // Validate login/party size, send BookingCreateRequest, then navigate using the returned BookingId.
      bindForm(form, async data => {
        if (!session()) throw new Error('Sign in before reserving a stay.');
        dates();
        if (data.numberOfAdults + data.numberOfChildren + data.numberOfInfants > rental.maximumGuests) throw new Error(`This rental accommodates up to ${rental.maximumGuests} guests, including infants.`);
        const booking = await api('/bookings', {
          method: 'POST',
          body: {
            ...data,
            rentalId: id
          }
        });
        navigate(`#/stays?booking=${booking.bookingId}&created=1`);
      });
      // Prompt for login when needed, otherwise create a favorite for this rental.
      action($('#save-rental'), async () => {
        if (!session()) {
          navigate(`#/account?next=${encodeURIComponent(`#/booking?id=${id}`)}`);
          return;
        }
        await api('/customers/me/favorites', {
          method: 'POST',
          body: {
            rentalId: id
          }
        });
        notice($('#page-feedback'), 'Saved to your favorites. Find it in My account.', 'success');
      });
      // Load one page of ReviewResponse objects and reuse the shared review-card/pager helpers.
      async function reviews(page = 1) {
        const result = await api(`/rentals/${id}/reviews?page=${page}&pageSize=5`);
        $('#reviews').innerHTML = result.items.length ? result.items.map(reviewCard).join('') : '<p class="muted">No reviews yet. Completed stays can leave a review.</p>';
        pager($('#review-pages'), result, reviews);
      }
      // Load reviews and gallery independently so one failure need not prevent the other from rendering.
      const results = await Promise.allSettled([reviews(), all(`/rentals/${id}/photos`).then(list => {
        $('#gallery').innerHTML = list.length ? list.map(photoDetails => photo(photoDetails.imageUrl, photoDetails.caption || rental.listingTitle)).join('') : photo('');
      })]);
      const failed = results.find(result => result.status === 'rejected');
      if (failed) notice($('#page-feedback'), failed.reason.message);
    };
    return render;
  }
  function createStaysPage(context) {
    const {
      api,
      all
    } = context.api;
    const {
      $,
      esc,
      money,
      date,
      field,
      bindForm,
      action,
      empty,
      params,
      notice,
      requireAccount,
      priceBreakdown,
      badge,
      pager,
      guid,
      reviewCard
    } = context.ui;
    function hostTransitions(booking) {
      if (booking.bookingStatus === 'Pending') return ['Confirm'];
      if (booking.bookingStatus !== 'Confirmed') return [];
      return booking.checkInCompletionStatus ? ['Complete'] : ['CheckIn', 'NoShow'];
    }

    // Render one BookingResponse. host toggles owner controls; rental avoids an extra fetch when already known.
    async function bookingRecord(booking, container, host = false, rental = null) {
      // Load all payment attempts; tolerate a missing/archived public listing so booking history remains usable.
      const payments = await all(`/bookings/${booking.bookingId}/payments`);
      let rentalDetails = rental;
      if (!rentalDetails) {
        try {
          rentalDetails = await api(`/rentals/${booking.rentalId}`);
        } catch (error) {
          if (error.status !== 404) throw error;
        }
      }
      // Count successful amounts minus refunds; failed attempts do not reduce the outstanding balance.
      const netPaid = payments.filter(payment => ['Succeeded', 'Refunded', 'PartiallyRefunded'].includes(payment.paymentStatus)).reduce((sum, payment) => sum + payment.paymentAmount - payment.refundAmount, 0);
      // Build reservation details, server price breakdown, action slots, and payment history.
      container.innerHTML = bookingMarkup({
        booking,
        rentalDetails,
        payments,
        netPaid,
        host
      });
      const feedback = $('[data-feedback]', container),
        actions = $('[data-actions]', container),
        extra = $('[data-extra]', container);
      // After a mutation, re-fetch the booking and rebuild the card from the server's updated state.
      const refresh = async () => bookingRecord(await api(`/bookings/${booking.bookingId}`), container, host, rentalDetails);
      // Small button factory: attach a handler and use the shared helper for disabled/error behavior.
      const add = (label, handler, className = 'secondary') => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = `button ${className}`;
        button.textContent = label;
        actions.append(button);
        action(button, handler, feedback);
      };
      // Offer payment actions only to guests with an apparent balance; the API recalculates the amount due.
      if (!host && booking.bookingStatus === 'Confirmed' && netPaid < booking.totalBookingAmount - .001) {
        add('Make simulated payment', async () => {
          if (!confirm(`Record a simulated payment of ${money(booking.totalBookingAmount - netPaid)}? No real funds will move.`)) return;
          await api(`/bookings/${booking.bookingId}/payments`, {
            method: 'POST',
            body: {
              paymentMethod: 'Simulated',
              currency: 'USD',
              simulateFailure: false
            }
          });
          await refresh();
        }, 'primary');
        add('Test failed payment', async () => {
          await api(`/bookings/${booking.bookingId}/payments`, {
            method: 'POST',
            body: {
              simulateFailure: true
            }
          });
          await refresh();
        });
      }
      // Offer cancellation for active reservations; the API still rejects attempts after the allowed date.
      if (['Pending', 'Confirmed'].includes(booking.bookingStatus)) {
        add('Cancel reservation', () => {
          extra.innerHTML = `<form class="panel stack" data-cancel>${field('reason', 'Why are you cancelling?', {
            type: 'textarea',
            required: true,
            maxLength: 1000
          })}<p class="small">Cancellation is available before the check-in date. ${host || booking.cancellationPolicy === 'Flexible' ? 'Successful simulated payments will be fully refunded.' : 'Only the security deposit will be refunded.'}</p><p data-feedback hidden></p><button class="button danger" type="submit">Confirm cancellation</button></form>`;
          bindForm($('[data-cancel]', extra), async data => {
            await api(`/bookings/${booking.bookingId}/cancel`, {
              method: 'POST',
              body: data
            });
            await refresh();
          });
        });
      }
      // Expose host lifecycle buttons based on status; date/payment checks still happen on the server.
      if (host) {
        const transitions = hostTransitions(booking);
        for (const transition of transitions) add({
          Confirm: 'Confirm request',
          CheckIn: 'Record check-in',
          Complete: 'Complete stay',
          NoShow: 'Record no-show'
        }[transition], async () => {
          if (!confirm(`Apply “${transition}” to this reservation? The service will check date and payment eligibility.`)) return;
          await api(`/bookings/${booking.bookingId}/transitions`, {
            method: 'POST',
            body: {
              action: transition
            }
          });
          await refresh();
        });
      }
      // Retrieve arrival instructions only on demand from the restricted endpoint.
      if (!host && booking.bookingStatus === 'Confirmed') add('Arrival instructions', async () => {
        const details = await api(`/rentals/${booking.rentalId}/private`);
        extra.innerHTML = `<div class="panel cream"><h3>Arrival instructions</h3><p class="preserve">${esc(details.accessInstructions || 'Contact your host for arrival details.')}</p></div>`;
      });
      // Find an existing review to edit comments, or show rating inputs for a new review.
      if (!host && booking.bookingStatus === 'Completed') add('Review your stay', async () => {
        const list = await all(`/rentals/${booking.rentalId}/reviews`),
          existing = list.find(review => review.bookingId === booking.bookingId);
        extra.innerHTML = `<form class="panel stack" data-review><h3>${existing ? 'Edit your comments' : 'How was your stay?'}</h3>${existing ? reviewCard(existing) : `<div class="form-grid">${['Overall', 'Cleanliness', 'Accuracy', 'Communication', 'Location', 'Value'].map(name => field(`${name.toLowerCase()}Rating`, name, {
          options: [['', 'Choose rating'], ...[1, 2, 3, 4, 5].map(rating => [rating, `${rating} / 5`])],
          required: true
        })).join('')}</div>`}${field('reviewComments', 'Comments', {
          type: 'textarea',
          value: existing?.reviewComments || '',
          maxLength: 4000,
          required: Boolean(existing)
        })}<p data-feedback hidden></p><button class="button primary" type="submit">${existing ? 'Save comments' : 'Submit review'}</button></form>`;
        bindForm($('[data-review]', extra), async data => {
          // Select controls return strings; convert the rating fields to numbers for the request DTO.
          for (const key of Object.keys(data)) if (key.endsWith('Rating')) data[key] = Number(data[key]);
          await api(existing ? `/reviews/${existing.reviewId}` : `/bookings/${booking.bookingId}/review`, {
            method: existing ? 'PATCH' : 'POST',
            body: data
          });
          await refresh();
          notice($('[data-feedback]', container), 'Your review has been saved.', 'success');
        });
      });
    }
    const render = async () => {
      if (!(await requireAccount($('#app')))) return;
      $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">Your travel notebook</span><h1>Good stays. Great memories.</h1><p>Your reservations, payments, and arrival details, all in one place.</p></div>${params.has('created') ? '<p class="notice success">Your reservation has been saved. Review the exact total below. Pending requests need host confirmation before payment.</p>' : ''}<div id="bookings" class="stack"></div><div id="booking-pages" class="pager"></div>`;
      // Load the caller's bookings page, optionally including the booking targeted by a redirect/link.
      async function load(page = 1) {
        const result = await api(`/bookings/mine?page=${page}&pageSize=5`);
        if (page === 1 && guid(params.get('booking')) && !result.items.some(booking => booking.bookingId === params.get('booking'))) result.items.unshift(await api(`/bookings/${params.get('booking')}`));
        $('#bookings').innerHTML = result.items.length ? result.items.map(booking => `<article class="panel booking-record" id="booking-${esc(booking.bookingId)}">Loading reservation…</article>`).join('') : empty('Your next trip is waiting.', 'When you reserve a rental, it will appear here.', '<a class="button primary" href="#/search">Find a stay</a>');
        // Render the separate reservation cards concurrently, then connect pagination.
        await Promise.all(result.items.map(booking => bookingRecord(booking, $(`#booking-${booking.bookingId}`))));
        pager($('#booking-pages'), result, load);
        if (params.get('booking')) document.getElementById(`booking-${params.get('booking')}`)?.scrollIntoView({
          block: 'start'
        });
      }
      await load();
    };

    // Shared reservation markup; bookingRecord handles loading and actions.
    function bookingMarkup({
      booking,
      rentalDetails,
      payments,
      netPaid,
      host
    }) {
      return `<div class="row"><div><span class="eyebrow">${host ? 'Guest reservation' : 'Your reservation'}</span><h2>${esc(rentalDetails?.listingTitle || 'Archived rental')}</h2><p>${date(booking.checkInDate)} → ${date(booking.checkOutDate)} · ${booking.numberOfGuests} guests</p></div>${badge(booking.bookingStatus)}</div><p class="small muted">Reservation ${esc(booking.bookingId)}</p><div class="split"><div>${priceBreakdown(booking)}<p class="small muted">${esc(booking.cancellationPolicy)} cancellation policy · Prices saved at booking.</p></div><div class="stack"><p>${booking.numberOfAdults} adults · ${booking.numberOfChildren} children · ${booking.numberOfInfants} infants · ${booking.numberOfPets} pets</p>${booking.specialRequests ? `<p class="preserve"><strong>Special requests</strong><br>${esc(booking.specialRequests)}</p>` : ''}<p>Check-in: ${booking.checkInCompletionStatus ? 'Complete' : 'Not completed'}<br>Check-out: ${booking.checkOutCompletionStatus ? 'Complete' : 'Not completed'}</p>${booking.cancellationReason ? `<p class="preserve">Cancellation: ${esc(booking.cancellationReason)}</p>` : ''}<p><strong>Net simulated payments: ${money(netPaid)}</strong></p></div></div><p data-feedback hidden></p><div class="actions" data-actions></div><div data-extra class="stack"></div><details><summary>Payment history (${payments.length})</summary>${payments.length ? `<div class="table-scroll"><table><thead><tr><th>Date</th><th>Status</th><th>Amount</th><th>Refund</th></tr></thead><tbody>${payments.map(payment => `<tr><td>${date(payment.paymentDate)}</td><td>${esc(payment.paymentStatus)}</td><td>${money(payment.paymentAmount)}</td><td>${money(payment.refundAmount)}</td></tr>`).join('')}</tbody></table></div><p class="small muted">All transactions are simulated. No real funds moved.</p>` : '<p class="muted">No payment attempts yet.</p>'}</details>`;
    }
    return {
      render,
      bookingRecord
    };
  }
  function createOwnerPage(context) {
    const {
      api,
      all
    } = context.api;
    const {
      $,
      esc,
      field,
      bindForm,
      action,
      empty,
      notice,
      requireAccount,
      photo,
      today,
      addDays,
      date,
      reviewCard,
      pager
    } = context.ui;

    // Reuse the reservation card renderer from this route's shared stays helpers.
    const {
      bookingRecord
    } = context.stays;

    // Build repeated number-input options without duplicating the same object structure.
    const numeric = (min, max, value, step = '1') => ({
      type: 'number',
      min,
      max,
      value,
      step
    });

    // Declarative form layout: each group contains [DTO field name, visible label, input options].
    // Defaults apply to new listings; existing response values override them when editing.
    const groups = [['The essentials', [['listingTitle', 'Listing title', {
      required: true
    }], ['propertyType', 'Property type', {
      required: true,
      value: 'House'
    }], ['description', 'Description', {
      required: true,
      type: 'textarea',
      full: true,
      maxLength: 4000
    }], ['propertyStatus', 'Visibility', {
      options: [['Draft', 'Draft — hidden from search'], ['Active', 'Active — open for bookings']],
      value: 'Draft'
    }], ['maximumGuests', 'Maximum guests (including infants)', {
      ...numeric(1, 100, 4),
      required: true
    }], ['numberOfBeds', 'Beds', {
      ...numeric(1, 100, 2),
      required: true
    }], ['numberOfBathrooms', 'Bathrooms', {
      ...numeric(.5, 100, 1, '.5'),
      required: true
    }], ['squareFootage', 'Square footage (optional)', numeric(1, 1000000, '')]]], ['Location', [['streetAddress', 'Street address', {
      required: true
    }], ['apartmentNumber', 'Apartment / unit (optional)', {}], ['city', 'City', {
      required: true,
      value: 'Tuscaloosa'
    }], ['state', 'State', {
      required: true,
      value: 'AL'
    }], ['zipCode', 'ZIP code', {
      required: true
    }], ['propertyTimeZone', 'Property time zone', {
      required: true,
      value: 'America/Chicago',
      help: 'For example: America/Chicago or UTC.'
    }], ['latitude', 'Latitude (optional)', numeric(-90, 90, '', 'any')], ['longitude', 'Longitude (optional)', numeric(-180, 180, '', 'any')]]], ['Rates & booking rules', [['nightlyRate', 'Base nightly rate ($)', {
      ...numeric(.01, 1000000, '', '.01'),
      required: true
    }], ['weekendRate', 'Friday / Saturday rate ($, optional)', numeric(.01, 1000000, '', '.01')], ['cleaningFee', 'Cleaning fee ($)', {
      ...numeric(0, 1000000, 0, '.01'),
      required: true
    }], ['securityDeposit', 'Security deposit ($)', {
      ...numeric(0, 1000000, 0, '.01'),
      required: true
    }], ['localTaxRate', 'Tax fraction', {
      ...numeric(0, 1, .10, '.0001'),
      required: true,
      help: '0.10 means 10%. Applied to accommodation and cleaning.'
    }], ['cancellationPolicy', 'Cancellation policy', {
      options: [['Flexible', 'Flexible — full refund before check-in'], ['NonRefundable', 'Nonrefundable — deposit refund only']],
      value: 'Flexible'
    }], ['minimumStayNights', 'Minimum nights', {
      ...numeric(1, 365, 1),
      required: true
    }], ['maximumStayNights', 'Maximum nights', {
      ...numeric(1, 365, 30),
      required: true
    }]]], ['Arrival, policies & amenities', [['checkInWindowStart', 'Check-in window starts', {
      type: 'time',
      value: '15:00',
      required: true
    }], ['checkInWindowEnd', 'Check-in window ends', {
      type: 'time',
      value: '22:00',
      required: true
    }], ['checkOutWindowStart', 'Checkout window starts', {
      type: 'time',
      value: '06:00',
      required: true
    }], ['checkOutWindowEnd', 'Checkout window ends', {
      type: 'time',
      value: '11:00',
      required: true
    }], ['checkInMethod', 'Check-in method', {
      value: 'Host'
    }], ['petPolicy', 'Pets', {
      options: [['NotAllowed', 'No pets'], ['Allowed', 'Pets welcome']],
      value: 'NotAllowed'
    }], ['parkingAvailability', 'Parking', {}], ['accessibilityAccommodations', 'Accessibility accommodations', {}], ['smokingPolicy', 'Smoking policy', {
      value: 'No smoking'
    }], ['quietHours', 'Quiet hours', {}], ['eventRestrictions', 'Event restrictions', {}], ['houseRules', 'House rules', {
      type: 'textarea',
      maxLength: 4000,
      full: true
    }], ['sleepingArrangements', 'Sleeping arrangements', {
      type: 'textarea',
      maxLength: 4000
    }], ['nearbyAttractions', 'Nearby attractions', {
      type: 'textarea',
      maxLength: 4000
    }]]],
    // These fields come from the restricted endpoint and are submitted by the rental owner.
    ['Private property details', [['accessInstructions', 'Arrival / access instructions', {
      type: 'textarea',
      maxLength: 4000,
      full: true,
      help: 'Visible to you and eligible confirmed guests during their stay.'
    }], ['securityFeatures', 'Security details', {
      type: 'textarea',
      maxLength: 4000,
      help: 'Visible only to you.'
    }], ['insuranceInformation', 'Insurance information', {
      type: 'textarea',
      maxLength: 4000,
      help: 'Visible only to you.'
    }]]]];
    function rentalRequest(input, submittedForm) {
      const body = {};
      for (const [, fields] of groups) for (const [name] of fields) if (input[name] !== null && input[name] !== undefined) body[name] = input[name];
      body.instantBookingEnabled = input.instantBookingEnabled;
      // Convert checked amenity controls to ID arrays and seasonal rows to nested request objects.
      body.amenityIds = [...submittedForm.querySelectorAll('[data-amenity]:checked')].map(a => a.value);
      body.seasonalRates = [...submittedForm.querySelectorAll('.season-row')].map(row => {
        const fields = row.querySelectorAll('input');
        return {
          startDate: fields[0].value,
          endDate: fields[1].value,
          nightlyRate: Number(fields[2].value)
        };
      });
      // Normalize HH:mm browser time values into the HH:mm:ss form expected by TimeOnly JSON input.
      for (const name of ['checkInWindowStart', 'checkInWindowEnd', 'checkOutWindowStart', 'checkOutWindowEnd']) if (body[name].length === 5) body[name] += ':00';
      if (body.minimumStayNights > body.maximumStayNights) throw new Error('Maximum nights must be at least the minimum.');
      return body;
    }

    // Render the listing editor from public and owner-only data.
    function rentalEditorMarkup({
      id,
      rental,
      data,
      amenities
    }) {
      return `<section class="panel"><div class="row"><h2>${id ? 'Edit your listing' : 'Create a new listing'}</h2>${id ? `<a class="text-link" href="#/booking?id=${esc(id)}">View listing</a>` : ''}</div><form id="rental-form" class="stack">${groups.map(([title, fields], i) => `<details ${i === 0 ? 'open' : ''}><summary>${title}</summary><div class="form-grid">${fields.map(([name, label, options]) => field(name, label, {
        ...options,
        value: data[name] ?? options.value ?? ''
      })).join('')}</div></details>`).join('')}<label class="check"><input type="checkbox" name="instantBookingEnabled" ${rental.instantBookingEnabled !== false ? 'checked' : ''}>Instant booking (otherwise you must confirm each request)</label><fieldset><legend>Amenities</legend><div class="chips">${amenities.map(a => `<label class="check"><input type="checkbox" data-amenity value="${esc(a.amenityId)}" ${rental.amenities?.some(item => item.amenityId === a.amenityId) ? 'checked' : ''}>${esc(a.name)}</label>`).join('')}</div></fieldset><details><summary>Seasonal rates</summary><p class="small muted">Overrides nightly and weekend rates. End dates are exclusive; ranges may not overlap.</p><div id="seasons"></div><button id="add-season" type="button" class="link-button">+ Add seasonal rate</button></details><p class="small muted">Optional numeric fields left blank stay unchanged when editing. To hide a listing without losing booking history, choose Draft or Archive.</p><p data-feedback hidden></p><div class="actions"><button type="submit" class="button primary">${id ? 'Save changes' : 'Create listing'}</button>${id ? '<button type="button" class="button danger" id="archive">Archive listing</button>' : ''}</div></form></section>${id ? '<section class="panel stack" id="media-tools"></section><section class="panel stack" id="calendar-tools"></section><section class="panel stack"><h2>Reservations</h2><p class="small muted">Confirm requests, record paid guest check-ins, and complete stays after checkout. Date and payment requirements are checked by the service.</p><div id="host-bookings" class="stack"></div><div id="host-booking-pages" class="pager"></div></section><section class="panel"><h2>Guest reviews</h2><div id="host-reviews"></div></section>' : ''}`;
    }
    const render = async () => {
      const account = await requireAccount($('#app'));
      if (!account) return;
      let host;
      // A 403 here means no host profile exists; show profile creation while allowing other errors to surface.
      try {
        host = await api('/hosts/me');
      } catch (error) {
        if (error.status !== 403) throw error;
      }
      // Render a creation/edit form, prefilled from the host profile or the customer account.
      const hostForm = () => `<form id="host-form" class="stack"><div class="form-grid">${['firstName', 'lastName', 'email', 'phoneNumber'].map(name => field(name, {
        firstName: 'First name',
        lastName: 'Last name',
        email: 'Host email',
        phoneNumber: 'Phone'
      }[name], {
        value: host?.[name] ?? account[name],
        type: name === 'email' ? 'email' : 'text',
        required: name !== 'phoneNumber',
        maxLength: name === 'email' ? 254 : name === 'phoneNumber' ? 30 : 80
      })).join('')}${field('hostDescription', 'About you as a host', {
        type: 'textarea',
        full: true,
        value: host?.hostDescription || '',
        maxLength: 2000
      })}</div><p data-feedback hidden></p><button class="button primary" type="submit">${host ? 'Save host profile' : 'Create host profile'}</button></form>`;
      $('#app').innerHTML = `<div class="page-heading"><span class="eyebrow">A warm welcome starts with you</span><h1>Your hosting, all in one place.</h1><p>Create a space worth staying in. Manage listings, availability, and guest reservations.</p></div><details class="panel" ${host ? '' : 'open'}><summary>${host ? 'Your host profile' : 'Let’s set up your host profile'}</summary>${hostForm()}</details><div id="dashboard" class="owner-dashboard"></div>`;
      // Use POST for a new host and PATCH for an existing one; reload after creation to open the dashboard.
      bindForm($('#host-form'), async (data, form) => {
        const isNew = !host;
        host = await api(host ? `/hosts/${host.hostId}` : '/hosts', {
          method: host ? 'PATCH' : 'POST',
          body: data
        });
        if (isNew) navigate('#/owner', {
          replace: true
        });else notice($('[data-feedback]', form), 'Host profile updated.', 'success');
      });
      // The listing tools require a host profile; stop rendering them until that profile exists.
      if (!host) return;
      const amenities = await all('/amenities');
      $('#dashboard').innerHTML = `<div class="owner-toolbar"><h2>Your properties</h2><button class="button primary" id="add-property" type="button">+ Add property</button></div><div class="owner-layout"><aside><div id="property-list" class="owner-property-list"></div></aside><section id="editor" class="stack">Select a rental or add your first property.</section></div>`;
      // Track the active rental and an edit-generation counter to ignore stale detail fetches.
      let selected = null,
        rentals = [],
        editGeneration = 0;
      // Read all owned rentals and make each sidebar button open its listing editor.
      async function refreshList() {
        rentals = await all('/rentals/mine');
        $('#property-list').innerHTML = rentals.length ? rentals.map(rental => `<button type="button" class="owner-property" data-id="${esc(rental.rentalId)}" aria-pressed="${rental.rentalId === selected}"><strong>${esc(rental.listingTitle)}</strong><span>${esc(rental.city)} · ${esc(rental.propertyStatus)}</span></button>`).join('') : '<p class="muted">No properties yet. Add a listing to get started.</p>';
        for (const button of document.querySelectorAll('.owner-property')) action(button, () => edit(button.dataset.id));
      }
      // Load public and private detail DTOs together, then merge them for the owner's complete edit form.
      async function edit(id) {
        const run = ++editGeneration;
        let rental = {},
          privateDetails = {};
        if (id) [rental, privateDetails] = await Promise.all([api(`/rentals/${id}`), api(`/rentals/${id}/private`)]);
        // If another rental was selected during the fetch, discard this older result.
        if (run !== editGeneration) return;
        selected = id || null;
        for (const button of document.querySelectorAll('.owner-property')) button.setAttribute('aria-pressed', String(button.dataset.id === id));
        const data = {
          ...rental,
          ...privateDetails
        };
        // Generate grouped fields, amenity checkboxes, seasonal-rate rows, and panels for related resources.
        $('#editor').innerHTML = rentalEditorMarkup({
          id,
          rental,
          data,
          amenities
        });
        // Time inputs need HH:mm or HH:mm:ss; the API returns HH:mm:ss.
        let seasonIndex = 0;
        // Create one removable set of start/end/price inputs, using unique names for repeated rows.
        function seasonRow(seasonalRate = {}) {
          const row = document.createElement('div');
          row.className = 'season-row';
          const rowNumber = ++seasonIndex;
          row.innerHTML = `${field(`seasonStart${rowNumber}`, 'Start', {
            type: 'date',
            required: true,
            value: seasonalRate.startDate || ''
          })}${field(`seasonEnd${rowNumber}`, 'End (exclusive)', {
            type: 'date',
            required: true,
            value: seasonalRate.endDate || ''
          })}${field(`seasonPrice${rowNumber}`, 'Nightly rate ($)', {
            ...numeric(.01, 1000000, seasonalRate.nightlyRate || '', '.01'),
            required: true
          })}<button type="button" class="link-button">Remove</button>`;
          $('button', row).onclick = () => row.remove();
          $('#seasons').append(row);
        }
        rental.seasonalRates?.forEach(seasonRow);
        $('#add-season').onclick = () => seasonRow();
        const form = $('#rental-form');
        // Open any collapsed group containing an invalid field before browser validation focuses it.
        form.addEventListener('invalid', event => {
          for (let element = event.target.parentElement; element && element !== form; element = element.parentElement) if (element.tagName === 'DETAILS') element.open = true;
        }, true);
        // Build the rental request body from allowed form fields instead of sending every DOM control.
        bindForm(form, async (input, submittedForm) => {
          const body = rentalRequest(input, submittedForm);
          // Create or PATCH, then refresh both sidebar and editor using the server response.
          const saved = await api(id ? `/rentals/${id}` : '/rentals', {
            method: id ? 'PATCH' : 'POST',
            body
          });
          selected = saved.rentalId;
          await refreshList();
          await edit(saved.rentalId);
          notice($('#page-feedback'), saved.propertyStatus === 'Active' ? 'Listing saved and visible in Explore.' : 'Draft saved. Set visibility to Active when you’re ready for bookings.', 'success');
        });
        if (!id) return;
        // Archive hides the listing as Draft while retaining booking/payment history.
        action($('#archive'), async () => {
          if (!confirm('Hide this listing from search? Existing bookings and payment history will remain.')) return;
          await api(`/rentals/${id}`, {
            method: 'DELETE'
          });
          await refreshList();
          await edit(id);
          notice($('#page-feedback'), 'Listing archived as a draft.', 'success');
        });
        // Load independent photo/calendar/booking/review panels together after the listing form is ready.
        await Promise.all([media(id), calendar(id, rental), reservations(id, rental), reviews(id)]);
      }
      // Read photo metadata and wire add/remove actions; actual file uploads are not supported.
      async function media(id) {
        const list = await all(`/rentals/${id}/photos`);
        // Do not paint a completed request into a different rental's editor.
        if (selected !== id) return;
        $('#media-tools').innerHTML = `<h2>Listing photos</h2><div class="gallery">${list.map(photoDetails => `<div>${photo(photoDetails.imageUrl, photoDetails.caption)}<p>${esc(photoDetails.caption)}</p><button class="link-button" type="button" data-delete-photo="${esc(photoDetails.photoId)}">Remove photo</button></div>`).join('')}</div><form id="photo-form" class="stack">${field('imageUrl', 'Photo URL', {
          type: 'url',
          required: true,
          maxLength: 2048,
          help: 'Use an HTTP(S) image URL. File uploads are not supported.'
        })}<div class="form-grid">${field('caption', 'Caption', {})}${field('displayOrder', 'Display order', {
          ...numeric(0, 1000, list.length),
          required: true
        })}</div><p data-feedback hidden></p><button class="button secondary" type="submit">Add photo</button></form>`;
        bindForm($('#photo-form'), async data => {
          await api(`/rentals/${id}/photos`, {
            method: 'POST',
            body: data
          });
          await media(id);
        });
        for (const button of document.querySelectorAll('[data-delete-photo]')) action(button, async () => {
          if (!confirm('Remove this photo from the listing?')) return;
          await api(`/rentals/${id}/photos/${button.dataset.deletePhoto}`, {
            method: 'DELETE'
          });
          await media(id);
        });
      }
      // Default the calendar to 30 days starting today in the rental's time zone.
      async function calendar(id, rental) {
        const start = today(rental.propertyTimeZone);
        $('#calendar-tools').innerHTML = `<h2>Manage availability</h2><form id="calendar-form" class="stack"><div class="form-grid">${field('start', 'View from', {
          type: 'date',
          value: start,
          required: true
        })}${field('end', 'View until (exclusive)', {
          type: 'date',
          value: addDays(start, 30),
          required: true
        })}</div><p data-feedback hidden></p><button class="button secondary" type="submit">View dates</button></form><div id="calendar-days" class="calendar-days"></div><form id="block-form" class="stack"><h3>Block or reopen a date</h3><div class="form-grid">${field('date', 'Date', {
          type: 'date',
          required: true,
          min: start
        })}${field('isBlocked', 'Availability', {
          options: [['true', 'Block this date'], ['false', 'Remove manual block']]
        })}</div>${field('blockedReason', 'Reason (private)', {
          maxLength: 500
        })}<p class="small muted">A reserved day cannot be blocked or reopened manually.</p><p data-feedback hidden></p><button class="button secondary" type="submit">Update date</button></form>`;
        // Query availability for the selected interval and color each returned day by its state.
        async function days() {
          const submittedForm = $('#calendar-form'),
            a = submittedForm.elements.start.value,
            button = submittedForm.elements.end.value;
          const list = await api(`/rentals/${id}/availability?start=${a}&end=${button}`);
          if (selected !== id) return;
          $('#calendar-days').innerHTML = list.map(d => `<div class="calendar-day ${d.availabilityStatus === 'Available' ? '' : 'unavailable'}"><strong>${date(d.date)}</strong><br>${esc(d.availabilityStatus)}</div>`).join('');
        }
        bindForm($('#calendar-form'), days);
        // Convert the select's text to a boolean and PUT a manual date block/unblock.
        bindForm($('#block-form'), async (d, form) => {
          await api(`/rentals/${id}/availability/${d.date}`, {
            method: 'PUT',
            body: {
              isBlocked: d.isBlocked === 'true',
              blockedReason: d.blockedReason
            }
          });
          notice($('[data-feedback]', form), 'Availability updated.', 'success');
          await days();
        });
        await days();
      }
      // Load this owned rental's bookings and render cards with host controls enabled.
      async function reservations(id, rental, page = 1) {
        const result = await api(`/rentals/${id}/bookings?page=${page}&pageSize=5`);
        if (selected !== id) return;
        $('#host-bookings').innerHTML = result.items.length ? result.items.map(button => `<article class="panel booking-record" id="host-${esc(button.bookingId)}">Loading reservation…</article>`).join('') : '<p class="muted">Your guest reservations will appear here.</p>';
        await Promise.all(result.items.map(button => bookingRecord(button, $(`#host-${button.bookingId}`), true, rental)));
        if (selected === id) pager($('#host-booking-pages'), result, page => reservations(id, rental, page));
      }
      // List guest reviews and submit the owner's response through the review endpoint.
      async function reviews(id) {
        const list = await all(`/rentals/${id}/reviews`);
        if (selected !== id) return;
        $('#host-reviews').innerHTML = list.length ? list.map(review => `<div data-review="${esc(review.reviewId)}">${reviewCard(review)}<form class="stack">${field(`response-${review.reviewId}`, 'Your response', {
          type: 'textarea',
          maxLength: 4000,
          value: review.hostResponse || '',
          required: true
        })}<p data-feedback hidden></p><button class="button secondary" type="submit">Save response</button></form></div>`).join('') : '<p class="muted">Reviews appear after guests complete their stays.</p>';
        for (const row of document.querySelectorAll('[data-review]')) bindForm($('form', row), async (_, form) => {
          await api(`/reviews/${row.dataset.review}/host-response`, {
            method: 'PUT',
            body: {
              hostResponse: $('textarea', form).value.trim()
            }
          });
          await reviews(id);
        });
      }
      // A null ID opens an empty listing form; otherwise start by editing the first owned rental.
      action($('#add-property'), () => edit(null));
      await refreshList();
      if (rentals.length) await edit(rentals[0].rentalId);else await edit(null);
    };
    return render;
  }
  function homeHero() {
    return `<section class="hero"><div class="container"><span class="eyebrow">STAY A LITTLE. FEEL AT HOME.</span><h1>Make yourself<br>at home in T-Town.</h1><p>Game-day weekends. Family visits. A change of scenery.<br>Find a space that makes the stay yours.</p><a class="button" href="#app" data-focus-app>Find your place <span aria-hidden="true">&rarr;</span></a></div></section>`;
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
    const page = pages[routePath];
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
    context.api = createApiClient(controller.signal);
    context.ui = createUI(context);
    context.stays = createStaysPage(context);
    const app = document.getElementById('app');
    const feedback = document.getElementById('page-feedback');
    document.body.dataset.page = context.page;
    document.title = `${page?.title || 'Page not found'} | T-Town Rentals`;
    app.className = context.page === 'home' ? '' : 'container page-content';
    app.textContent = 'Loading?';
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
      if (app.textContent.trim() === 'Loading?') {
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
    if (link.hasAttribute('data-focus-app')) {
      event.preventDefault();
      document.getElementById('app').focus();
      document.getElementById('search-form')?.scrollIntoView();
    } else if (link.getAttribute('href')?.startsWith('#/')) {
      event.preventDefault();
      navigate(link.getAttribute('href'));
    }
  });
  document.addEventListener('error', event => {
    if (event.target instanceof HTMLImageElement) event.target.replaceWith(Object.assign(document.createElement('div'), {
      className: 'photo-placeholder',
      textContent: 'Photo unavailable'
    }));
  }, true);
  void renderRoute();
})();
