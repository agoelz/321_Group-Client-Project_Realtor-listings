const sampleProperties = [
    { id: 'magnolia', name: 'Magnolia House', location: 'Tuscaloosa, AL', price: 225, guests: 8, bedrooms: 4, baths: 3, description: 'A welcoming home with room for the whole group, a landscaped entrance, and space to relax after a day in T-Town.', amenities: 'Full kitchen, Wi-Fi, free parking', availability: 'available', blocked: [], bookings: [{ start: '2026-10-16', end: '2026-10-19' }, { start: '2026-11-06', end: '2026-11-09' }] },
    { id: 'riverwood', name: 'Riverwood Getaway', location: 'Northport, AL', price: 295, guests: 10, bedrooms: 5, baths: 4, description: 'Gather together in a spacious home with a shaded patio and garden, just a short trip from Tuscaloosa.', amenities: 'Patio, garden, full kitchen', availability: 'available', blocked: [], bookings: [{ start: '2026-10-23', end: '2026-10-26' }] },
    { id: 'parkside', name: 'Parkside Retreat', location: 'Tuscaloosa, AL', price: 175, guests: 6, bedrooms: 3, baths: 2, description: 'A quiet, pet-friendly retreat with bright living spaces and natural wood finishes. Make yourself at home for a family weekend.', amenities: 'Pets welcome, full kitchen, free parking', availability: 'available', blocked: [], bookings: [{ start: '2026-10-09', end: '2026-10-12' }] }
];
const form = document.querySelector('#property-form');
const status = document.querySelector('#owner-status');
let properties = structuredClone(sampleProperties);
let selectedId;
let draft;
let dirty = false;

function validRange(range) {
    return range && /^\d{4}-\d{2}-\d{2}$/.test(range.start) && /^\d{4}-\d{2}-\d{2}$/.test(range.end) && range.start < range.end;
}

function formatDate(date) {
    return new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}
function overlaps(a, b) { return a.start < b.end && b.start < a.end; }
function mayDiscard() { return !dirty || window.confirm('Discard unsaved property changes?'); }

function renderList() {
    const list = document.querySelector('#property-list');
    list.replaceChildren();
    document.querySelector('#properties-title').textContent = `Your properties (${properties.length})`;
    for (const property of properties) {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = 'owner-property';
        button.setAttribute('aria-pressed', String(property.id === selectedId));
        const title = document.createElement('strong');
        title.textContent = property.name;
        const location = document.createElement('span');
        location.textContent = property.location;
        const details = document.createElement('span');
        details.textContent = `$${property.price.toFixed(2)} / night · ${property.availability === 'paused' ? 'Paused' : 'Available'}`;
        button.append(title, location, details);
        button.addEventListener('click', () => { if (mayDiscard()) openProperty(property); });
        list.append(button);
    }
}

function renderDates() {
    for (const [key, selector] of [['blocked', '#blocked-dates'], ['bookings', '#booked-dates']]) {
        const list = document.querySelector(selector);
        list.replaceChildren();
        if (!draft[key].length) {
            const item = document.createElement('li');
            item.textContent = key === 'blocked' ? 'No dates blocked.' : 'No booked stays for this property.';
            list.append(item);
        }
        draft[key].sort((a, b) => a.start.localeCompare(b.start)).forEach((range, index) => {
            const item = document.createElement('li');
            const label = `${formatDate(range.start)} – ${formatDate(range.end)}`;
            const text = document.createElement('span');
            text.textContent = label;
            item.append(text);
            if (key === 'blocked') {
                const remove = document.createElement('button');
                remove.type = 'button';
                remove.className = 'owner-remove';
                remove.textContent = 'Remove';
                remove.setAttribute('aria-label', `Remove blocked dates ${label}`);
                remove.addEventListener('click', () => {
                    draft.blocked.splice(index, 1);
                    dirty = true;
                    renderDates();
                    document.querySelector('#block-dates').focus();
                });
                item.append(remove);
            }
            list.append(item);
        });
    }
}

function openProperty(property) {
    selectedId = property?.id || null;
    draft = property ? structuredClone(property) : { name: '', location: '', price: '', guests: 2, bedrooms: 1, baths: 1, description: '', amenities: '', availability: 'available', blocked: [], bookings: [] };
    form.reset();
    for (const key of ['name', 'location', 'price', 'guests', 'bedrooms', 'baths', 'description', 'amenities', 'availability']) {
        form.elements.namedItem(key).value = draft[key];
    }
    document.querySelector('#editor-title').textContent = property ? property.name : 'Add a new property';
    document.querySelector('#editor-label').textContent = property ? 'Listing details' : 'Grow your collection';
    dirty = false;
    renderList();
    renderDates();
}

form.addEventListener('input', () => { dirty = true; });
document.querySelector('#add-property').addEventListener('click', () => {
    if (mayDiscard()) { openProperty(null); document.querySelector('#property-name').focus(); }
});
document.querySelector('#cancel-edit').addEventListener('click', () => {
    if (mayDiscard()) openProperty(properties.find(p => p.id === selectedId) || properties[0]);
});
document.querySelector('#block-dates').addEventListener('click', () => {
    const start = document.querySelector('#block-start');
    const end = document.querySelector('#block-end');
    const range = { start: start.value, end: end.value };
    if (!validRange(range)) {
        status.textContent = 'Choose both blocked dates, with checkout after the start date.';
        (!start.value ? start : end).focus();
        return;
    }
    if ([...draft.bookings, ...draft.blocked].some(existing => overlaps(existing, range))) {
        status.textContent = 'Those dates overlap a booked stay or another blocked period. Choose an open date range.';
        start.focus();
        return;
    }
    draft.blocked.push(range);
    dirty = true;
    start.value = '';
    end.value = '';
    renderDates();
    status.textContent = 'Blocked dates added to this draft. Save property to keep them.';
});

form.addEventListener('submit', event => {
    event.preventDefault();
    if (document.querySelector('#block-start').value || document.querySelector('#block-end').value) {
        status.textContent = 'Add the blocked date range or clear both date fields before saving.';
        document.querySelector('#block-dates').focus();
        return;
    }
    const saved = { ...draft, id: selectedId || `property-${crypto.randomUUID()}` };
    for (const key of ['name', 'location', 'description', 'amenities', 'availability']) saved[key] = form.elements.namedItem(key).value.trim();
    if (!saved.name || !saved.location || !saved.description) {
        status.textContent = 'Enter a property name, location, and description; these cannot be only spaces.';
        return;
    }
    for (const key of ['price', 'guests', 'bedrooms', 'baths']) saved[key] = Number(form.elements.namedItem(key).value);
    const next = selectedId ? properties.map(p => p.id === selectedId ? saved : p) : [...properties, saved];
    properties = next;
    openProperty(saved);
    status.textContent = `${saved.name} saved for this page session. Changes will be lost when the page is reloaded.`;
});
window.addEventListener('beforeunload', event => {
    if (dirty) { event.preventDefault(); event.returnValue = ''; }
});
openProperty(properties[0]);
