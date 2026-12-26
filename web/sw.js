/*
 * RPG service worker -- scoped to /rpg/ (registered with scope
 * "./" from ui/PwaUI.ts) so the game installs beside, never
 * instead of, rohzek.com itself. The site worker (scope /)
 * already refuses to intercept /rpg/; this worker is the mirror:
 * it only ever handles same-origin GETs inside its own scope and
 * never touches /api/ (account sync), /~rohzek, or site pages.
 *
 * Strategy mirrors the site's conservatism:
 * - Navigations are network-first, so a fresh deploy is picked up
 *   on the next load; the precached shell is only an offline
 *   fallback. Navigation responses are never runtime-cached, so
 *   ?seed= URLs never land in Cache Storage.
 * - rpg.js / rpg.css / the handwriting font carry a ?v=<build>
 *   stamp, so cache-first is safe: new build, new URL.
 * - Manifest/icons use stale-while-revalidate.
 *
 * Bump CACHE_VERSION when this file's precache list or strategy
 * changes; old caches are deleted on activate.
 */
const CACHE_VERSION = "rpg-v2";
const SHELL_CACHE = `${CACHE_VERSION}-shell`;
const STATIC_CACHE = `${CACHE_VERSION}-static`;

const PRECACHE = [
	"./",
	"./index.html",
	"./manifest.webmanifest",
	"./icons/icon-192.png",
	"./icons/icon-512.png",
	"./icons/icon-maskable-512.png",
	"./icons/apple-touch-icon.png",
	"./assets/menu-hill.webp",
	"./assets/menu-street.webp",
	"./assets/menu-valley.webp",
];

self.addEventListener("install", (event) => {
	event.waitUntil(
		caches
			.open(SHELL_CACHE)
			.then((cache) => cache.addAll(PRECACHE))
			.then(() => self.skipWaiting()),
	);
});

self.addEventListener("activate", (event) => {
	event.waitUntil(
		caches
			.keys()
			.then((keys) =>
				Promise.all(
					keys
						.filter((key) => key.startsWith("rpg-")
							&& key !== SHELL_CACHE && key !== STATIC_CACHE)
						.map((key) => caches.delete(key)),
				),
			)
			.then(() => self.clients.claim()),
	);
});

self.addEventListener("fetch", (event) => {
	const { request } = event;
	if (request.method !== "GET") return;

	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;
	// Only our own scope (/rpg/ in production). Everything else --
	// /api/, the site, the file browser -- passes through untouched.
	const scopePath = new URL(self.registration.scope).pathname;
	if (!url.pathname.startsWith(scopePath)) return;

	if (request.mode === "navigate") {
		event.respondWith(
			fetch(request).catch(async () => {
				const shell = await caches.match("./index.html", { ignoreSearch: true })
					?? await caches.match("./", { ignoreSearch: true });
				return shell ?? Response.error();
			}),
		);
		return;
	}

	// Build-stamped bundle/font URLs (?v=<hash>) can never be stale.
	if (url.searchParams.has("v")) {
		event.respondWith(cacheFirst(request));
		return;
	}

	event.respondWith(staleWhileRevalidate(request, event));
});

async function cacheFirst(request) {
	const cached = await caches.match(request);
	if (cached) return cached;
	const response = await fetch(request);
	if (response.ok) {
		const cache = await caches.open(STATIC_CACHE);
		await cache.put(request, response.clone());
	}
	return response;
}

async function staleWhileRevalidate(request, event) {
	const cache = await caches.open(STATIC_CACHE);
	const cached = await cache.match(request);
	const network = fetch(request)
		.then(async (response) => {
			if (response.ok) await cache.put(request, response.clone());
			return response;
		})
		.catch(() => null);
	if (cached) {
		event.waitUntil(network);
		return cached;
	}
	const response = await network;
	return response ?? Response.error();
}
