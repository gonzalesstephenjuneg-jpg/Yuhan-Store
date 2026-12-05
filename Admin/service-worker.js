importScripts('../build-version.js');

const BUILD_ID = self.__APP_BUILD_ID__ || 'development';
const CACHE_NAME = `store-ni-yuhan-admin-${BUILD_ID}`;
const CACHE_PREFIX = 'store-ni-yuhan-admin-';
const APP_SHELL_URL = './store_ni_yuhan_main_branch_soa_system.html';
const APP_FILES = [
    APP_SHELL_URL,
    './styles.css',
    './styles-tailwind.css',
    './app.js',
    './manifest.webmanifest',
    '../supabase-config.js',
    '../supabase-client.js',
    '../build-version.js',
    '../app-update.js',
    '../store-logo.png',
    '../Staff/icons/store-logo-192.png',
    '../Staff/icons/store-logo-512.png'
];
const STATIC_CDN_HOSTS = new Set([
    'cdnjs.cloudflare.com',
    'cdn.jsdelivr.net',
    'fonts.googleapis.com',
    'fonts.gstatic.com'
]);

function isCacheableExternalRequest(request, url) {
    if (!STATIC_CDN_HOSTS.has(url.hostname)) return false;
    return ['script', 'style', 'font'].includes(request.destination)
        || (url.hostname === 'cdnjs.cloudflare.com' && url.pathname.endsWith('/sql-wasm.wasm'));
}

self.addEventListener('install', event => {
    event.waitUntil(
        caches.open(CACHE_NAME)
            .then(cache => cache.addAll(APP_FILES))
            .then(() => self.skipWaiting())
    );
});

self.addEventListener('activate', event => {
    event.waitUntil(
        caches.keys()
            .then(keys => Promise.all(keys
                .filter(key => key.startsWith(CACHE_PREFIX) && key !== CACHE_NAME)
                .map(key => caches.delete(key))))
            .then(() => self.clients.claim())
    );
});

self.addEventListener('fetch', event => {
    if (event.request.method !== 'GET') return;

    const requestUrl = new URL(event.request.url);
    if (requestUrl.origin !== self.location.origin && !isCacheableExternalRequest(event.request, requestUrl)) return;
    if (requestUrl.pathname.endsWith('/build-version.json')) return;

    event.respondWith((async () => {
        const cache = await caches.open(CACHE_NAME);
        const cacheKey = event.request.mode === 'navigate' ? APP_SHELL_URL : event.request;
        const cached = await cache.match(cacheKey);

        try {
            const response = await fetch(event.request);
            if (!response.ok && response.type !== 'opaque') return response;
            await cache.put(cacheKey, response.clone());
            return response;
        } catch (error) {
            if (cached) return cached;
            throw error;
        }
    })());
});
