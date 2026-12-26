/**
 * Party state machine (multiplayer prototype, 0.8.0-alpha).
 *
 * Pure, transport-free logic so it is fully unit-testable: members,
 * downed / death saves / revive, party wipe, and votes for major
 * unrecoverable actions. The host browser owns the one authoritative
 * Party instance; guests only ever see snapshots of it.
 *
 * Vote rule (Erika's design): a major action needs a party vote and
 * the vote can only pass if the host votes yes. Defaults chosen for
 * the prototype: the proposer counts as a yes vote (so a host who
 * proposes has voted yes), a host "no" fails the vote immediately
 * (veto), otherwise yes must beat no among votes cast once every
 * connected member has voted or the vote times out; a tie fails.
 *
 * Downed rule: in multiplayer, dropping to 0 HP downs you instead of
 * killing you. Death saves are d20: 10+ succeeds, below fails, a
 * natural 20 revives you at 1 HP, a natural 1 counts as two
 * failures. Three successes stabilise you; three failures kill you.
 * Any healing above 0 HP revives you and clears the saves. Damage
 * while downed adds a failure (two on a critical hit). True death
 * only happens on failed saves or a party wipe (everyone down/dead).
 */

export type MemberStatus = "conscious" | "downed" | "stable" | "dead";

export interface PartyMember {
	id: string;
	name: string;
	isHost: boolean;
	connected: boolean;
	level: number;
	className: string;
	race: string | null;
	hp: number;
	maxHp: number;
	status: MemberStatus;
	saveSuccesses: number;
	saveFailures: number;
	/** Where they are standing (independent movement); unset = unknown. */
	zone?: string;
	tileId?: string;
}

export interface Vote {
	id: number;
	action: string;
	proposerId: string;
	/** memberId -> yes/no; absent = not voted yet. */
	votes: Map<string, boolean>;
	createdAt: number;
	timeoutMs: number;
	resolved: boolean;
	passed: boolean;
	reason: string;
}

export const MAX_PARTY_SIZE = 6;
export const DEFAULT_VOTE_TIMEOUT_MS = 60_000;

export class Party {
	readonly members: PartyMember[] = [];
	private voteSeq = 0;
	activeVote: Vote | null = null;

	constructor(host: Omit<PartyMember, "isHost" | "connected" | "status" | "saveSuccesses" | "saveFailures">) {
		this.members.push({ ...host, isHost: true, connected: true,
			status: host.hp > 0 ? "conscious" : "downed",
			saveSuccesses: 0, saveFailures: 0 });
	}

	host(): PartyMember {
		return this.members.find(m => m.isHost) as PartyMember;
	}

	member(id: string): PartyMember | null {
		return this.members.find(m => m.id === id) ?? null;
	}

	memberByName(name: string): PartyMember | null {
		const wanted = name.trim().toLowerCase();
		return this.members.find(m => m.name.toLowerCase() === wanted) ?? null;
	}

	/** Add a guest; returns an error string, or null on success. */
	addGuest(guest: Omit<PartyMember, "isHost" | "connected" | "status" | "saveSuccesses" | "saveFailures">): string | null {
		if (this.members.length >= MAX_PARTY_SIZE) {
			return "The party is full (" + MAX_PARTY_SIZE + " members).";
		}
		if (this.member(guest.id) !== null) {
			return "That guest is already in the party.";
		}
		if (this.memberByName(guest.name) !== null) {
			return "Someone named " + guest.name + " is already in the party.";
		}
		this.members.push({ ...guest, isHost: false, connected: true,
			status: guest.hp > 0 ? "conscious" : "downed",
			saveSuccesses: 0, saveFailures: 0 });
		return null;
	}

	setConnected(id: string, connected: boolean): void {
		const m = this.member(id);
		if (m !== null) m.connected = connected;
	}

	/** Record where a member is standing (independent movement). */
	setPosition(id: string, zone: string, tileId: string): void {
		const m = this.member(id);
		if (m !== null) {
			m.zone = zone;
			m.tileId = tileId;
		}
	}

	connectedMembers(): PartyMember[] {
		return this.members.filter(m => m.connected && m.status !== "dead");
	}

	consciousMembers(): PartyMember[] {
		return this.members.filter(m => m.connected && m.status === "conscious");
	}

	/** Everyone connected is down, stable, or dead: nobody can act. */
	isWipe(): boolean {
		const alive = this.members.filter(m => m.connected && m.status !== "dead");
		return alive.length > 0 && alive.every(m => m.status !== "conscious");
	}

	/** True when multiplayer downed rules should replace permadeath. */
	hasConsciousAlly(exceptId: string): boolean {
		return this.consciousMembers().some(m => m.id !== exceptId);
	}

	// --------------------------------------------------------------
	// Damage / healing / downed
	// --------------------------------------------------------------

	/**
	 * Apply damage. Returns narration lines. Dropping to 0 HP downs
	 * the member (never straight to dead) unless they were already
	 * downed, where damage adds death-save failures.
	 */
	applyDamage(id: string, amount: number, critical = false): string[] {
		const m = this.member(id);
		if (m === null || m.status === "dead" || amount <= 0) return [];
		if (m.status === "downed" || m.status === "stable") {
			m.status = "downed";
			const failures = critical ? 2 : 1;
			m.saveFailures = Math.min(3, m.saveFailures + failures);
			const lines = [m.name + " is hit while down! Death save failures: "
				+ m.saveFailures + "/3."];
			if (m.saveFailures >= 3) lines.push(this.kill(m));
			return lines;
		}
		m.hp = Math.max(0, m.hp - amount);
		if (m.hp === 0) {
			m.status = "downed";
			m.saveSuccesses = 0;
			m.saveFailures = 0;
			return [m.name + " drops to 0 HP and is DOWNED -- not dead. "
				+ "Heal them, or they roll death saves."];
		}
		return [m.name + " takes " + amount + " damage (" + m.hp + "/" + m.maxHp + " HP)."];
	}

	/** Healing above 0 revives a downed/stable member, clearing saves. */
	applyHealing(id: string, amount: number): string[] {
		const m = this.member(id);
		if (m === null || m.status === "dead" || amount <= 0) return [];
		const wasDown = m.status === "downed" || m.status === "stable";
		m.hp = Math.min(m.maxHp, m.hp + amount);
		if (wasDown && m.hp > 0) {
			m.status = "conscious";
			m.saveSuccesses = 0;
			m.saveFailures = 0;
			return [m.name + " is healed back to consciousness at "
				+ m.hp + "/" + m.maxHp + " HP!"];
		}
		return [m.name + " heals " + amount + " HP (" + m.hp + "/" + m.maxHp + ")."];
	}

	/**
	 * One death save for a downed member. `roll` is the host-rolled
	 * d20 (host is authoritative for dice). Returns narration lines.
	 */
	deathSave(id: string, roll: number): string[] {
		const m = this.member(id);
		if (m === null || m.status !== "downed") return [];
		if (roll >= 20) {
			m.hp = 1;
			m.status = "conscious";
			m.saveSuccesses = 0;
			m.saveFailures = 0;
			return [m.name + " rolls a natural 20 on their death save and "
				+ "gasps back to consciousness at 1 HP!"];
		}
		if (roll <= 1) {
			m.saveFailures = Math.min(3, m.saveFailures + 2);
			const lines = [m.name + " rolls a natural 1 -- two death save "
				+ "failures (" + m.saveFailures + "/3)."];
			if (m.saveFailures >= 3) lines.push(this.kill(m));
			return lines;
		}
		if (roll >= 10) {
			m.saveSuccesses += 1;
			if (m.saveSuccesses >= 3) {
				m.status = "stable";
				m.saveSuccesses = 0;
				m.saveFailures = 0;
				return [m.name + " rolls " + roll + " -- third success. "
					+ m.name + " is stable, unconscious but alive."];
			}
			return [m.name + " rolls " + roll + " -- death save success ("
				+ m.saveSuccesses + "/3 successes, " + m.saveFailures + "/3 failures)."];
		}
		m.saveFailures += 1;
		const lines = [m.name + " rolls " + roll + " -- death save failure ("
			+ m.saveSuccesses + "/3 successes, " + m.saveFailures + "/3 failures)."];
		if (m.saveFailures >= 3) lines.push(this.kill(m));
		return lines;
	}

	/** A conscious ally stabilises a downed member (medicine check done by caller). */
	stabilize(id: string): string[] {
		const m = this.member(id);
		if (m === null || m.status !== "downed") return [];
		m.status = "stable";
		m.saveSuccesses = 0;
		m.saveFailures = 0;
		return [m.name + " is stabilised -- unconscious, but no longer dying."];
	}

	private kill(m: PartyMember): string {
		m.status = "dead";
		m.hp = 0;
		return m.name + " has died. Three failed death saves -- this death is real.";
	}

	// --------------------------------------------------------------
	// Votes for major unrecoverable actions
	// --------------------------------------------------------------

	/**
	 * Start a vote. The proposer's yes is recorded immediately.
	 * Returns null if a vote is already running.
	 */
	startVote(action: string, proposerId: string, now = Date.now(),
			timeoutMs = DEFAULT_VOTE_TIMEOUT_MS): Vote | null {
		if (this.activeVote !== null && !this.activeVote.resolved) return null;
		const vote: Vote = {
			id: ++this.voteSeq,
			action,
			proposerId,
			votes: new Map([[proposerId, true]]),
			createdAt: now,
			timeoutMs,
			resolved: false,
			passed: false,
			reason: "",
		};
		this.activeVote = vote;
		this.tryResolveVote(now);
		return vote;
	}

	/** Record a vote; returns the vote if it just resolved, else null. */
	castVote(memberId: string, yes: boolean, now = Date.now()): Vote | null {
		const vote = this.activeVote;
		if (vote === null || vote.resolved) return null;
		if (this.member(memberId) === null) return null;
		vote.votes.set(memberId, yes);
		return this.tryResolveVote(now) ? vote : null;
	}

	/** Resolve on timeout; returns the vote if it just resolved. */
	tickVote(now = Date.now()): Vote | null {
		const vote = this.activeVote;
		if (vote === null || vote.resolved) return null;
		return this.tryResolveVote(now) ? vote : null;
	}

	private tryResolveVote(now: number): boolean {
		const vote = this.activeVote;
		if (vote === null || vote.resolved) return false;
		const host = this.host();
		const hostVote = vote.votes.get(host.id);
		// Host veto: immediate, no waiting for anyone else.
		if (hostVote === false) {
			return this.resolve(vote, false, "The host voted no. Vetoed.");
		}
		const eligible = this.connectedMembers();
		const allVoted = eligible.every(m => vote.votes.has(m.id));
		const timedOut = now - vote.createdAt >= vote.timeoutMs;
		if (!allVoted && !timedOut) return false;
		if (hostVote !== true) {
			return this.resolve(vote, false,
				"The host did not vote yes, so it cannot pass.");
		}
		let yes = 0;
		let no = 0;
		for (const v of vote.votes.values()) {
			if (v) yes++; else no++;
		}
		if (yes > no) {
			return this.resolve(vote, true,
				"Passed " + yes + " to " + no + ", host included.");
		}
		return this.resolve(vote, false,
			"Failed " + yes + " to " + no + " (a tie does not pass).");
	}

	private resolve(vote: Vote, passed: boolean, reason: string): boolean {
		vote.resolved = true;
		vote.passed = passed;
		vote.reason = reason;
		return true;
	}

	/** Plain JSON snapshot for guests / the party list. */
	snapshot(): PartySnapshot {
		return {
			members: this.members.map(m => ({ ...m })),
			vote: this.activeVote === null ? null : {
				id: this.activeVote.id,
				action: this.activeVote.action,
				proposerId: this.activeVote.proposerId,
				votes: Object.fromEntries(this.activeVote.votes),
				resolved: this.activeVote.resolved,
				passed: this.activeVote.passed,
				reason: this.activeVote.reason,
			},
			wipe: this.isWipe(),
		};
	}

	partyListText(): string {
		const lines = ["Party:"];
		for (const m of this.members) {
			const tags = [
				m.isHost ? "host" : "guest",
				m.connected ? "" : "disconnected",
				m.status === "conscious" ? "" : m.status.toUpperCase(),
			].filter(t => t !== "").join(", ");
			const location = m.zone !== undefined || m.tileId !== undefined
				? ", at " + [m.zone, m.tileId]
					.filter(part => part !== undefined && part !== "").join("/")
				: "";
			lines.push("  " + m.name + " -- level " + m.level + " "
				+ (m.race === null ? "" : m.race + " ") + m.className
				+ ", " + m.hp + "/" + m.maxHp + " HP (" + tags + ")"
				+ location
				+ (m.status === "downed"
					? " saves " + m.saveSuccesses + " ok / " + m.saveFailures + " failed"
					: ""));
		}
		return lines.join("\n");
	}
}

export interface PartySnapshot {
	members: PartyMember[];
	vote: {
		id: number;
		action: string;
		proposerId: string;
		votes: Record<string, boolean>;
		resolved: boolean;
		passed: boolean;
		reason: string;
	} | null;
	wipe: boolean;
}
