/**
 * Standalone (Tauri) detection, shared by Settings, the narrator,
 * SyncUI, and main.ts.
 *
 * The reliable signal is `__TAURI_INTERNALS__`, which Tauri v2
 * always injects into its webview. `__TAURI__` (the global API
 * surface) only exists when `withGlobalTauri` is on AND the
 * capability grants it -- relying on it alone made the standalone
 * build think it was a browser: the narrator fell back to the
 * WebLLM downloader ("downloading 0%") instead of the bundled
 * native model, and the account-sync banner showed. Check both,
 * internals first.
 */
export function nativeInvoke():
		((cmd: string, args?: unknown) => Promise<unknown>) | null
{
	const g = globalThis as Record<string, any>;
	const internals = g.__TAURI_INTERNALS__;
	if (internals && typeof internals.invoke === "function")
	{
		return (cmd, args) => internals.invoke(cmd, args);
	}
	const t = g.__TAURI__;
	const invoke = t?.core?.invoke ?? t?.invoke ?? null;
	return typeof invoke === "function"
		? (cmd, args) => invoke(cmd, args) : null;
}

/** True inside the standalone Tauri app, false in a browser. */
export function isStandalone(): boolean
{
	const g = globalThis as Record<string, unknown>;
	return "__TAURI_INTERNALS__" in g || "__TAURI__" in g;
}

/** Ask the native shell to clean up (llama-server) and exit. */
export async function quitStandalone(): Promise<boolean>
{
	const invoke = nativeInvoke();
	if (invoke === null) return false;
	try {
		await invoke("quit_app");
		return true;
	} catch {
		return false;
	}
}
