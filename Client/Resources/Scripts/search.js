(() => {
'use strict';
window.TTown ||= {};
const { api } = window.TTown.api;
const { $, esc, money, field, bindForm, datePair, empty, pager, params, photo, boot, notice } = window.TTown.ui;

boot(async () => {
    $('#app').innerHTML = `${document.body.dataset.page === 'search' ? '<div class="page-heading"><span class="eyebrow">Find your place</span><h1>A stay that feels like you.</h1><p>Explore available homes, choose your dates, and settle in.</p></div>' : ''}
        <section class="search-panel"><h2>Plan your stay</h2><form id="search-form" class="stack"><div class="search-fields">
        ${field('city', 'Where to?', { value: params.get('city') || '', maxLength: 100 })}${field('start', 'Check-in', { type: 'date', value: params.get('start') || '' })}${field('end', 'Check-out', { type: 'date', value: params.get('end') || '' })}${field('guests', 'Guests', { type: 'number', min: 1, max: 100, value: params.get('guests') || '' })}<button class="button primary" type="submit">Find a rental</button></div>
        <details><summary>Price & amenities</summary><div class="form-grid">${field('minPrice', 'Minimum nightly rate ($)', { type: 'number', min: 0, max: 1000000, step: '.01', value: params.get('minPrice') || '' })}${field('maxPrice', 'Maximum nightly rate ($)', { type: 'number', min: 0, max: 1000000, step: '.01', value: params.get('maxPrice') || '' })}</div><p class="input-help">Filters use the base nightly rate. Weekend rates, seasonal prices, and fees may vary.</p><div class="chips" id="amenity-filters"></div></details><p data-feedback hidden></p></form></section>
        <div class="row results-toolbar"><div><span class="eyebrow">Room to make memories</span><h2>Find your next getaway</h2></div><p id="result-count" class="muted" role="status"></p></div><div id="results" class="property-grid"></div><div id="pagination" class="pager"></div>`;
    const form = $('#search-form'); datePair(form);
    const aiPanel = document.createElement('section'); aiPanel.className = 'panel ai-search-panel';
    aiPanel.innerHTML = `<h2>Find a stay with AI</h2><p>Describe what matters to you. The manual filters above still apply.</p><form id="ai-search-form" class="stack">${field('query', 'What are you looking for?', { type: 'textarea', required: true, maxLength: 1000, help: 'For example: a quiet place with laundry and room for a family. Put firm dates, guest counts, prices, and amenities in the filters above.' })}<label class="check"><input type="checkbox" name="petsAllowed">Only properties that allow pets</label><p class="small muted">Your query and public listing details are sent to OpenAI. AI explanations may be imperfect; verify the listing before booking.</p><p data-feedback hidden></p><button type="submit" class="button primary">Find AI matches</button></form><p id="ai-notice" role="status"></p><div id="ai-results" class="property-grid"></div>`;
    document.querySelector('.search-panel').after(aiPanel);
    let aiGeneration = 0;
    form.addEventListener('input', () => { aiGeneration++; $('#ai-results').replaceChildren(); $('#ai-notice').textContent = 'Filters changed. Run AI search again to apply them.'; });
    bindForm($('#ai-search-form'), async data => {
        if (!form.reportValidity()) throw new Error('Correct the manual filters first.');
        const filters = new FormData(form), body = { query: data.query, petsAllowed: data.petsAllowed, amenityIds: filters.getAll('amenityIds') };
        for (const key of ['city', 'start', 'end']) if (filters.get(key)) body[key] = filters.get(key);
        for (const key of ['guests', 'minPrice', 'maxPrice']) if (filters.get(key)) body[key] = Number(filters.get(key));
        const run = ++aiGeneration;
        $('#ai-results').replaceChildren(); $('#ai-results').setAttribute('aria-busy', 'true'); $('#ai-notice').textContent = 'Finding and comparing matching stays...';
        try {
            const result = await api('/rentals/ai-search', { method: 'POST', body, signal: AbortSignal.timeout(50000) });
            if (run !== aiGeneration) return;
            $('#ai-notice').textContent = result.notice;
            const claims = items => items.map(c => `<li>${esc(c.text)}${c.evidence ? `<details><summary>Listing evidence</summary><q>${esc(c.evidence)}</q></details>` : ''}</li>`).join('');
            $('#ai-results').innerHTML = result.items.length ? result.items.map(hit => {
                const r = hit.rental, link = new URLSearchParams({ id: r.rentalId });
                for (const key of ['start', 'end', 'guests']) if (body[key]) link.set(key, body[key]);
                return `<article class="property-card panel" data-ai-rental="${esc(r.rentalId)}"><h3>${esc(r.listingTitle)}</h3><p>${esc(r.city)}, ${esc(r.state)} &middot; ${money(r.nightlyRate)} / night &middot; Up to ${r.maximumGuests} guests</p><h4>Matches</h4><ul>${claims(hit.matches)}</ul><h4>Tradeoffs or unknowns</h4><ul>${claims(hit.caveats)}</ul><a class="button secondary" href="booking.html?${esc(link)}">View this property</a></article>`;
            }).join('') : '<p>No AI matches to show. Try fewer filters or use manual search.</p>';
        } catch (e) { if (run === aiGeneration) { $('#ai-notice').textContent = 'Manual search remains available.'; throw e; } }
        finally { $('#ai-results').removeAttribute('aria-busy'); }
    });
    let current = new URLSearchParams(params), generation = 0;
    async function load(page = 1) {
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
                return `<article class="property-card" data-rental="${esc(r.rentalId)}"><div data-photo>${photo('')}</div><div class="property-details"><div class="row"><p>${esc(r.city)}, ${esc(r.state)}</p><span class="small">${r.averageRating == null ? 'New listing' : `★ ${r.averageRating}`}</span></div><h3>${esc(r.listingTitle)}</h3><p class="price">${money(r.nightlyRate)} <span>/ night</span></p><p class="property-facts">Up to ${r.maximumGuests} guests<br>${r.amenities.map(a => esc(a.name)).join(' · ') || 'A space to make your own'}</p><a class="button secondary booking-button" href="booking.html?${esc(query)}">Explore this stay →</a></div></article>`;
            }).join('') : empty('No stays found just yet.', 'Try a different city, fewer filters, or new dates. Hosts can publish the first rental from their dashboard.', '<a class="text-link" href="owner.html">Manage properties →</a>');
            pager($('#pagination'), result, load);
            // Photos are optional; a missing image does not hide a valid listing.
            await Promise.allSettled(result.items.map(async r => {
                const photos = await api(`/rentals/${r.rentalId}/photos?pageSize=1`);
                if (run === generation && photos.items[0]) $(`[data-rental="${r.rentalId}"] [data-photo]`).innerHTML = photo(photos.items[0].imageUrl, photos.items[0].caption || r.listingTitle);
            }));
        } finally { if (run === generation) $('#results').removeAttribute('aria-busy'); }
    }
    bindForm(form, async (_, f) => {
        current = new URLSearchParams();
        for (const [key, value] of new FormData(f)) if (String(value).trim()) current.append(key, value);
        if (current.has('minPrice') && current.has('maxPrice') && Number(current.get('minPrice')) > Number(current.get('maxPrice'))) throw new Error('Maximum price must be at least the minimum price.');
        const address = new URL(location.href);
        address.search = current.toString();
        history.replaceState(null, '', address.href);
        await load();
    });
    const outcomes = await Promise.allSettled([
        load(Number(params.get('page')) || 1),
        api('/amenities?pageSize=100').then(result => { $('#amenity-filters').innerHTML = result.items.map(a => `<label class="check"><input type="checkbox" name="amenityIds" value="${esc(a.amenityId)}" ${params.getAll('amenityIds').includes(a.amenityId) ? 'checked' : ''}>${esc(a.name)}</label>`).join(''); })
    ]);
    const failure = outcomes.find(r => r.status === 'rejected');
    if (failure) { $('#result-count').textContent = 'Unable to load rentals'; notice($('#page-feedback'), failure.reason.message); }
});

window.TTown.search = {  };
})();
