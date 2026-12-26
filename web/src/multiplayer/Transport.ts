/**
 * WebRTC data-channel transport (host <-> each guest, star shape).
 *
 * The host browser is authoritative; guests never talk to each
 * other directly. Signaling (offer/answer/ICE exchange) goes
 * through the rohzek backend when available, or through manual
 * copy-paste invite codes as a fallback. Once the data channel is
 * open, all party traffic is peer-to-peer.
 *
 * STUN only (Google's public server); no TURN relay in the
 * prototype, so some strict-NAT pairs may fail to connect -- the
 * UI says so plainly instead of pretending.
 */

import { SignalingClient } from "./Signaling.js";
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
];

export function webRtcAvailable(): boolean {
	return typeof RTCPeerConnection !== "undefined";
}

class RtcPeer implements PeerChannel {
	onMessage: ((text: string) => void) | null = null;
	onClose: (() => void) | null = null;
	readonly pc: RTCPeerConnection;
	private channel: RTCDataChannel | null = null;
	private closed = false;

	constructor() {
		this.pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
		this.pc.onconnectionstatechange = () => {
			const state = this.pc.connectionState;
			if ((state === "failed" || state === "closed" || state === "disconnected")
					&& !this.closed) {
				this.closed = true;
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
	private pollTimer: ReturnType<typeof setInterval> | null = null;
	private after = 0;
	code = "";
	private hostToken = "";
	onGuestChannel: ((guestId: string, channel: PeerChannel) => void) | null = null;
	onError: ((message: string) => void) | null = null;

	constructor(signaling = new SignalingClient()) {
		this.signaling = signaling;
	}

	async start(hostName: string): Promise<string> {
		const room = await this.signaling.createRoom(hostName);
		this.code = room.code;
		this.hostToken = room.hostToken;
		this.pollTimer = setInterval(() => { void this.poll(); }, 1000);
		return this.code;
	}

	private async poll(): Promise<void> {
		try {
			const { messages, next } = await this.signaling.pollSignals(
				this.code, this.hostToken, this.after);
			this.after = next;
			for (const message of messages) {
				await this.handleSignal(message.from, message.kind, message.payload);
			}
		} catch (error) {
			this.onError?.(error instanceof Error ? error.message : String(error));
		}
	}

	private async handleSignal(from: string, kind: string, payload: string): Promise<void> {
		if (kind === "join") {
			// A guest arrived in the room: offer them a channel.
			const peer = new RtcPeer();
			this.peers.set(from, peer);
			const channel = peer.createChannel();
			channel.onopen = () => this.onGuestChannel?.(from, peer);
			peer.pc.onicecandidate = (event) => {
				if (event.candidate !== null) {
					void this.signaling.sendSignal(this.code, this.hostToken,
						from, "ice", JSON.stringify(event.candidate.toJSON()));
				}
			};
			const offer = await peer.pc.createOffer();
			await peer.pc.setLocalDescription(offer);
			await this.signaling.sendSignal(this.code, this.hostToken,
				from, "offer", JSON.stringify(offer));
			return;
		}
		const peer = this.peers.get(from);
		if (peer === undefined) return;
		if (kind === "answer") {
			await peer.pc.setRemoteDescription(JSON.parse(payload));
		} else if (kind === "ice") {
			try { await peer.pc.addIceCandidate(JSON.parse(payload)); }
			catch { /* candidate for a closing peer */ }
		}
	}

	stop(): void {
		if (this.pollTimer !== null) clearInterval(this.pollTimer);
		for (const peer of this.peers.values()) peer.close();
		this.peers.clear();
		if (this.code !== "") void this.signaling.closeRoom(this.code, this.hostToken);
	}
}

/** Guest side with backend signaling: join a room by code. */
export class GuestTransport {
	private readonly signaling: SignalingClient;
	private peer: RtcPeer | null = null;
	private pollTimer: ReturnType<typeof setInterval> | null = null;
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
		peer.pc.ondatachannel = (event) => peer.attachChannel(event.channel);
		peer.pc.onicecandidate = (event) => {
			if (event.candidate !== null) {
				void this.signaling.sendSignal(code, joined.guestToken,
					"host", "ice", JSON.stringify(event.candidate.toJSON()));
			}
		};
		return new Promise<PeerChannel>((resolve, reject) => {
			const timeout = setTimeout(() => {
				this.stop();
				reject(new Error("Timed out waiting for the host. "
					+ "Check the code, and that the host still has the party open."));
			}, 30_000);
			peer.pc.ondatachannel = (event) => {
				peer.attachChannel(event.channel);
				event.channel.onopen = () => {
					clearTimeout(timeout);
					if (this.pollTimer !== null) clearInterval(this.pollTimer);
					resolve(peer);
				};
			};
			const poll = async (): Promise<void> => {
				try {
					const { messages, next } = await this.signaling.pollSignals(
						code, joined.guestToken, this.after);
					this.after = next;
					for (const message of messages) {
						if (message.kind === "offer") {
							await peer.pc.setRemoteDescription(JSON.parse(message.payload));
							const answer = await peer.pc.createAnswer();
							await peer.pc.setLocalDescription(answer);
							await this.signaling.sendSignal(code, joined.guestToken,
								"host", "answer", JSON.stringify(answer));
						} else if (message.kind === "ice") {
							try { await peer.pc.addIceCandidate(JSON.parse(message.payload)); }
							catch { /* late candidate */ }
						}
					}
				} catch (error) {
					clearTimeout(timeout);
					reject(error instanceof Error ? error : new Error(String(error)));
				}
			};
			this.pollTimer = setInterval(() => { void poll(); }, 1000);
			void poll();
		});
	}

	stop(): void {
		if (this.pollTimer !== null) clearInterval(this.pollTimer);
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
		await this.peer.pc.setRemoteDescription({ type: "answer", sdp: signal.sdp });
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
		await this.peer.pc.setRemoteDescription({ type: "offer", sdp: signal.sdp });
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
