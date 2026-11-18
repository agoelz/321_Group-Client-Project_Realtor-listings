(() => {
'use strict';
const { api } = window.TTown.api;
const { esc, today, addDays, notice } = window.TTown.ui;
window.TTown.calendar = function (root, { rentalId, zone, host = false, onSelect }) {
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
})();
