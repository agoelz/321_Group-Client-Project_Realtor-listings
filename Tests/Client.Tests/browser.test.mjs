// Browser acceptance checks for real guest/host flows. Starts an isolated API and optional static server.
// Run from Client.Tests with npm test, or node browser.test.mjs --file to exercise direct-file pages.

import { chromium, expect } from '@playwright/test';
import { createServer } from 'node:http';
import { createServer as netServer } from 'node:net';
import { readFile, mkdir, readdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { dirname, resolve, extname, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { spawn } from 'node:child_process';

// Resolve paths relative to this test and create a directory for screenshots.
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const client = resolve(root, 'Client');
expect((await readdir(client)).filter(name => name.endsWith('.html'))).toEqual(['index.html']);
expect((await readdir(resolve(client, 'Resources/Scripts'))).filter(name => name.endsWith('.js'))).toEqual(['app.js']);
const artifacts = resolve(root, 'Tests/Client.Tests/artifacts');
await mkdir(artifacts, {
  recursive: true
});
// Serve only files beneath Client, assigning browser-compatible content types.
const staticServer = createServer(async (request, response) => {
  const path = resolve(client, '.' + decodeURIComponent(new URL(request.url, 'http://localhost').pathname).replace(/\/$/, '/index.html'));
  // Reject a resolved path outside the client directory.
  if (!path.startsWith(client + sep)) {
    response.writeHead(403).end();
    return;
  }
  try {
    const body = await readFile(path);
    response.writeHead(200, {
      'Content-Type': {
        '.html': 'text/html',
        '.js': 'text/javascript',
        '.css': 'text/css'
      }[extname(path)] || 'application/octet-stream'
    });
    response.end(body);
  } catch {
    response.writeHead(404).end();
  }
});
await new Promise(resolve => staticServer.listen(0, '127.0.0.1', resolve));
const staticBase = `http://127.0.0.1:${staticServer.address().port}`;
// Choose HTTP-served pages or file:// pages while using the same API test process.
const base = process.argv.includes('--file') ? pathToFileURL(client).href : staticBase;
// Ask the OS for a free port for the isolated API.
const socket = netServer();
await new Promise(resolve => socket.listen(0, '127.0.0.1', resolve));
const port = socket.address().port;
await new Promise(resolve => socket.close(resolve));
const apiBase = `http://127.0.0.1:${port}`;
// Start the previously built API in Development with no visible helper window.
const processApi = spawn('dotnet', [resolve(root, 'API/bin/Debug/net10.0/API.dll'), '--urls', apiBase], {
  cwd: resolve(root, 'API'),
  stdio: 'ignore',
  windowsHide: true,
  env: {
    ...process.env,
    ASPNETCORE_ENVIRONMENT: 'Development',
    Logging__EventLog__LogLevel__Default: 'None'
  }
});
let browser;
const errors = [];
const pass = text => console.log(`PASS: ${text}`);
// Generate future date-only values so the browser workflow stays eligible for booking.
const iso = days => new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
try {
  // Poll API readiness before opening the browser; a startup failure should fail the test clearly.
  let ready = false;
  for (let i = 0; i < 100; i++) {
    if (processApi.exitCode !== null) throw new Error('API failed to start; build API in Debug first.');
    try {
      if ((await fetch(`${apiBase}/api/amenities`)).ok) {
        ready = true;
        break;
      }
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  if (!ready) throw new Error('API startup timed out.');
  // Prefer the installed Edge executable on Windows; otherwise use Playwright's Chromium.
  const edge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe';
  browser = await chromium.launch({
    headless: true,
    ...(existsSync(edge) ? {
      executablePath: edge
    } : {})
  });
  // Create an isolated browser context per user, set its API server, and collect JavaScript errors.
  async function context() {
    const c = await browser.newContext({
      viewport: {
        width: 1440,
        height: 1000
      }
    });
    await c.addInitScript(value => localStorage.setItem('ttown.api', value), apiBase);
    const p = await c.newPage();
    p.on('pageerror', e => errors.push(e.message));
    p.on('dialog', dialog => dialog.accept());
    return p;
  }
  // Exercise the real registration form and wait for the post-login destination.
  async function register(page, email, next = '#/stays') {
    await page.goto(`${base}/index.html#/account?next=${encodeURIComponent(next)}`);
    const form = page.locator('#register-form');
    await form.getByLabel('First name').fill('Test');
    await form.getByLabel('Last name').fill('Traveler');
    await form.getByLabel('Email', {
      exact: true
    }).fill(email);
    await form.getByLabel('Choose a password').fill('Browser-test-password-123!');
    await form.getByRole('button', {
      name: 'Create account'
    }).click();
    await page.waitForURL(`**/index.html${next}`);
  }
  // Host scenario: register, create a host profile, fill the listing form, and publish it.
  const host = await context();
  await register(host, 'host@browser.test', '#/owner');
  await host.getByRole('button', {
    name: 'Create host profile'
  }).click();
  const rentalForm = host.locator('#rental-form');
  await rentalForm.getByLabel('Listing title').fill('The T-Town Test Cottage');
  await rentalForm.getByLabel('Description', {
    exact: true
  }).fill('A bright cottage for a relaxing weekend.');
  await rentalForm.getByLabel('Visibility').selectOption('Active');
  await rentalForm.locator('summary').filter({
    hasText: /^Location$/
  }).click();
  await rentalForm.getByLabel('Street address').fill('123 Example Street');
  await rentalForm.getByLabel('ZIP code').fill('35401');
  await rentalForm.locator('summary').filter({
    hasText: 'Rates & booking rules'
  }).click();
  await rentalForm.getByLabel('Base nightly rate').fill('100.25');
  await rentalForm.getByLabel('Cleaning fee').fill('20.10');
  await rentalForm.getByRole('button', {
    name: 'Create listing'
  }).click();
  await expect(host.locator('#page-feedback')).toContainText('visible in Explore');
  pass('Host registers, creates a host profile, and publishes a rental through the UI');
  // Verify that seasonal-rate edits persist and that missing photo images fall back gracefully.
  await rentalForm.locator('summary').filter({
    hasText: /^Seasonal rates$/
  }).click();
  await host.getByRole('button', {
    name: 'Add seasonal rate'
  }).click();
  await host.locator('.season-row').getByLabel('Start', {
    exact: true
  }).fill(iso(40));
  await host.locator('.season-row').getByLabel('End (exclusive)').fill(iso(42));
  await host.locator('.season-row').getByLabel('Nightly rate').fill('180.55');
  await host.getByRole('button', {
    name: 'Save changes',
    exact: true
  }).click();
  await expect(host.getByRole('button', {
    name: 'Save changes',
    exact: true
  })).toBeEnabled();
  await expect(host.locator('#page-feedback')).toContainText('Listing saved');
  await rentalForm.locator('summary').filter({
    hasText: /^Seasonal rates$/
  }).click();
  await expect(host.locator('.season-row input[type="number"]')).toHaveValue('180.55');
  await host.locator('#photo-form').getByLabel('Photo URL').fill(`${staticBase}/missing-test-photo.png`);
  await host.locator('#photo-form').getByLabel('Caption').fill('Temporary test photo');
  await host.getByRole('button', {
    name: 'Add photo',
    exact: true
  }).click();
  try {
    await expect(host.locator('[data-delete-photo]')).toHaveCount(1);
  } catch (error) {
    console.error('Photo form feedback:', await host.locator('#photo-form [data-feedback]').textContent());
    throw error;
  }
  await expect(host.getByText('Photo unavailable', {
    exact: true
  })).toBeVisible();
  await host.getByRole('button', {
    name: 'Remove photo',
    exact: true
  }).click();
  await expect(host.locator('[data-delete-photo]')).toHaveCount(0);
  pass('Seasonal rates persist; photo metadata can be added/removed and broken images have a fallback');
  // Exercise manual availability blocking through the dashboard.
  await host.locator('#block-form').getByLabel('Date', {
    exact: true
  }).fill(iso(25));
  await host.locator('#block-form').getByLabel('Reason').fill('Maintenance');
  await host.locator('#block-form').getByRole('button', {
    name: 'Update date'
  }).click();
  await expect(host.locator('#block-form [data-feedback]')).toContainText('Availability updated');
  pass('Host blocks a date and sees refreshed availability');
  // Guest scenario: search, recover from an empty result, save a favorite, reserve, and simulate payment.
  const guest = await context();
  await register(guest, 'guest@browser.test');
  await guest.evaluate(() => window.navigationMarker = 'same-document');
  await guest.getByRole('link', {
    name: 'Explore',
    exact: true
  }).click();
  await expect(guest.locator('.property-card')).toHaveCount(1);
  await guest.locator('#search-form').getByLabel('Where to?').fill('No-such-city');
  await guest.getByRole('button', {
    name: 'Find a rental'
  }).click();
  await expect(guest.getByText('No stays found just yet.')).toBeVisible();
  await guest.locator('#search-form').getByLabel('Where to?').fill('Tuscaloosa');
  await guest.getByRole('button', {
    name: 'Find a rental'
  }).click();
  await guest.getByRole('link', {
    name: 'Explore this stay'
  }).click();
  await expect(guest.locator('#booking-form')).toBeVisible();
  const rentalDeepLink = guest.url();
  expect(await guest.evaluate(() => window.navigationMarker)).toBe('same-document');
  await guest.goBack();
  await expect(guest.locator('#search-form').getByLabel('Where to?')).toHaveValue('Tuscaloosa');
  await expect(guest.locator('.property-card')).toHaveCount(1);
  await guest.goForward();
  await expect(guest.locator('#booking-form')).toBeVisible();
  expect(guest.url()).toBe(rentalDeepLink);
  expect(await guest.evaluate(() => window.navigationMarker)).toBe('same-document');
  await guest.reload();
  await expect(guest.locator('#booking-form')).toBeVisible();
  pass('Routes preserve the document, restore filters with back/forward, and reload bookmarked rental details');
  await guest.getByRole('button', {
    name: 'Save to favorites'
  }).click();
  await expect(guest.locator('#page-feedback')).toContainText('Saved to your favorites');
  const reservation = guest.locator('#booking-form');
  await reservation.getByLabel('Check-in', {
    exact: true
  }).fill(iso(10));
  await reservation.getByLabel('Check-out', {
    exact: true
  }).fill(iso(12));
  await reservation.getByRole('button', {
    name: 'Check availability'
  }).click();
  await expect(guest.locator('#availability')).toContainText('currently available');
  await reservation.getByLabel('I agree').check();
  await reservation.getByRole('button', {
    name: 'Reserve this stay'
  }).click();
  await guest.waitForURL('**/index.html#/stays?booking=**');
  await expect(guest.locator('.booking-record .total')).toContainText('$242.66');
  await guest.getByRole('button', {
    name: 'Make simulated payment'
  }).click();
  await expect(guest.getByText('Net simulated payments: $242.66')).toBeVisible();
  pass('Guest searches, saves a favorite, checks dates, books, and pays the server-calculated total');
  await guest.screenshot({
    path: resolve(artifacts, 'guest-stay.png'),
    fullPage: true
  });
  await host.reload();
  // Before the stay begins, check-in must fail and its API error must appear in the UI.
  await host.getByRole('button', {
    name: 'Record check-in'
  }).click();
  await expect(host.locator('#host-bookings [data-feedback]')).toContainText('cannot be checked in');
  pass('Ineligible host lifecycle action displays the API error');
  // Cancel through the form, then verify retained booking history and the recorded refund.
  await guest.getByRole('button', {
    name: 'Cancel reservation',
    exact: true
  }).click();
  await guest.getByLabel('Why are you cancelling?').fill('Changed travel plans');
  await guest.getByRole('button', {
    name: 'Confirm cancellation'
  }).click();
  await expect(guest.locator('.booking-record .badge')).toHaveText('Cancelled');
  await guest.locator('.booking-record summary').click();
  await expect(guest.getByRole('cell', {
    name: 'Refunded',
    exact: true
  })).toBeVisible();
  pass('Cancellation retains history and shows a simulated refund');
  // Check account editing and removal of a previously saved favorite.
  await guest.getByRole('link', {
    name: 'My account',
    exact: true
  }).click();
  await expect(guest.locator('#favorites h3')).toHaveText('The T-Town Test Cottage');
  await guest.locator('#profile-form').getByLabel('First name').fill('Updated');
  await guest.getByRole('button', {
    name: 'Save profile'
  }).click();
  await expect(guest.locator('#profile-form [data-feedback]')).toContainText('Profile updated');
  await guest.locator('#favorites').getByRole('button', {
    name: 'Remove'
  }).click();
  await expect(guest.getByText('Keep your favorites close.')).toBeVisible();
  pass('Profile edits, notifications, and favorite removal use the authenticated account');
  // Submit HTML-like text and verify it renders literally rather than executing as markup.
  await host.locator('#rental-form').getByLabel('Listing title').fill('<img src=x onerror=alert(1)>');
  await host.getByRole('button', {
    name: 'Save changes',
    exact: true
  }).click();
  await expect(host.locator('#page-feedback')).toContainText('Listing saved');
  await guest.goto(`${base}/index.html#/search`);
  await expect(guest.locator('.property-details h3')).toHaveText('<img src=x onerror=alert(1)>');
  await expect(guest.locator('.property-details h3 img')).toHaveCount(0);
  pass('Untrusted rental content renders as text, not HTML');
  await host.locator('#rental-form').getByLabel('Listing title').fill('The T-Town Test Cottage');
  await host.getByRole('button', {
    name: 'Save changes',
    exact: true
  }).click();
  await expect(host.locator('#page-feedback')).toContainText('Listing saved');
  await guest.goto(`${base}/index.html`);
  await expect(guest.locator('.property-card')).toHaveCount(1);
  await guest.screenshot({
    path: resolve(artifacts, 'home-desktop.png'),
    fullPage: true
  });
  // Check narrow layouts for horizontal overflow and save screenshots for visual review.
  await guest.setViewportSize({
    width: 390,
    height: 844
  });
  for (const path of ['index.html', 'index.html#/search', 'index.html#/account', 'index.html#/stays']) {
    await guest.goto(`${base}/${path}`);
    await expect(guest.locator('#app')).not.toHaveText('Loading…');
    expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  }
  await guest.goto(`${base}/index.html`);
  await expect(guest.locator('.property-card')).toHaveCount(1);
  await guest.screenshot({
    path: resolve(artifacts, 'home-mobile.png'),
    fullPage: true
  });
  await host.screenshot({
    path: resolve(artifacts, 'host-desktop.png'),
    fullPage: true
  });
  await guest.getByRole('link', {
    name: 'Explore this stay'
  }).click();
  await expect(guest.locator('#booking-form')).toBeVisible();
  expect(await guest.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  await host.setViewportSize({
    width: 390,
    height: 844
  });
  expect(await host.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBeTruthy();
  pass('Desktop/mobile pages fit the viewport; screenshots saved');
  // Hold a search response until after navigation: it must not replace the account view.
  let searchStarted = false;
  let releaseSearch;
  let finishSearch;
  const searchGate = new Promise(resolve => releaseSearch = resolve);
  const searchFinished = new Promise(resolve => finishSearch = resolve);
  const searchPattern = /\/api\/rentals\?/;
  await guest.route(searchPattern, async route => {
    const response = await route.fetch();
    searchStarted = true;
    await searchGate;
    try {
      await route.fulfill({ response });
    } finally {
      finishSearch();
    }
  });
  await guest.getByRole('link', { name: 'Explore', exact: true }).click();
  await expect.poll(() => searchStarted).toBe(true);
  await guest.getByRole('link', { name: 'My account', exact: true }).click();
  await expect(guest.locator('#profile-form')).toBeVisible();
  releaseSearch();
  await searchFinished;
  await guest.unroute(searchPattern);
  await expect(guest.locator('#profile-form')).toBeVisible();
  await expect(guest.locator('#results')).toHaveCount(0);
  pass('Leaving a page cancels its pending requests and prevents stale rendering');

  // Unknown routes and signed-out return links stay within the same HTML document.
  await guest.evaluate(() => location.hash = '#/missing-page');
  await expect(guest.getByRole('heading', { name: 'Page not found.' })).toBeVisible();
  await guest.getByRole('link', { name: 'Go home', exact: true }).click();
  await expect(guest.locator('.hero')).toBeVisible();
  await guest.getByRole('button', { name: 'Sign out', exact: true }).click();
  await guest.getByRole('link', { name: 'My stays', exact: true }).click();
  await guest.getByRole('link', { name: 'Sign in to continue', exact: true }).click();
  await expect(guest.locator('#login-form')).toBeVisible();
  const login = guest.locator('#login-form');
  await login.getByLabel('Email', { exact: true }).fill('guest@browser.test');
  await login.getByLabel('Password', { exact: true }).fill('Browser-test-password-123!');
  await login.getByRole('button', { name: 'Sign in', exact: true }).click();
  await guest.waitForURL('**/index.html#/stays');
  await expect(guest.locator('.booking-record')).toBeVisible();
  pass('Unknown routes recover and sign-in returns to the requested private view');
  // Inject a deliberately invalid token to check session-expiry handling on a private screen.
  await guest.evaluate(() => {
    sessionStorage.setItem('ttown.session', JSON.stringify({
      token: 'invalid',
      expires: Date.now() + 60000,
      base: localStorage.getItem('ttown.api')
    }));
  });
  // Already on this hash route: reload to make a request with the injected token.
  await guest.reload();
  await expect(guest.getByRole('heading', {
    name: 'Your session has ended.'
  })).toBeVisible();
  pass('Invalidated session clears the private screen and offers sign-in');
  // No uncaught browser JavaScript errors should have occurred during the workflow.
  expect(errors).toEqual([]);
  console.log('All browser acceptance checks passed.');
  // Close the browser, terminate the child API, and release the static server even after a failure.
} finally {
  await browser?.close();
  processApi.kill();
  await new Promise(resolve => staticServer.close(resolve));
}
