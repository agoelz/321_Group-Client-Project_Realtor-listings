(() => {
'use strict';
window.TTown ||= {};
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
    const headers = { Accept: 'application/json' };
    if (body !== undefined && !(body instanceof FormData)) headers['Content-Type'] = 'application/json';
    const auth = !anonymous && session();
    if (auth) headers.Authorization = `Bearer ${auth.token}`;
    let response;
    try {
        response = await fetch(`${apiBase()}/api${path}`, {
            method, headers, body: body instanceof FormData ? body : body === undefined ? undefined : JSON.stringify(body),
            signal: signal || AbortSignal.timeout(20000), credentials: 'omit', cache: 'no-store'
        });
    } catch (error) {
        if (error.name === 'AbortError') throw error;
        throw new ApiError('Cannot reach the rental service. Start the API and check Connection settings below. For HTTPS, trust the development certificate first.', 0);
    }
    if (response.status === 204) return null;
    const data = await response.json().catch(() => null);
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

window.TTown.api = { defaultBase, apiBase, setBase, session, saveSession, signOut, ApiError, api, all };
})();
