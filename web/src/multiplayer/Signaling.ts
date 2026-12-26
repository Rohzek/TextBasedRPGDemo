/**
 * Client for the rohzek.com party signaling endpoints
 * (Backend/WebsiteAPI/Controllers/RpgPartyController.cs).
 *
 * Signaling only: the backend holds short-lived rooms so two
 * browsers can exchange WebRTC offers/answers/ICE candidates.
 * Game traffic itself is peer-to-peer over data channels and never
 * touches the server. Rooms live in backend memory and expire;
 * no database table is involved.
 *
 *   POST /api/v1/rpg-party/rooms            { HostName }
 *     -> { Code, HostToken, ExpiresAt }
 *   POST /api/v1/rpg-party/rooms/{code}/join { GuestName }
 *     -> { GuestId, GuestToken, HostName }
 *   POST /api/v1/rpg-party/rooms/{code}/signal
 *     { Token, To, Kind, Payload }   Kind: offer|answer|ice
 *   GET  /api/v1/rpg-party/rooms/{code}/signal?token=..&after=n
 *     -> { Messages: [{ Seq, From, Kind, Payload }], Next }
 *   POST /api/v1/rpg-party/rooms/{code}/close { Token }
 *
 * Web uses same-origin /api. Standalone (Tauri) has no site
 * origin, so it bounces signaling through https://rohzek.com/api
 * (backend CORS allows the Tauri origins on these endpoints only).
 * Any failure (backend without the endpoints, offline) surfaces
 * as a thrown Error so the UI can offer manual invite codes.
 */

export interface SignalMessage {
	seq: number;
	from: string;
	kind: "offer" | "answer" | "ice";
	payload: string;
}

export interface CreatedRoom {
	code: string;
	hostToken: string;
	expiresAt: string;
}

export interface JoinedRoom {
	guestId: string;
	guestToken: string;
	hostName: string;
}

type FetchFn = typeof fetch;

import { isStandalone } from "../util/Standalone.js";

export const STANDALONE_SIGNALING_API = "https://rohzek.com/api";

/** Same-origin on web; rohzek.com bounce in standalone. */
export function defaultSignalingApiBase(standalone = isStandalone()): string {
	return standalone ? STANDALONE_SIGNALING_API : "/api";
}

export class SignalingClient {
	private readonly fetchFn: FetchFn;
	private readonly apiBase: string;

	constructor(deps?: { fetchFn?: FetchFn; apiBase?: string; standalone?: boolean }) {
		this.fetchFn = deps?.fetchFn
			?? ((...args: Parameters<FetchFn>) => fetch(...args));
		this.apiBase = (deps?.apiBase ?? defaultSignalingApiBase(deps?.standalone)).replace(/\/$/, "");
	}

	private async request(method: string, path: string, body?: unknown): Promise<any> {
		let response: Response;
		try {
			response = await this.fetchFn(this.apiBase + path, {
				method,
				headers: { "Content-Type": "application/json" },
				body: body === undefined ? undefined : JSON.stringify(body),
			});
		} catch {
			throw new Error("Could not reach the rohzek.com signaling service.");
		}
		let data: any = null;
		try { data = await response.json(); } catch { /* non-JSON */ }
		if (!response.ok) {
			const description = data?.Description ?? data?.description;
			const error = new Error(typeof description === "string" && description !== ""
				? description
				: "Signaling failed (HTTP " + response.status + ").");
			(error as Error & { status?: number }).status = response.status;
			throw error;
		}
		return data;
	}

	async createRoom(hostName: string): Promise<CreatedRoom> {
		const data = await this.request("POST", "/v1/rpg-party/rooms",
			{ HostName: hostName });
		return { code: data.Code, hostToken: data.HostToken, expiresAt: data.ExpiresAt };
	}

	async joinRoom(code: string, guestName: string): Promise<JoinedRoom> {
		const data = await this.request("POST",
			"/v1/rpg-party/rooms/" + encodeURIComponent(code) + "/join",
			{ GuestName: guestName });
		return { guestId: data.GuestId, guestToken: data.GuestToken, hostName: data.HostName };
	}

	async sendSignal(code: string, token: string, to: string,
			kind: SignalMessage["kind"], payload: string): Promise<void> {
		await this.request("POST",
			"/v1/rpg-party/rooms/" + encodeURIComponent(code) + "/signal",
			{ Token: token, To: to, Kind: kind, Payload: payload });
	}

	async pollSignals(code: string, token: string, after: number):
			Promise<{ messages: SignalMessage[]; next: number }> {
		const data = await this.request("GET",
			"/v1/rpg-party/rooms/" + encodeURIComponent(code)
			+ "/signal?token=" + encodeURIComponent(token) + "&after=" + after);
		const messages = (data.Messages ?? []).map((m: any) => ({
			seq: m.Seq, from: m.From, kind: m.Kind, payload: m.Payload,
		}));
		return { messages, next: data.Next ?? after };
	}

	async closeRoom(code: string, token: string): Promise<void> {
		try {
			await this.request("POST",
				"/v1/rpg-party/rooms/" + encodeURIComponent(code) + "/close",
				{ Token: token });
		} catch { /* room expires on its own anyway */ }
	}
}
