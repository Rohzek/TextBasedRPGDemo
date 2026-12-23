import { describe, test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";

import {
	fullscreenSupported,
	installAction,
	isAndroid,
	isIos,
	shouldOfferInstall,
	type InstallEnvironment,
} from "../src/ui/PwaUI.js";

// Pure-logic tests for the install/fullscreen chrome, plus the
// shipped manifest: the /rpg/ app must install beside, never
// instead of, rohzek.com itself (distinct id/scope/start_url).

const env = (over: Partial<InstallEnvironment>): InstallEnvironment => ({
	standalone: false,
	ios: false,
	android: false,
	mobile: true,
	dismissed: false,
	...over,
});

describe("platform detection", () => {
	test("iPhone/iPad UAs and iPadOS desktop UA with touch", () => {
		assert.equal(isIos("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)", "iPhone", 5), true);
		assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X)", "MacIntel", 5), true);
		assert.equal(isIos("Mozilla/5.0 (Macintosh; Intel Mac OS X)", "MacIntel", 0), false);
		assert.equal(isIos("Mozilla/5.0 (Linux; Android 14)", "Linux armv8l", 5), false);
	});

	test("Android UA", () => {
		assert.equal(isAndroid("Mozilla/5.0 (Linux; Android 14; Pixel 8)"), true);
		assert.equal(isAndroid("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)"), false);
	});
});

describe("shouldOfferInstall", () => {
	test("mobile iOS/Android, not installed, not dismissed", () => {
		assert.equal(shouldOfferInstall(env({ ios: true })), true);
		assert.equal(shouldOfferInstall(env({ android: true })), true);
	});

	test("hidden when standalone, dismissed, desktop, or other", () => {
		assert.equal(shouldOfferInstall(env({ ios: true, standalone: true })), false);
		assert.equal(shouldOfferInstall(env({ android: true, dismissed: true })), false);
		assert.equal(shouldOfferInstall(env({ android: true, mobile: false })), false);
		assert.equal(shouldOfferInstall(env({})), false);
	});
});

describe("installAction", () => {
	test("Android prompt when captured, sheets otherwise", () => {
		assert.equal(installAction(env({ android: true }), true), "prompt");
		assert.equal(installAction(env({ android: true }), false), "menu-sheet");
		assert.equal(installAction(env({ ios: true }), false), "ios-sheet");
		// iOS never gets a programmatic prompt, even if an event
		// somehow fired.
		assert.equal(installAction(env({ ios: true }), true), "ios-sheet");
	});
});

describe("fullscreenSupported", () => {
	test("needs enabled flag and requestFullscreen (not iPhone Safari)", () => {
		assert.equal(fullscreenSupported({
			fullscreenEnabled: true,
			documentElement: { requestFullscreen: () => undefined },
		}), true);
		assert.equal(fullscreenSupported({
			fullscreenEnabled: false,
			documentElement: {},
		}), false);
		assert.equal(fullscreenSupported({ documentElement: null }), false);
	});
});

describe("manifest.webmanifest", () => {
	// Compiled tests live in dist-js/tests/, the manifest in web/.
	const webRoot = new URL("../../", import.meta.url);
	const manifest = JSON.parse(
		readFileSync(new URL("manifest.webmanifest", webRoot), "utf8"),
	) as {
		id: string;
		start_url: string;
		scope: string;
		display: string;
		theme_color: string;
		icons: Array<{ src: string; sizes: string; purpose: string }>;
	};

	test("dedicated /rpg/ identity, standalone, theme matches page", () => {
		assert.equal(manifest.id, "/rpg/");
		assert.equal(manifest.start_url, "/rpg/");
		assert.equal(manifest.scope, "/rpg/");
		assert.equal(manifest.display, "standalone");
		assert.equal(manifest.theme_color, "#05070f");
	});

	test("standalone fills screen: 100vh, no lvh/dvh, top safe bar", () => {
		// iOS Home Screen standalone reports 100dvh short by the
		// status-bar height (black band at the bottom, layout
		// shifted up). The standalone block must pin the body to
		// the viewport edges at 100lvh, and the root element
		// must paint the page colour so no sliver is raw black.
		const css = readFileSync(new URL("src/ui/rpg.css", webRoot), "utf8");
		assert.match(css, /@media \(display-mode: standalone\), \(display-mode: fullscreen\)/);
		assert.match(css, /position: fixed;\s+inset: 0;/);
		assert.doesNotMatch(css, /height: 100lvh/);
		assert.match(css, /height: 100vh;/);
		assert.match(css, /height: env\(safe-area-inset-top\);/);
		assert.match(css, /html \{\s+(\/\*[\s\S]*?\*\/\s+)?background: var\(--bg\);/);
		const index = readFileSync(new URL("index.html", webRoot), "utf8");
		assert.match(index, /viewport-fit=cover/);
		assert.match(index, /apple-mobile-web-app-status-bar-style" content="black-translucent"/);
	});

	test("192/512/maskable icons exist on disk", () => {
		const bySize = new Map(manifest.icons.map((i) => [`${i.sizes}:${i.purpose}`, i.src]));
		assert.ok(bySize.has("192x192:any"));
		assert.ok(bySize.has("512x512:any"));
		assert.ok(bySize.has("512x512:maskable"));
		for (const icon of manifest.icons) {
			assert.ok(existsSync(new URL(icon.src, webRoot)), icon.src);
		}
		assert.ok(existsSync(new URL("icons/apple-touch-icon.png", webRoot)));
		assert.ok(existsSync(new URL("sw.js", webRoot)));
	});
});
