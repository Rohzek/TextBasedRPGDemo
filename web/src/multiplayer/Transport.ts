/**
 * WebRTC data-channel transport (host <-> each guest, star shape).
 *
 * The host browser is authoritative; guests never talk to each
 * other directly. Signaling (offer/answer/ICE exchange) goes
 * through the rohzek backend when available, or through manual
 * copy-paste invite codes as a fallback. Once the data channel is
 * open, all party traffic is peer-to-peer.
 *
 * STUN only (Google's public servers); no TURN relay in the
 * prototype, so some strict-NAT pairs may fail to connect -- the
 * UI says so plainly instead of pretending.
 *
 * Join-hardening (2026-12-25, first real join timed out): polls
 * are serialized (never overlapping, so a slow signaling response
 * cannot deliver the same join/offer twice), messages are deduped
 * by sequence number, ICE candidates that arrive before the
 * remote description are queued instead of dropped, outbound
 * signals are sent in order, transient poll failures are
 * tolerated, and both sides report which stage a join reached.
 */

import { SignalingClient } from "./Signaling.js";
import type { SignalMessage } from "./Signaling.js";
import { decodeManualSignal, encodeManualSignal } from "./Protocol.js";
import type { ManualSignal } from "./Protocol.js";

export interface PeerChannel {
	send(text: string): void;
	onMessage: ((text: string) => void) | null;
	onClose: (() => void) | null;
	close(): void;
}

const ICE_SERVERS: RTCIceServer[] = [
	{ urls: "stun:stun.l.google.com:19302" },
	{ urls: "stun:stun1.l.google.com:19302" },
	{ urls: "stun:stun2.l.google.com:19302" },
];

export function webRtcAvailable(): boolean {
	return typeof RTCPeerConnection !== "undefined";
}

/**
 * ICE candidates received before the remote description is set
 * cannot be applied yet (addIceCandidate throws) and used to be
 * silently dropped -- on a fast LAN that could be every host
 * candidate. Queue them, dedupe, flush in order once ready.
 */
export class IceCandidateQueue {
	private readonly apply: (candidate: RTCIceCandidateInit) => Promise<void>;
	private pending: RTCIceCandidateInit[] = [];
	private seen = new Set<string>();
	private ready = false;

	constructor(apply: (candidate: RTCIceCandidateInit) => Promise<void>) {
		this.apply = apply;
	}

	async add(candidate: RTCIceCandidateInit): Promise<void> {
		const key = JSON.stringify(candidate);
		if (this.seen.has(key)) return;
		this.seen.add(key);
		if (!this.ready) {
			this.pending.push(candidate);
			return;
		}
		try { await this.apply(candidate); }
		catch { /* candidate for a closing peer */ }
	}

	async markRemoteReady(): Promise<void> {
		this.ready = true;
		const queued = this.pending;
		this.pending = [];
		for (const candidate of queued) {
			try { await this.apply(candidate); }
			catch { /* candidate for a closing peer */ }
		}
	}

	get queuedCount(): number { return this.pending.length; }
}

/** Serialize outbound signal POSTs so offer/answer precede ICE. */
export class SignalOrder {
	private chain: Promise<void> = Promise.resolve();

	run(send: () => Promise<void>): Promise<void> {
		const next = this.chain.then(send, send);
		// Keep the chain alive after a failed send; the caller of
		// this specific send still sees its own rejection.
		this.chain = next.catch(() => undefined);
		return next;
	}
}

/** Messages newer than `after`, in sequence order, deduped. */
export function freshMessages(messages: SignalMessage[],
		after: number): SignalMessage[] {
	const seen = new Set<number>();
	return messages
		.filter(m => m.seq > after && !seen.has(m.seq) && seen.add(m.seq))
		.sort((a, b) => a.seq - b.seq);
}

class RtcPeer implements PeerChannel {
	onMessage: ((text: string) => void) | null = null;
	onClose: (() => void) | null = null;
	/** Fired when ICE/connection fails before the channel opens. */
	onConnectFailed: (() => void) | null = null;
	readonly pc: RTCPeerConnection;
	readonly iceQueue: IceCandidateQueue;
	opened = false;
	private channel: RTCDataChannel | null = null;
	private closed = false;

	constructor() {
		this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
		this.iceQueue = new IceCandidateQueue(
			async (candidate) => { await this.pc.addIceCandidate(candidate); });
		this.pc.onconnectionstatechange = () => {
			const state = this.pc.connectionState;
			if ((state === "failed" || state === "closed" || state === "disconnected")
					&& !this.closed) {
				this.closed = true;
				if (!this.opened) this.onConnectFailed?.();
				this.onClose?.();
			}
		};
		this.pc.oniceconnectionstatechange = () => {
			if (this.pc.iceConnectionState === "failed" && !this.opened
					&& !this.closed) {
				this.closed = true;
				this.onConnectFailed?.();
				this.onClose?.();
			}
		};
	}

	attachChannel(channel: RTCDataChannel): void {
		this.channel = channel;
		channel.onmessage = (event) => {
			if (typeof event.data === "string") this.onMessage?.(event.data);
		};
		channel.onclose = () => {
			if (!this.closed) { this.closed = true; this.onClose?.(); }
		};
	}

	createChannel(): RTCDataChannel {
		const channel = this.pc.createDataChannel("party", { ordered: true });
		this.attachChannel(channel);
		return channel;
	}

	/** Set the remote description, then flush queued ICE. */
	async setRemote(description: RTCSessionDescriptionInit): Promise<void> {
		await this.pc.setRemoteDescription(description);
		await this.iceQueue.markRemoteReady();
	}

	async addIce(payload: string): Promise<void> {
		try {
			await this.iceQueue.add(JSON.parse(payload) as RTCIceCandidateInit);
		} catch { /* malformed candidate */ }
	}

	send(text: string): void {
		if (this.channel !== null && this.channel.readyState === "open") {
			this.channel.send(text);
		}
	}

	close(): void {
		this.closed = true;
		try { this.channel?.close(); } catch { /* already gone */ }
		try { this.pc.close(); } catch { /* already gone */ }
	}

	/** Resolves when ICE gathering finishes (for manual codes). */
	waitForIceComplete(timeoutMs = 10_000): Promise<void> {
		if (this.pc.iceGatheringState === "complete") return Promise.resolve();
		return new Promise(resolve => {
			const timer = setTimeout(resolve, timeoutMs);
			this.pc.onicegatheringstatechange = () => {
				if (this.pc.iceGatheringState === "complete") {
					clearTimeout(timer);
					resolve();
				}
			};
		});
	}
}

/**
 * Host side with backend signaling: create a room, then accept
 * guests as they join. Each guest gets its own peer connection;
 * the host sends them an offer, they answer.
 */
export class HostTransport {
	private readonly signaling: SignalingClient;
	private readonly peers = new Map<string, RtcPeer>();
	private readonly sendOrders = new Map<string, SignalOrder>();
	private pollTimer: ReturnType<typeof setTimeout> | null = null;
	private stopped = false;
	private after = 0;
	private pollErrors = 0;
	code = "";
	private hostToken = "";
	onGuestChannel: ((guestId: string, channel: PeerChannel) => void) | null = null;
	/** A guest entered the room and is being offered a channel. */
	onGuestJoining: ((guestId: string, guestName: string) => void) | null = null;
	/** A guest's connection failed before the channel opened. */
	onGuestFailed: ((guestId: string, guestName: string) => void) | null = null;
	onError: ((message: string) => void) | null = null;

	constructor(signaling = new SignalingClient()) {
		this.signaling = signaling;
	}

	async start(hostName: string): Promise<string> {
		const room = await this.signaling.createRoom(hostName);
		this.code = room.code;
		this.hostToken = room.hostToken;
		this.schedulePoll(0);
		return this.code;
	}

	private schedulePoll(delayMs: number): void {
		if (this.stopped) return;
		this.pollTimer = setTimeout(() => { void this.poll(); }, delayMs);
	}

	private async poll(): Promise<void> {
		if (this.stopped) return;
		try {
			const { messages, next } = await this.signaling.pollSignals(
				this.code, this.hostToken, this.after);
			this.pollErrors = 0;
			for (const message of freshMessages(messages, this.after)) {
				this.after = Math.max(this.after, message.seq);
				await this.handleSignal(message.from, message.kind, message.payload);
			}
			this.after = Math.max(this.after, next);
		} catch (error) {
			if ((error as { status?: number })?.status === 404) {
				// Room is gone (expired, or backend restarted --
				// rooms live in memory). Polling it forever just
				// spams the host screen and floods the typewriter
				// until buttons stop responding. Stop, say it once.
				this.stopped = true;
				this.onError?.("The invite room closed (it expired, or "
					+ "the server restarted). Guests already connected "
					+ "stay connected; new guests cannot join this "
					+ "party. Host a new party to invite more friends.");
				return;
			}
			// Tolerate transient failures; report once per streak.
			this.pollErrors++;
			if (this.pollErrors === 3) {
				this.onError?.("Signaling is having trouble ("
					+ (error instanceof Error ? error.message : String(error))
					+ "). Still trying; guests already connected are unaffected.");
			}
		}
		// Next poll only after this one finished: no overlap, so a
		// slow response can never deliver the same join twice.
		this.schedulePoll(1000);
	}

	private send(guestId: string, kind: SignalMessage["kind"],
			payload: string): Promise<void> {
		let order = this.sendOrders.get(guestId);
		if (order === undefined) {
			order = new SignalOrder();
			this.sendOrders.set(guestId, order);
		}
		return order.run(() => this.signaling.sendSignal(
			this.code, this.hostToken, guestId, kind, payload));
	}

	private async handleSignal(from: string, kind: string, payload: string): Promise<void> {
		if (kind === "join") {
			if (this.peers.has(from)) return; // duplicate join delivery
			const guestName = payload !== "" ? payload : "A guest";
			this.onGuestJoining?.(from, guestName);
			const peer = new RtcPeer();
			this.peers.set(from, peer);
			const channel = peer.createChannel();
			channel.onopen = () => {
				peer.opened = true;
				this.onGuestChannel?.(from, peer);
			};
			peer.onConnectFailed = () => {
				this.peers.delete(from);
				this.sendOrders.delete(from);
				this.onGuestFailed?.(from, guestName);
			};
			peer.pc.onicecandidate = (event) => {
				if (event.candidate !== null) {
					void this.send(from, "ice",
						JSON.stringify(event.candidate.toJSON()))
						.catch(() => undefined);
				}
			};
			const offer = await peer.pc.createOffer();
			await peer.pc.setLocalDescription(offer);
			await this.send(from, "offer", JSON.stringify(offer));
			return;
		}
		const peer = this.peers.get(from);
		if (peer === undefined) return;
		if (kind === "answer") {
			if (peer.pc.signalingState !== "have-local-offer") return;
			await peer.setRemote(JSON.parse(payload));
		} else if (kind === "ice") {
			await peer.addIce(payload);
		}
	}

	stop(): void {
		this.stopped = true;
		if (this.pollTimer !== null) clearTimeout(this.pollTimer);
		for (const peer of this.peers.values()) peer.close();
		this.peers.clear();
		this.sendOrders.clear();
		if (this.code !== "") void this.signaling.closeRoom(this.code, this.hostToken);
	}
}

/** Guest side with backend signaling: join a room by code. */
export class GuestTransport {
	private readonly signaling: SignalingClient;
	private peer: RtcPeer | null = null;
	private pollTimer: ReturnType<typeof setTimeout> | null = null;
	private stopped = false;
	private after = 0;
	hostName = "";

	constructor(signaling = new SignalingClient()) {
		this.signaling = signaling;
	}

	async join(code: string, guestName: string): Promise<PeerChannel> {
		const joined = await this.signaling.joinRoom(code, guestName);
		this.hostName = joined.hostName;
		const peer = new RtcPeer();
		this.peer = peer;
		const order = new SignalOrder();
		const send = (kind: SignalMessage["kind"], payload: string) =>
			order.run(() => this.signaling.sendSignal(
				code, joined.guestToken, "host", kind, payload));
		peer.pc.onicecandidate = (event) => {
			if (event.candidate !== null) {
				void send("ice", JSON.stringify(event.candidate.toJSON()))
					.catch(() => undefined);
			}
		};
		return new Promise<PeerChannel>((resolve, reject) => {
			let settled = false;
			let stage: "waiting-offer" | "connecting" = "waiting-offer";
			const finish = (fn: () => void): void => {
				if (settled) return;
				settled = true;
				clearTimeout(timeout);
				if (this.pollTimer !== null) clearTimeout(this.pollTimer);
				fn();
			};
			const timeout = setTimeout(() => {
				this.stop();
				finish(() => reject(new Error(stage === "waiting-offer"
					? "Timed out waiting for the host to answer. The code "
						+ "was accepted, so check that the host still has "
						+ "the party open, then try again."
					: "The host answered, but the direct connection "
						+ "between your browsers never opened (this is "
						+ "usually a router/NAT issue). Try again, try "
						+ "the manual invite code, or try a different "
						+ "network.")));
			}, 60_000);
			peer.onConnectFailed = () => {
				finish(() => reject(new Error(
					"The direct connection to the host failed "
					+ "(usually a router/NAT issue). Try again, try the "
					+ "manual invite code, or try a different network.")));
			};
			peer.pc.ondatachannel = (event) => {
				peer.attachChannel(event.channel);
				event.channel.onopen = () => {
					peer.opened = true;
					finish(() => resolve(peer));
				};
			};
			const poll = async (): Promise<void> => {
				if (settled || this.stopped) return;
				try {
					const { messages, next } = await this.signaling.pollSignals(
						code, joined.guestToken, this.after);
					for (const message of freshMessages(messages, this.after)) {
						this.after = Math.max(this.after, message.seq);
						if (message.kind === "offer") {
							if (peer.pc.signalingState !== "stable") continue;
							stage = "connecting";
							await peer.setRemote(JSON.parse(message.payload));
							const answer = await peer.pc.createAnswer();
							await peer.pc.setLocalDescription(answer);
							await send("answer", JSON.stringify(answer));
						} else if (message.kind === "ice") {
							await peer.addIce(message.payload);
						}
					}
					this.after = Math.max(this.after, next);
				} catch (error) {
					if ((error as { status?: number })?.status === 404) {
						finish(() => reject(new Error(
							"That party room closed while you were "
							+ "joining (expired, or the server "
							+ "restarted). Ask the host for a fresh "
							+ "invite code.")));
						return;
					}
					// Transient poll failure: keep trying until the
					// overall timeout decides, instead of failing
					// the whole join on one dropped request.
				}
				if (!settled && !this.stopped) {
					this.pollTimer = setTimeout(() => { void poll(); }, 1000);
				}
			};
			void poll();
		});
	}

	stop(): void {
		this.stopped = true;
		if (this.pollTimer !== null) clearTimeout(this.pollTimer);
		this.peer?.close();
	}
}

// ------------------------------------------------------------------
// Manual copy-paste fallback (no backend needed)
// ------------------------------------------------------------------

/** Host: make an invite code; then accept the guest's reply code. */
export class ManualHostPeer {
	private readonly peer = new RtcPeer();

	async inviteCode(): Promise<string> {
		this.peer.createChannel();
		const offer = await this.peer.pc.createOffer();
		await this.peer.pc.setLocalDescription(offer);
		await this.peer.waitForIceComplete();
		const local = this.peer.pc.localDescription;
		return encodeManualSignal({ kind: "offer", sdp: local?.sdp ?? offer.sdp ?? "" });
	}

	async acceptReply(code: string): Promise<PeerChannel> {
		const signal: ManualSignal | null = decodeManualSignal(code);
		if (signal === null || signal.kind !== "answer") {
			throw new Error("That does not look like a guest reply code.");
		}
		await this.peer.setRemote({ type: "answer", sdp: signal.sdp });
		return this.peer;
	}

	close(): void { this.peer.close(); }
}

/** Guest: turn the host's invite code into a reply code. */
export class ManualGuestPeer {
	private readonly peer = new RtcPeer();

	async replyCode(inviteCode: string): Promise<{ code: string; channel: PeerChannel }> {
		const signal = decodeManualSignal(inviteCode);
		if (signal === null || signal.kind !== "offer") {
			throw new Error("That does not look like a host invite code.");
		}
		this.peer.pc.ondatachannel = (event) => this.peer.attachChannel(event.channel);
		await this.peer.setRemote({ type: "offer", sdp: signal.sdp });
		const answer = await this.peer.pc.createAnswer();
		await this.peer.pc.setLocalDescription(answer);
		await this.peer.waitForIceComplete();
		const local = this.peer.pc.localDescription;
		return {
			code: encodeManualSignal({ kind: "answer", sdp: local?.sdp ?? answer.sdp ?? "" }),
			channel: this.peer,
		};
	}

	close(): void { this.peer.close(); }
}
