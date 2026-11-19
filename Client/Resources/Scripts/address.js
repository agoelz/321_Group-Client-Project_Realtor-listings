(() => {
'use strict';
window.TTown.addressAutocomplete = form => {
    const input = form.elements.streetAddress;
    const list = document.createElement('div'); list.id = `${input.id}-suggestions`; list.setAttribute('role', 'listbox'); list.hidden = true;
    list.className = 'address-suggestions';
    const status = document.createElement('p'); status.className = 'input-help'; status.setAttribute('role', 'status');
    status.textContent = 'Type at least 3 characters for US address suggestions, or enter your address manually.';
    const credit = document.createElement('p'); credit.className = 'input-help';
    credit.innerHTML = 'Powered by <a href="https://www.geoapify.com/" target="_blank" rel="noopener">Geoapify</a> · <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener">OpenStreetMap contributors</a>';
    input.after(list, status, credit);
    input.setAttribute('role', 'combobox'); input.setAttribute('aria-autocomplete', 'list'); input.setAttribute('aria-controls', list.id); input.setAttribute('aria-expanded', 'false'); input.autocomplete = 'off';
    let timer, controller, sequence = 0, items = [], active = -1, selecting = false;
    function close() { list.hidden = true; input.setAttribute('aria-expanded', 'false'); input.removeAttribute('aria-activedescendant'); active = -1; }
    function cancel() { clearTimeout(timer); controller?.abort(); sequence++; close(); }
    function choose(index) {
        const item = items[index]; if (!item) return;
        cancel(); selecting = true;
        for (const name of ['streetAddress', 'city', 'state', 'zipCode', 'latitude', 'longitude', 'propertyTimeZone']) {
            form.elements[name].value = item[name] ?? '';
            form.elements[name].dispatchEvent(new Event('input', { bubbles: true }));
        }
        selecting = false; status.textContent = 'Address filled. Review the fields and enter any apartment or unit separately.';
        input.focus();
    }
    input.addEventListener('input', () => {
        if (selecting) return;
        cancel(); const run = sequence, text = input.value.trim();
        if (text.length < 3) { status.textContent = 'Type at least 3 characters for suggestions.'; return; }
        status.textContent = 'Looking for addresses…';
        timer = setTimeout(async () => {
            controller = new AbortController();
            try {
                const results = await window.TTown.api.api(`/locations/autocomplete?text=${encodeURIComponent(text)}`, { signal: controller.signal });
                if (run !== sequence || !input.isConnected) return;
                items = results; list.replaceChildren();
                items.forEach((item, index) => {
                    const option = document.createElement('div'); option.id = `${list.id}-${index}`; option.setAttribute('role', 'option'); option.setAttribute('aria-selected', 'false'); option.textContent = item.label;
                    option.addEventListener('pointerdown', e => e.preventDefault()); option.addEventListener('click', () => choose(index)); list.append(option);
                });
                list.hidden = !items.length; input.setAttribute('aria-expanded', String(!!items.length));
                status.textContent = items.length ? 'Choose an address. Use arrow keys and Enter, or click a suggestion.' : 'No matching addresses. Keep typing or enter the fields manually.';
            } catch (e) { if (run === sequence && e.name !== 'AbortError') { close(); status.textContent = e.message + ' You can still enter the address manually.'; } }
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
};
})();

