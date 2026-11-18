import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { readFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const client = resolve(root, 'Client');
const artifacts = resolve(root, 'Client.Tests/artifacts');
await mkdir(artifacts, { recursive: true });
const staticServer = createServer(async (request, response) => {
    const path = resolve(client, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '/index.html'));
    if (!path.startsWith(client + sep)) { response.writeHead(403).end(); return; }
    try {
        const body = await readFile(path);
        response.writeHead(200, { 'Content-Type': ({ '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css' })[extname(path)] || 'application/octet-stream' });
        response.end(body);
    } catch { response.writeHead(404).end(); }
});
await new Promise(resolve => staticServer.listen(0, '127.0.0.1', resolve));
const staticBase = `http://127.0.0.1:${staticServer.address().port}`;
const base = process.argv.includes('--file') ? pathToFileURL(client).href : staticBase;
const socket = netServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port; await new Promise(resolve => socket.close(resolve));
const apiBase = `http://127.0.0.1:${port}`;
const processApi = spawn('dotnet', [resolve(root, 'API/bin/Debug/net10.0/API.dll'), '--urls', apiBase, '--ConnectionStrings:RentalDb='], {
    cwd: resolve(root, 'API'), stdio: 'ignore', windowsHide: true,
    env: { ...process.env, ASPNETCORE_ENVIRONMENT: 'Development', Logging__EventLog__LogLevel__Default: 'None' }
});
let browser;
const errors = [];
const pass = text => console.log(`PASS: ${text}`);
const iso = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
try {
    let ready = false;
    for (let i = 0; i < 100; i++) {
        if (processApi.exitCode !== null) throw new Error('API failed to start; build API in Debug first.');
        try { if ((await fetch(`${apiBase}/api/amenities`)).ok) { ready = true; break; } } catch {}
        await new Promise(resolve => setTimeout(resolve, 100));
    }
    if (!ready) throw new Error('API startup timed out.');
    const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
    browser = await chromium.launch({ headless: true, ...(existsSync(edge) ? { executablePath: edge } : {}) });
    async function context() {
        const c = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
        await c.addInitScript(value => localStorage.setItem('ttown.api', value), apiBase);
        const p = await c.newPage();
        p.on('pageerror', e => errors.push(e.message));
        p.on('dialog', dialog => dialog.accept());
        return p;
    }
    async function register(page, email, next = 'stays.html') {
        await page.goto(`${base}/account.html?next=${next}`);
        const form = page.locator('#register-form');
        await form.getByLabel('First name').fill('Test'); await form.getByLabel('Last name').fill('Traveler');
        await form.getByLabel('Email', { exact: true }).fill(email); await form.getByLabel('Choose a password').fill('Browser-test-password-123!');
        await form.getByRole('button', { name: 'Create account' }).click();
        await page.waitForURL(`**/${next}`);
    }
    const host = await context();
    await register(host, 'host@browser.test', 'owner.html');
    await host.getByRole('button', { name: 'Create host profile' }).click();
    const rentalForm = host.locator('#rental-form');
    await rentalForm.locator('summary').filter({ hasText: /^Location$/ }).click();
    await rentalForm.getByLabel('State', { exact: true }).fill('');
    await rentalForm.locator('summary').filter({ hasText: /^Location$/ }).click();
    await rentalForm.getByRole('button', { name: 'Create listing' }).click();
    for (const name of ['streetAddress', 'state', 'zipCode', 'listingTitle', 'nightlyRate'])
        await expect(rentalForm.locator(`[name="${name}"]`)).toHaveAttribute('aria-invalid', 'true');
    await expect(rentalForm.getByLabel('Street address')).toBeVisible();
    await rentalForm.getByLabel('Street address').fill('   ');
    await expect(rentalForm.getByLabel('Street address')).toHaveAttribute('aria-invalid', 'true');
    await rentalForm.getByLabel('State', { exact: true }).fill('AL');
    await expect(rentalForm.getByLabel('State', { exact: true })).toHaveAttribute('aria-invalid', 'false');
    await rentalForm.getByLabel('ZIP code').fill('abc');
    await expect(rentalForm.getByLabel('ZIP code')).toHaveAttribute('aria-invalid', 'true');
    await expect(rentalForm.getByLabel('ZIP code')).toHaveCSS('border-bottom-color', 'rgb(180, 35, 24)');
    pass('Invalid fields are underlined together, revealed in collapsed sections, and revalidated on input');
    await rentalForm.getByLabel('Listing title').fill('The T-Town Test Cottage');
    await rentalForm.getByLabel('Description', { exact: true }).fill('A bright cottage for a relaxing weekend.');
    await rentalForm.getByLabel('Visibility').selectOption('Active');
    await rentalForm.locator('details').filter({ has: host.locator('summary', { hasText: /^Location$/ }) }).evaluate(el => el.open = true);
    await rentalForm.getByLabel('Street address').fill('123 Example Street');
    await rentalForm.getByLabel('ZIP code').fill('35401');
    await expect(rentalForm.getByLabel('ZIP code')).toHaveAttribute('aria-invalid', 'false');
    await rentalForm.locator('details').filter({ has: host.locator('summary', { hasText: 'Rates & booking rules' }) }).evaluate(el => el.open = true);
    await rentalForm.getByLabel('Base nightly rate').fill('100.25');
    await rentalForm.getByLabel('Cleaning fee').fill('20.10');
    await rentalForm.getByRole('button', { name: 'Create listing' }).click();
    await expect(host.locator('#page-feedback')).toContainText('visible in Explore');
    pass('Host registers, creates a host profile, and publishes a rental through the UI');
    await rentalForm.locator('summary').filter({ hasText: /^Seasonal rates$/ }).click();
    await host.getByRole('button', { name: 'Add seasonal rate' }).click();
    await host.locator('.season-row').getByLabel('Start', { exact: true }).fill(iso(40));
    await host.locator('.season-row').getByLabel('End (exclusive)').fill(iso(42));
    await host.locator('.season-row').getByLabel('Nightly rate').fill('180.55');
    await host.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(host.getByRole('button', { name: 'Save changes', exact: true })).toBeEnabled();
    await expect(host.locator('#page-feedback')).toContainText('Listing saved');
    await rentalForm.locator('summary').filter({ hasText: /^Seasonal rates$/ }).click();
    await expect(host.locator('.season-row input[type="number"]')).toHaveValue('180.55');
    await host.locator('#photo-form').getByLabel('Photo URL').fill(`${staticBase}/missing-test-photo.png`);
    await host.locator('#photo-form').getByLabel('Caption').fill('Temporary test photo');
    await host.getByRole('button', { name: 'Add photo', exact: true }).click();
    try { await expect(host.locator('[data-delete-photo]')).toHaveCount(1); }
    catch (error) { console.error('Photo form feedback:', await host.locator('#photo-form [data-feedback]').textContent()); throw error; }
    await expect(host.getByText('Photo unavailable', { exact: true })).toBeVisible();
    await host.getByRole('button', { name: 'Remove photo', exact: true }).click();
    await expect(host.locator('[data-delete-photo]')).toHaveCount(0);
    pass('Seasonal rates persist; photo metadata can be added/removed and broken images have a fallback');
    await host.locator('#block-form').getByLabel('Date', { exact: true }).fill(iso(25));
    await host.locator('#block-form').getByLabel('Reason').fill('Maintenance');
    await host.locator('#block-form').getByRole('button', { name: 'Update date' }).click();
    await expect(host.locator('#block-form [data-feedback]')).toContainText('Availability updated');
    pass('Host blocks a date and sees refreshed availability');
    const hostCalendar = host.locator('#host-calendar');
    async function dragDates(page, calendar, from, to) {
        const first = calendar.locator(`[data-day="${from}"]`), last = calendar.locator(`[data-day="${to}"]`);
        await first.scrollIntoViewIfNeeded();
        const a = await first.boundingBox(), b = await last.boundingBox();
        await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
        await page.mouse.down();
        await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
        await page.mouse.up();
    }
    await dragDates(host, hostCalendar, iso(20), iso(22));
    await expect(host.locator('#range-block-form [name="first"]')).toHaveValue(iso(20));
    await host.getByRole('button', { name: 'Block dates', exact: true }).click();
    await expect(host.locator('#range-block-form [data-feedback]')).toContainText('3 nights blocked');
    await expect(hostCalendar.locator(`[data-day="${iso(21)}"]`)).toHaveClass(/blocked/);
    await host.getByRole('button', { name: 'Reopen dates', exact: true }).click();
    await expect(host.locator('#range-block-form [data-feedback]')).toContainText('3 nights reopened');
    await expect(hostCalendar.locator(`[data-day="${iso(21)}"]`)).toHaveClass(/available/);
    await host.screenshot({ path: resolve(artifacts, 'host-calendar.png'), fullPage: true });
    pass('Hosts drag a range to block and reopen multiple nights');
    const guest = await context();
    await register(guest, 'guest@browser.test');
    await guest.getByRole('link', { name: 'Explore', exact: true }).click();
    await expect(guest.locator('.property-card')).toHaveCount(1);
    await guest.locator('#search-form').getByLabel('Where to?').fill('No-such-city');
    await guest.getByRole('button', { name: 'Find a rental' }).click();
    await expect(guest.getByText('No stays found just yet.')).toBeVisible();
    await guest.locator('#search-form').getByLabel('Where to?').fill('Tuscaloosa');
    await guest.getByRole('button', { name: 'Find a rental' }).click();
    await guest.getByRole('link', { name: 'Explore this stay' }).click();
    await guest.getByRole('button', { name: 'Save to favorites' }).click();
    await expect(guest.locator('#page-feedback')).toContainText('Saved to your favorites');
    const reservation = guest.locator('#booking-form');
    const guestCalendar = guest.locator('#booking-calendar');
    await expect(guestCalendar.locator(`[data-day="${iso(25)}"]`)).toHaveClass(/blocked/);
    await guestCalendar.locator(`[data-day="${iso(24)}"]`).click();
    await guestCalendar.locator(`[data-day="${iso(26)}"]`).click();
    await expect(guestCalendar.locator('[data-calendar-feedback]')).toContainText('blocked or reserved');
    await expect(reservation.getByLabel('Check-in', { exact: true })).toHaveValue('');
    await guestCalendar.locator(`[data-day="${iso(24)}"]`).press('Enter');
    await guestCalendar.locator(`[data-day="${iso(25)}"]`).press('Enter');
    await expect(reservation.getByLabel('Check-out', { exact: true })).toHaveValue(iso(25));
    await guestCalendar.getByRole('button', { name: 'Next month' }).click();
    await expect(guestCalendar.locator(`[data-day="${iso(25)}"]`)).toHaveClass(/blocked/);
    await guestCalendar.getByRole('button', { name: 'Previous month' }).click();
    await expect(guestCalendar.locator(`[data-day="${iso(10)}"]`)).toBeVisible();
    await dragDates(guest, guestCalendar, iso(10), iso(12));
    await expect(reservation.getByLabel('Check-in', { exact: true })).toHaveValue(iso(10));
    await expect(reservation.getByLabel('Check-out', { exact: true })).toHaveValue(iso(12));
    await guest.screenshot({ path: resolve(artifacts, 'guest-calendar.png'), fullPage: true });
    await guest.setViewportSize({ width: 390, height: 844 });
    await guestCalendar.scrollIntoViewIfNeeded();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await guest.screenshot({ path: resolve(artifacts, 'guest-calendar-mobile.png'), fullPage: true });
    await guest.setViewportSize({ width: 1440, height: 1000 });
    pass('Guest calendar shows blocks, rejects ranges crossing them, and fills booking dates by dragging');
    await reservation.getByRole('button', { name: 'Check availability' }).click();
    await expect(guest.locator('#availability')).toContainText('currently available');
    await reservation.getByLabel('I agree').check();
    await reservation.getByRole('button', { name: 'Reserve this stay' }).click();
    await guest.waitForURL('**/stays.html?booking=**');
    await expect(guest.locator('.booking-record .total')).toContainText('$242.66');
    await guest.getByRole('button', { name: 'Make simulated payment' }).click();
    await expect(guest.getByText('Net simulated payments: $242.66')).toBeVisible();
    pass('Guest searches, saves a favorite, checks dates, books, and pays the server-calculated total');
    await guest.screenshot({ path: resolve(artifacts, 'guest-stay.png'), fullPage: true });
    await host.reload();
    await expect(host.locator(`#host-calendar [data-day="${iso(10)}"]`)).toHaveClass(/reserved/);
    await expect(host.locator(`#host-calendar [data-day="${iso(10)}"]`)).toBeDisabled();
    await host.getByRole('button', { name: 'Record check-in' }).click();
    await expect(host.locator('#host-bookings [data-feedback]')).toContainText('cannot be checked in');
    pass('Ineligible host lifecycle action displays the API error');
    await guest.getByRole('button', { name: 'Cancel reservation', exact: true }).click();
    await guest.getByLabel('Why are you cancelling?').fill('Changed travel plans');
    await guest.getByRole('button', { name: 'Confirm cancellation' }).click();
    await expect(guest.locator('.booking-record .badge')).toHaveText('Cancelled');
    await guest.locator('.booking-record summary').click();
    await expect(guest.getByRole('cell', { name: 'Refunded', exact: true })).toBeVisible();
    pass('Cancellation retains history and shows a simulated refund');
    await guest.getByRole('link', { name: 'My account', exact: true }).click();
    await expect(guest.locator('#favorites h3')).toHaveText('The T-Town Test Cottage');
    await guest.locator('#profile-form').getByLabel('First name').fill('Updated');
    await guest.getByRole('button', { name: 'Save profile' }).click();
    await expect(guest.locator('#profile-form [data-feedback]')).toContainText('Profile updated');
    await guest.locator('#favorites').getByRole('button', { name: 'Remove' }).click();
    await expect(guest.getByText('Keep your favorites close.')).toBeVisible();
    pass('Profile edits, notifications, and favorite removal use the authenticated account');
    await host.locator('#rental-form').getByLabel('Listing title').fill('<img src=x onerror=alert(1)>');
    await host.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(host.locator('#page-feedback')).toContainText('Listing saved');
    await guest.goto(`${base}/results.html`);
    await expect(guest.locator('.property-details h3')).toHaveText('<img src=x onerror=alert(1)>');
    await expect(guest.locator('.property-details h3 img')).toHaveCount(0);
    pass('Untrusted rental content renders as text, not HTML');
    await host.locator('#rental-form').getByLabel('Listing title').fill('The T-Town Test Cottage');
    await host.getByRole('button', { name: 'Save changes', exact: true }).click();
    await expect(host.locator('#page-feedback')).toContainText('Listing saved');
    await guest.goto(`${base}/index.html`);
    await expect(guest.locator('.property-card')).toHaveCount(1);
    await guest.screenshot({ path: resolve(artifacts, 'home-desktop.png'), fullPage: true });
    await guest.setViewportSize({ width: 390, height: 844 });
    for (const path of ['index.html', 'results.html', 'account.html', 'stays.html']) {
        await guest.goto(`${base}/${path}`);
        await expect(guest.locator('#app')).not.toHaveText('Loading…');
        expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    }
    await guest.goto(`${base}/index.html`);
    await expect(guest.locator('.property-card')).toHaveCount(1);
    await guest.screenshot({ path: resolve(artifacts, 'home-mobile.png'), fullPage: true });
    await host.screenshot({ path: resolve(artifacts, 'host-desktop.png'), fullPage: true });
    await guest.getByRole('link', { name: 'Explore this stay' }).click();
    await expect(guest.locator('#booking-form')).toBeVisible();
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    await host.setViewportSize({ width: 390, height: 844 });
    expect(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
    pass('Desktop/mobile pages fit the viewport; screenshots saved');
    await guest.evaluate(() => { sessionStorage.setItem('ttown.session', JSON.stringify({ token: 'invalid', expires: Date.now() + 60000, base: localStorage.getItem('ttown.api') })); });
    await guest.goto(`${base}/stays.html`);
    await expect(guest.getByRole('heading', { name: 'Your session has ended.' })).toBeVisible();
    pass('Invalidated session clears the private screen and offers sign-in');
    expect(errors).toEqual([]);
    console.log('All browser acceptance checks passed.');
} finally {
    await browser?.close();
    processApi.kill();
    await new Promise(resolve => staticServer.close(resolve));
}
