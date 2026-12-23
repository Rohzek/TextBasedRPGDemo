/**
 * Browser chrome around the game: fullscreen toggle, the mobile
 * "Add to Home Screen" offer, the /rpg/ service worker, and keeping
 * the layout above the on-screen keyboard. No game logic here.
 *
 * Install story, per platform:
 * - Android/Chrome: `beforeinstallprompt` is captured and the
 *   button fires the real install prompt.
 * - iOS Safari: there is no programmatic prompt and iPhone Safari
 *   has no element Fullscreen API either, so the button opens a
 *   step sheet (Share -> Add to Home Screen -> Add) and the
 *   standalone Home Screen launch is the fullscreen path.
 * - The offer is mobile-only, title-screen only (CSS), hidden when
 *   already standalone/installed, and dismissible with the
 *   dismissal remembered -- it never nags.
 *
 * The service worker (web/sw.js) is scoped to this directory
 * (./ = /rpg/ in production) so the game installs beside, never
 * instead of, rohzek.com itself; the site worker already refuses
 * to intercept /rpg/, and this worker refuses everything outside
 * its own scope (notably /api/).
 */

export const INSTALL_DISMISSED_KEY = "rpg:ui:install-dismissed";

export interface InstallEnvironment {
	/** Running as an installed app (standalone display mode). */
	standalone: boolean;
	/** iPhone/iPad Safari (incl. iPadOS desktop-UA with touch). */
	ios: boolean;
	/** Android browser. */
	android: boolean;
	/** Small/coarse-pointer screen: phones, not desktop. */
	mobile: boolean;
	/** Player dismissed the offer before. */
	dismissed: boolean;
}

/** True for iPhone/iPod/iPad, incl. iPadOS reporting a Mac UA. */
export function isIos(userAgent: string, platform: string, maxTouchPoints: number): boolean {
	if (/iPhone|iPad|iPod/i.test(userAgent)) {
		return true;
	}
	return platform === "MacIntel" && maxTouchPoints > 1;
}

export function isAndroid(userAgent: string): boolean {
	return /Android/i.test(userAgent);
}

/**
 * Whether the install button may show at all. Android shows it
 * even before `beforeinstallprompt` arrives (the click then opens
 * the menu-steps sheet); desktop never shows it.
 */
export function shouldOfferInstall(env: InstallEnvironment): boolean {
	if (env.standalone || env.dismissed || !env.mobile) {
		return false;
	}
	return env.ios || env.android;
}

/** Which install path a click takes. */
export function installAction(env: InstallEnvironment, hasPrompt: boolean): "prompt" | "ios-sheet" | "menu-sheet" {
	if (hasPrompt && !env.ios) {
		return "prompt";
	}
	return env.ios ? "ios-sheet" : "menu-sheet";
}

/** Element fullscreen exists (not iPhone Safari; iPad/desktop yes). */
export function fullscreenSupported(doc: {
	fullscreenEnabled?: boolean;
	documentElement?: { requestFullscreen?: unknown } | null;
}): boolean {
	return doc.fullscreenEnabled === true
		&& typeof doc.documentElement?.requestFullscreen === "function";
}

interface BeforeInstallPromptEvent extends Event {
	prompt(): Promise<void>;
	userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

function readDismissed(): boolean {
	try {
		return window.localStorage.getItem(INSTALL_DISMISSED_KEY) === "1";
	} catch {
		return false;
	}
}

function rememberDismissed(): void {
	try {
		window.localStorage.setItem(INSTALL_DISMISSED_KEY, "1");
	} catch {
		// Private mode: the offer just returns next visit.
	}
}

function environment(): InstallEnvironment {
	const standalone = window.matchMedia("(display-mode: standalone)").matches
		|| window.matchMedia("(display-mode: fullscreen)").matches
		|| (navigator as { standalone?: boolean }).standalone === true;
	return {
		standalone,
		ios: isIos(navigator.userAgent, navigator.platform, navigator.maxTouchPoints),
		android: isAndroid(navigator.userAgent),
		mobile: window.matchMedia("(max-width: 48rem)").matches
			|| window.matchMedia("(pointer: coarse)").matches,
		dismissed: readDismissed(),
	};
}

function say(message: string): void {
	const status = document.getElementById("toolbar-status");
	if (status !== null) {
		status.textContent = message;
	}
}

/** Fullscreen toggle with the iPhone-Safari fallback note. */
function wireFullscreen(): void {
	const button = document.getElementById("fullscreen-button");
	if (!(button instanceof HTMLButtonElement)) {
		return;
	}
	const syncLabel = (): void => {
		const active = document.fullscreenElement !== null;
		button.textContent = active ? "✕" : "⛶";
		button.setAttribute("aria-label", active ? "Exit fullscreen" : "Toggle fullscreen");
		button.title = active ? "Exit fullscreen" : "Fullscreen";
	};
	document.addEventListener("fullscreenchange", syncLabel);
	syncLabel();
	button.addEventListener("click", () => {
		if (document.fullscreenElement !== null) {
			void document.exitFullscreen().catch(() => undefined);
			return;
		}
		if (!fullscreenSupported(document)) {
			// iPhone Safari: no element fullscreen. Standalone
			// Home Screen launch is the fullscreen path there.
			say("Fullscreen isn't available in this browser — "
				+ "Add to Home Screen and launch RPG from there for fullscreen.");
			return;
		}
		void document.documentElement.requestFullscreen()
			.catch(() => say("Fullscreen was blocked by the browser."));
	});
}

/** The dismissible mobile-only install offer + step sheet. */
function wireInstall(): void {
	const wrap = document.getElementById("install-wrap");
	const button = document.getElementById("install-button");
	const dismiss = document.getElementById("install-dismiss");
	const sheet = document.getElementById("install-sheet");
	if (wrap === null || !(button instanceof HTMLButtonElement)) {
		return;
	}
	let deferred: BeforeInstallPromptEvent | null = null;

	const refresh = (): void => {
		wrap.hidden = !shouldOfferInstall(environment());
	};
	refresh();

	window.addEventListener("beforeinstallprompt", (event) => {
		event.preventDefault();
		deferred = event as BeforeInstallPromptEvent;
		refresh();
	});
	window.addEventListener("appinstalled", () => {
		deferred = null;
		rememberDismissed();
		wrap.hidden = true;
	});

	const openSheet = (ios: boolean): void => {
		const iosSteps = document.getElementById("install-steps-ios");
		const otherSteps = document.getElementById("install-steps-other");
		if (iosSteps !== null) iosSteps.hidden = !ios;
		if (otherSteps !== null) otherSteps.hidden = ios;
		if (sheet instanceof HTMLDialogElement) {
			if (typeof sheet.showModal === "function") {
				sheet.showModal();
			} else {
				sheet.setAttribute("open", "");
			}
		}
	};

	button.addEventListener("click", () => {
		const env = environment();
		const action = installAction(env, deferred !== null);
		if (action === "prompt" && deferred !== null) {
			const promptEvent = deferred;
			deferred = null;
			void promptEvent.prompt()
				.then(() => promptEvent.userChoice)
				.then((choice) => {
					if (choice.outcome === "accepted") {
						rememberDismissed();
						wrap.hidden = true;
					}
					// Declined the native prompt: keep the small
					// button (dismissible) rather than nagging.
				})
				.catch(() => openSheet(false));
			return;
		}
		openSheet(action === "ios-sheet");
	});

	dismiss?.addEventListener("click", () => {
		rememberDismissed();
		wrap.hidden = true;
	});
	document.getElementById("install-sheet-close")?.addEventListener("click", () => {
		if (sheet instanceof HTMLDialogElement) {
			sheet.close();
		}
	});
	sheet?.addEventListener("click", (event) => {
		if (event.target === sheet && sheet instanceof HTMLDialogElement) {
			sheet.close();
		}
	});
}

/**
 * Keep the whole layout above the on-screen keyboard. iOS Safari
 * does not resize the layout viewport for the keyboard (100dvh
 * stays full height and the input hides underneath); the visual
 * viewport does shrink, so mirror it into --app-height while it is
 * shorter than the layout viewport. Pinch-zoom (scale != 1) is
 * left alone.
 */
function wireKeyboardViewport(): void {
	const vv = window.visualViewport;
	if (vv === null || vv === undefined) {
		return;
	}
	const apply = (): void => {
		const keyboardOpen = vv.scale <= 1.01 && vv.height < window.innerHeight - 1;
		if (keyboardOpen) {
			document.documentElement.style.setProperty("--app-height", `${Math.round(vv.height)}px`);
			document.body.classList.add("keyboard-open");
			window.scrollTo(0, 0);
		} else {
			document.documentElement.style.removeProperty("--app-height");
			document.body.classList.remove("keyboard-open");
		}
	};
	vv.addEventListener("resize", apply);
	vv.addEventListener("scroll", apply);
	window.addEventListener("orientationchange", () => window.setTimeout(apply, 60));
	apply();
}

/** Register the /rpg/-scoped worker; never on file:// or http LAN. */
function registerServiceWorker(): void {
	if (!("serviceWorker" in navigator)) {
		return;
	}
	const secure = window.location.protocol === "https:"
		|| window.location.hostname === "localhost"
		|| window.location.hostname === "127.0.0.1";
	if (!secure) {
		return;
	}
	window.addEventListener("load", () => {
		navigator.serviceWorker.register("sw.js", { scope: "./" })
			.catch(() => undefined);
	});
}

/** Wire all browser chrome. Safe if index.html predates the hooks. */
export function initPwaChrome(): void {
	wireFullscreen();
	wireInstall();
	wireKeyboardViewport();
	registerServiceWorker();
}
