// Shared form validation and client-side filtering of demonstration listings.
const params = new URLSearchParams(window.location.search);
const isResultsPage = Boolean(document.querySelector('#results-summary'));

document.querySelectorAll('form[action="results.html"]').forEach(form => {
    if (isResultsPage) {
        for (const field of form.elements) {
            if (field.name && field.type !== 'hidden' && params.has(field.name)) {
                field.value = params.get(field.name);
            }
        }
    }
    const arrival = form.elements.namedItem('check-in');
    const departure = form.elements.namedItem('check-out');
    if (arrival && departure) {
        const validateDates = () => {
            departure.min = arrival.value;
            departure.setCustomValidity(arrival.value && departure.value && departure.value <= arrival.value
                ? 'Choose a check-out date after your check-in date.' : '');
        };
        arrival.addEventListener('input', validateDates);
        departure.addEventListener('input', validateDates);
        validateDates();
    }
});

if (isResultsPage) {
    const ai = params.get('mode') === 'ai';
    const prompt = (params.get('q') || '').trim();
    const text = prompt.toLowerCase();
    const cities = ['tuscaloosa', 'northport'].filter(city => text.includes(city));
    const guestMatch = text.match(/(\d+)\s*(?:guests?|people|adults?)/);
    const budgetMatch = text.match(/(?:under|below|up to|max(?:imum)?)\s*\$?\s*(\d+)/);
    const location = (params.get('location') || '').trim().toLowerCase();
    const guests = ai ? Number(guestMatch?.[1] || 0) : Number(params.get('guests') || 0);
    const budget = ai && budgetMatch ? Number(budgetMatch[1]) : Infinity;
    const pets = ai && /\b(pets?|dogs?|cats?)\b/.test(text) && !/\bno pets?\b/.test(text);
    let count = 0;
    document.querySelectorAll('.property-card').forEach(card => {
        const data = card.dataset;
        const cityMatches = ai ? !cities.length || cities.includes(data.city)
            : !location || `${data.city}, alabama`.includes(location);
        const matches = cityMatches && Number(data.guests) >= guests && Number(data.price) <= budget
            && (!pets || data.pets === 'true');
        card.hidden = !matches;
        if (matches) count++;
    });
    document.querySelector('#search-mode').textContent = ai ? 'AI planner · keyword preview' : 'Rental results';
    document.querySelector('#results-summary').textContent = `${count} sample ${count === 1 ? 'rental' : 'rentals'} found. ${ai ? 'Preview matches use city, numeric guest count, budget, and pet keywords only.' : 'Find a place that fits your stay.'}`;
    const details = ai ? (prompt ? [`Your request: “${prompt}”`] : []) : [
        location && `Location: ${params.get('location')}`,
        guests > 0 && `${guests} guests`,
        params.get('check-in') && `Check-in: ${params.get('check-in')}`,
        params.get('check-out') && `Check-out: ${params.get('check-out')}`
    ].filter(Boolean);
    document.querySelector('#search-context').textContent = details.join(' · ');
    document.querySelector('#empty-results').hidden = count !== 0;
}
