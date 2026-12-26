import type { Character } from "./character/Character.js";
import { characterSnapshot } from "./CharacterSnapshot.js";
import type { Dungeon } from "./dungeon/Dungeon.js";
import type { Enemy } from "./enemies/Enemy.js";
import { Gear } from "./items/Gear.js";
import { Cooking } from "./cooking/Cooking.js";
import type { Item } from "./items/Item.js";
import { ItemPotion } from "./items/ItemPotion.js";
import { Items } from "./items/Items.js";
import { Enchantments } from "./items/Enchantments.js";
import { groupItems } from "./items/ItemGroups.js";
import type { Weapon } from "./items/Weapon.js";
import { Spells } from "./magic/Spells.js";
import type { ContextChoice, GameIO } from "../util/GameIO.js";
import { printsActionOptions } from "../util/GameIO.js";
import { Style } from "../util/Style.js";
import { Rng } from "../util/Rng.js";
import { playerRoll } from "../util/DiceRoll.js";
import { Settings } from "../util/Settings.js";
import { Typewriter } from "../util/Typewriter.js";
import { Save } from "../util/savegame/Save.js";

/**
 * A party guest fighting alongside the host (multiplayer).
 * The host glue owns transport: `requestAction` prompts the
 * guest (and owns any timeout default), `notify` sends them a
 * private line, and `onHpChange` syncs their HP back out.
 * Combat mutates `character` in place, exactly like the host's.
 */
export interface PartyCombatant
{
	id: string;
	name: string;
	character: Character;
	requestAction(prompt: string): Promise<string>;
	notify?(text: string): void;
	onHpChange?(hp: number, maxHp: number): void;
}

/** Death-save tally for one downed party member (host or guest). */
interface DeathSaveState
{
	successes: number;
	failures: number;
	stable: boolean;
	dead: boolean;
}

/** Someone the party rules can down, save, heal, or revive. */
type PartyTarget =
	| { kind: "host" }
	| { kind: "guest"; guest: PartyCombatant };

/** PotionLevel ordinal (LESSER weakest), Java enum declaration order. */
function potionLevelOrdinal(level: ItemPotion.PotionLevel): number
{
	return ["LESSER", "SMALL", "MEDIUM", "LARGE", "GREATER"].indexOf(level.name);
}

/**
 * Turn-based combat encounters.
 *
 * Playtest balance change (Erika: combat should be HARD, with
 * headroom for stronger gear and magic later -- docs/BALANCE.md has
 * the simulations). Two formula changes, both mirroring how the
 * player already worked:
 * - Enemies roll d20 + attackBonus against the character's AC,
 *   then deal their action die as damage. The original rolled the
 *   damage die against AC and dealt the roll, so armor stacked past
 *   the die's maximum (AC 18+ vs 1d8+3) could never be hit at all.
 * - Player weapon damage adds the Strength modifier (minimum 1),
 *   as in the tabletop rules this is modeled on. Without it, boss
 *   fights were unwinnable slogs at modest gear.
 * Initiative, player attack roll, flow, and narration are otherwise
 * the original tested ones. Attacks use the equipped weapon, AC
 * comes from equipped armor/shield (diminishing stacking), Heal
 * consumes a real potion, fleeing leaves the enemy alive, and
 * Encounter reports an Outcome.
 *
 * Combat-test mode (--combat-test) keeps the old loop and
 * test loadout, but uses the same enemy attack/damage formulas --
 * the old enemy model is gone everywhere, since it was the bug.
 *
 * Web port: every method that prints or reads is async; narration
 * still goes through Typewriter, choices through the GameIO handed
 * to the constructor, and combat menus also publish tap-button
 * commands via io.setActions?.().
 */
export class Combat
{
	private readonly io: GameIO;
	private readonly combatTestMode: boolean;
	private defuseHandler: Combat.DefuseHandler | null = null;
	private defused = false;
	/** Damage the player has dealt this fight (defuse gets harder). */
	public damageDealt = 0;
	/** Declared Divine Smite waiting for the next landed hit. */
	private smiteDeclared = false;
	private shieldBonus = 0;
	private markDice: string | null = null;
	private inspirationPending = false;
	private wildShape = false;
	private wildShapeHpBefore = -1;
	private enemyHeld = false;
	/** Attack-roll penalty on the enemy's next turn (bearings etc). */
	private enemyAttackPenalty = 0;
	/** Alchemist's fire: burning turns remaining (1d4 at turn start). */
	private enemyBurningTurns = 0;
	/** Oil-soaked: next alchemist's fire hit deals +1d6. */
	private enemyOiled = false;
	/**
	 * Pre-scattered room hazard ("ball bearings"/"caltrops"/
	 * "hunting trap"/"oil flask") set by Exploration before the
	 * fight; applies on the enemy's first turn.
	 */
	public roomHazard: string | null = null;
	/**
	 * Item the player declared from exploration before combat
	 * ("throw acid vial" with a live enemy in the room): ONE
	 * free throwable use that resolves before initiative --
	 * the player's initiative advantage, like the surprise blow
	 * on a mimic chest. It does not spend the first turn;
	 * initiative is rolled normally afterwards. Only ever set
	 * pre-combat with an enemy present (Exploration.useGear);
	 * throwing during combat still costs the turn.
	 */
	public queuedThrow: string | null = null;
	private greaterSmiteDeclared = false;
	public character: Character;
	public enemy!: Enemy;
	/**
	 * Wounded-ally (0.6.0): the fully-healed adventurer who meets
	 * the player at the boss. Set by Exploration for boss fights
	 * only; rolls initiative, takes their own turns, and can draw
	 * the boss's aggro. HP/down mutate in place so the run save
	 * and retreats keep their state.
	 */
	public ally: Dungeon.Ally | null = null;
	private allyInitiative = 0;
	/**
	 * Party guests for this fight (multiplayer). Set directly,
	 * via setPartyCombatants, or pulled from the static
	 * partyProvider at Encounter time -- the provider lets every
	 * existing combat site join party combat with no changes.
	 * Empty (or nobody conscious) keeps solo combat untouched.
	 */
	public partyCombatants: PartyCombatant[] = [];
	public static partyProvider: (() => PartyCombatant[]) | null = null;
	/**
	 * True while a party fight is running. The host glue mirrors
	 * combat narration to guests only then; mirroring every host
	 * line all the time flooded guests with the host's tile
	 * descriptions on top of their own view (2026-12-26).
	 */
	public static partyNarrationActive = false;
	/** True for this Encounter when a conscious guest joined. */
	private partyActive = false;
	/** Guests conscious at fight start; withdrawn/dead stay listed. */
	private activeParty: PartyCombatant[] = [];
	private guestInitiative = new Map<string, number>();
	private deathSaves = new Map<string, DeathSaveState>();
	private withdrawnGuests = new Set<string>();
	private fled = false;
	/** HP the enemy started this fight with (lay on hands triggers at half). */
	private enemyStartHp = 0;

	public constructor(io: GameIO, character: Character, combatTestMode = false)
	{
		this.io = io;
		this.character = character;
		this.combatTestMode = combatTestMode;
	}

	/** Boss-fight ally (see ally field). Null clears. */
	public setAlly(ally: Dungeon.Ally | null): void
	{
		this.ally = ally !== null && !ally.down && ally.hp > 0 ? ally : null;
	}

	/**
	 * Party guests for the next Encounter. Duplicates (by id),
	 * blanks, and the host's own character are dropped.
	 */
	public setPartyCombatants(list: PartyCombatant[]): void
	{
		const seen = new Set<string>();
		this.partyCombatants = (list ?? []).filter((guest) =>
		{
			if (guest === null || guest === undefined
				|| guest.character === this.character
				|| seen.has(guest.id))
			{
				return false;
			}
			seen.add(guest.id);
			return true;
		});
	}

	/** Town NPC combat: adds the Defuse option to the player's turn. */
	public setDefuseHandler(handler: Combat.DefuseHandler): void
	{
		this.defuseHandler = handler;
	}

	public async Encounter(enemy: Enemy): Promise<Combat.Outcome>
	{
		// Party guests: an explicitly set list wins; otherwise
		// pull from the static provider so Exploration/Game
		// combat sites need no party plumbing. A broken provider
		// degrades to solo rather than breaking the fight.
		if (this.partyCombatants.length === 0
			&& Combat.partyProvider !== null)
		{
			try
			{
				this.setPartyCombatants(Combat.partyProvider() ?? []);
			} catch
			{
				this.partyCombatants = [];
			}
		}
		// Deliberate panel swap (0.7.1): sheet replaces the map for
		// the whole fight -- free throw included -- and the map
		// returns on every exit path (win, flee, defuse, death).
		this.io.setCombatPanel?.(true);
		this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
		try
		{
			return await this.encounterBody(enemy);
		}
		finally
		{
			Combat.partyNarrationActive = false;
			this.io.setCombatPanel?.(false);
			this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
		}
	}

	private async encounterBody(enemy: Enemy): Promise<Combat.Outcome>
	{
		this.enemy = enemy;
		this.enemyStartHp = Math.max(enemy.hp, enemy.maxHp);
		this.fled = false;
		this.defused = false;
		this.damageDealt = 0;
		this.smiteDeclared = false;
		this.greaterSmiteDeclared = false;
		this.shieldBonus = 0;
		this.markDice = null;
		this.inspirationPending = false;
		this.wildShape = false;
		this.wildShapeHpBefore = -1;
		this.enemyHeld = false;
		this.enemyAttackPenalty = 0;
		this.enemyBurningTurns = 0;
		this.enemyOiled = false;
		// Party mode needs a conscious guest at fight start;
		// guests already down sit this one out (solo rules).
		this.activeParty = this.partyCombatants.filter(
			(guest) => guest.character.health.current > 0);
		this.partyActive = this.activeParty.length > 0;
		Combat.partyNarrationActive = this.partyActive;
		this.guestInitiative.clear();
		this.deathSaves.clear();
		this.withdrawnGuests.clear();
		if (!this.combatTestMode)
		{
			this.character.recalculateAC();
		}
		for (const guest of this.activeParty)
		{
			guest.character.recalculateAC?.();
		}
		// Free pre-combat throw (0.6.0): resolves before
		// initiative, spends no turn. A kill here ends the
		// encounter before it starts (XP/loot via CheckEnemyHP).
		if (this.queuedThrow !== null)
		{
			const queued = this.queuedThrow;
			this.queuedThrow = null;
			await Typewriter.Type("\nBefore it can react -- your "
				+ "free throw:");
			await this.ThrowItem(queued);
			if (enemy.hp < 1)
			{
				return Combat.Outcome.VICTORY;
			}
		}
		if (!await this.InitiativePhase())
		{
			return Combat.Outcome.INPUT_ENDED;
		}
		const outcome = this.partyActive
			? await this.PartyStart()
			: this.ally !== null
				? await this.AllyStart()
				: this.character.stats.core.initiative > enemy.stats.initiative
					? await this.PlayerStart()
					: await this.EnemyStart();
		await this.endWildShape();
		// Death bug fix: any path that left the player at 0 HP
		// gets the revive check before defeat is declared.
		// Party mode skips it: a downed host stays at 0 HP and
		// the caller's downed sequence owns what happens next
		// (the charm already fired mid-fight if one was carried).
		if (!this.partyActive
			&& this.character.health.current < 1 && this.character.tryRevive())
		{
			await Typewriter.Type("\nThe Second-Chance Charm breaks instead of you -- "
				+ "and you gasp back to life with " + this.character.health.current
				+ " HP!", Style.HEALING);
		}
		if (outcome !== null)
		{
			return outcome;
		}
		if (this.defused)
		{
			return Combat.Outcome.DEFUSED;
		}
		if (this.fled)
		{
			return Combat.Outcome.FLED;
		}
		if (this.partyActive)
		{
			// A dead enemy is a win even with the host downed;
			// defeat is a party wipe or the host truly dead
			// (three failed death saves).
			if (enemy.hp < 1)
			{
				return Combat.Outcome.VICTORY;
			}
			return this.hostDead() || this.consciousPartyCount() < 1
				? Combat.Outcome.DEFEAT : Combat.Outcome.VICTORY;
		}
		return this.character.health.current < 1
			? Combat.Outcome.DEFEAT : Combat.Outcome.VICTORY;
	}

	/**
	 * "Press Enter" scene pause + clear. Skipped when input isn't a
	 * terminal so scripted runs don't need blank lines. False on EOF.
	 */
	private async pauseAndClear(prompt: string): Promise<boolean>
	{
		if (this.io.interactive && !this.io.interactive())
		{
			return true;
		}
		await Typewriter.Type(prompt);
		this.io.setClickableItems?.("", null);
		this.io.discardQueuedInput?.();
		this.io.setActions?.([""]);
		while (true)
		{
			const started = Date.now();
			const line = await this.io.readLine();
			if (line === null)
			{
				return false;
			}
			if (this.io.discardQueuedInput == null
				&& Date.now() - started < 200)
			{
				this.io.setActions?.([""]);
				continue;
			}
			break;
		}
		this.io.clearScreen();
		return true;
	}

	private async InitiativePhase(): Promise<boolean>
	{
		await Typewriter.Type("\nRolling for " + this.character.name + "'s initiative.");
		this.character.stats.core.initiative = Settings.dicePopup
			? await playerRoll(this.io, "Initiative", "d20") + this.character.stats.core.GetDexterityMod()
			: this.character.stats.core.GetInitiative();
		await Typewriter.Type("Got: " + this.character.stats.core.initiative + "\n");
		await Typewriter.Type("Rolling for " + this.enemy.name + "'s initiative.");
		this.enemy.stats.initiative = this.enemy.stats.GetInitiative();
		await Typewriter.Type("Got: " + this.enemy.stats.initiative + "\n");
		if (this.ally !== null)
		{
			await Typewriter.Type(this.ally.name + " steps up beside you. "
				+ "\"You pulled me out of that room. I owe you this one.\"");
			await Typewriter.Type("Rolling for " + this.ally.name + "'s initiative.");
			this.allyInitiative = Rng.roll("d20") + this.ally.dexMod;
			await Typewriter.Type("Got: " + this.allyInitiative + "\n");
		}
		for (const guest of this.activeParty)
		{
			await Typewriter.Type(guest.name + " stands with you.");
			await Typewriter.Type("Rolling for " + guest.name + "'s initiative.");
			const initiative = Rng.roll("d20")
				+ Combat.abilityMod(guest.character, "dexterity");
			this.guestInitiative.set(guest.id, initiative);
			await Typewriter.Type("Got: " + initiative + "\n");
		}
		return this.pauseAndClear("\n\nPress Enter to start...");
	}

	/** Returns INPUT_ENDED, or null when the fight resolved normally. */
	private async PlayerStart(): Promise<Combat.Outcome | null>
	{
		this.UpdateTitleWindow();

		while (this.character.health.current > 0 && this.enemy.hp > 0 && !this.fled && !this.defused)
		{
			if (!await this.PlayerTurn())
			{
				return Combat.Outcome.INPUT_ENDED;
			}
			if (this.enemy.hp > 0 && !this.fled && !this.defused)
			{
				await this.EnemyTurn();
				if (!await this.pauseAndClear("\n\nPress Enter to continue..."))
				{
					return Combat.Outcome.INPUT_ENDED;
				}
			}
		}
		return null;
	}

	/** Returns INPUT_ENDED, or null when the fight resolved normally. */
	private async EnemyStart(): Promise<Combat.Outcome | null>
	{
		this.UpdateTitleWindow();

		while (this.enemy.hp > 0 && this.character.health.current > 0 && !this.fled && !this.defused)
		{
			await this.EnemyTurn();
			if (this.character.health.current > 0)
			{
				if (!await this.PlayerTurn())
				{
					return Combat.Outcome.INPUT_ENDED;
				}
				if (!this.fled && !this.defused && this.enemy.hp > 0
					&& !await this.pauseAndClear("\n\nPress Enter to continue..."))
				{
					return Combat.Outcome.INPUT_ENDED;
				}
			}
		}
		return null;
	}

	/**
	 * Boss fight with the wounded ally: one initiative order for
	 * player, ally, and boss, each taking their own turn per
	 * round. Ties keep the old feel (enemy before player).
	 */
	private async AllyStart(): Promise<Combat.Outcome | null>
	{
		this.UpdateTitleWindow();
		const order: { who: "player" | "ally" | "enemy"; init: number }[] = [
			{ who: "enemy", init: this.enemy.stats.initiative },
			{ who: "ally", init: this.allyInitiative },
			{ who: "player", init: this.character.stats.core.initiative },
		];
		order.sort((a, b) => b.init - a.init);
		while (this.character.health.current > 0 && this.enemy.hp > 0
			&& !this.fled && !this.defused)
		{
			for (const actor of order)
			{
				if (this.character.health.current < 1 || this.enemy.hp < 1
					|| this.fled || this.defused)
				{
					break;
				}
				if (actor.who === "player")
				{
					if (!await this.PlayerTurn())
					{
						return Combat.Outcome.INPUT_ENDED;
					}
				} else if (actor.who === "ally")
				{
					await this.AllyTurn();
				} else
				{
					await this.EnemyTurn();
					if (this.character.health.current > 0 && this.enemy.hp > 0
						&& !this.fled && !this.defused
						&& !await this.pauseAndClear("\n\nPress Enter to continue..."))
					{
						return Combat.Outcome.INPUT_ENDED;
					}
				}
			}
		}
		return null;
	}

	/** The ally's own turn: one weapon attack on the boss. */
	private async AllyTurn(): Promise<void>
	{
		const ally = this.ally;
		if (ally === null || ally.down || ally.hp < 1 || this.enemy.hp < 1)
		{
			return;
		}
		const roll = Rng.roll("d20") + ally.attackBonus;
		if (roll < this.enemy.ac)
		{
			await Typewriter.Type("\n" + ally.name + " swings their "
				+ ally.weapon.toLowerCase() + " at " + this.enemy.name
				+ " and misses.", Style.WARNING);
			return;
		}
		let damage = Math.max(1, Rng.roll(ally.weaponDamage) + ally.damageBonus);
		if (this.enemy.rageActive && damage > 1)
		{
			damage = Math.max(1, Math.trunc(damage / 2));
		}
		this.enemy.hp -= damage;
		this.damageDealt += damage;
		await Typewriter.Type("\n" + ally.name + " hits " + this.enemy.name
			+ " with their " + ally.weapon.toLowerCase() + " for " + damage
			+ " damage!", Style.DAMAGE_DEALT);
		await this.CheckEnemyHP();
	}

	// ----------------------------------------------------------
	// Party combat (multiplayer guests). Everything below is
	// inert in solo play: partyActive is false, no guest rolls,
	// prints, or target picks happen, and the solo loops above
	// run exactly as before.
	// ----------------------------------------------------------

	/** Ability modifier, via Core when present, else from the score. */
	private static abilityMod(character: Character,
		ability: "strength" | "dexterity"): number
	{
		const core = character.stats?.core as unknown as
			Record<string, unknown> | undefined;
		const getter = ability === "strength"
			? core?.GetStrengthMod : core?.GetDexterityMod;
		if (typeof getter === "function")
		{
			return (getter as () => number).call(core);
		}
		const score = core?.[ability];
		return typeof score === "number"
			? Math.floor((score - 10) / 2) : 0;
	}

	/** Guest proficiency: 2 + floor((level - 1) / 4). */
	private static guestProficiency(character: Character): number
	{
		return 2 + Math.floor((Math.max(1, character.level) - 1) / 4);
	}

	/** Double the dice in a notation ("d8+1" -> "2d8+1") for crits. */
	private static doubleDice(notation: string): string
	{
		const match = /^(\d*)d(\d+)([+-]\d+)?$/.exec(notation.trim());
		if (match === null)
		{
			return notation;
		}
		const count = match[1] === "" ? 1 : Number(match[1]);
		return (count * 2) + "d" + match[2] + (match[3] ?? "");
	}

	private saveKey(target: PartyTarget): string
	{
		return target.kind === "host" ? "\0host" : target.guest.id;
	}

	private targetName(target: PartyTarget): string
	{
		return target.kind === "host"
			? this.character.name : target.guest.name;
	}

	private targetCharacter(target: PartyTarget): Character
	{
		return target.kind === "host"
			? this.character : target.guest.character;
	}

	private ensureSaves(target: PartyTarget): DeathSaveState
	{
		const key = this.saveKey(target);
		let state = this.deathSaves.get(key);
		if (state === undefined)
		{
			state = { successes: 0, failures: 0, stable: false, dead: false };
			this.deathSaves.set(key, state);
		}
		return state;
	}

	private saveState(target: PartyTarget): DeathSaveState | undefined
	{
		return this.deathSaves.get(this.saveKey(target));
	}

	private hostDead(): boolean
	{
		return this.deathSaves.get("\0host")?.dead === true;
	}

	/** Host + guests still on their feet in this fight. */
	private consciousPartyCount(): number
	{
		let count = this.character.health.current > 0 ? 1 : 0;
		for (const guest of this.activeParty)
		{
			if (guest.character.health.current > 0
				&& !this.withdrawnGuests.has(guest.id))
			{
				count++;
			}
		}
		return count;
	}

	/** Downed (not dead, not withdrawn) party members, host first. */
	private downedTargets(): PartyTarget[]
	{
		const targets: PartyTarget[] = [];
		if (this.character.health.current < 1 && !this.hostDead())
		{
			targets.push({ kind: "host" });
		}
		for (const guest of this.activeParty)
		{
			if (guest.character.health.current < 1
				&& !this.withdrawnGuests.has(guest.id)
				&& this.saveState({ kind: "guest", guest })?.dead !== true)
			{
				targets.push({ kind: "guest", guest });
			}
		}
		return targets;
	}

	/** Find a party member by typed name (exact, then unique prefix). */
	private findPartyTarget(named: string): PartyTarget | null
	{
		const wanted = named.trim().toLowerCase();
		if (wanted === "")
		{
			return null;
		}
		const candidates: { target: PartyTarget; names: string[] }[] = [
			{ target: { kind: "host" },
				names: [this.character.name.toLowerCase()] },
			...this.activeParty
				.filter((guest) => !this.withdrawnGuests.has(guest.id))
				.map((guest) => ({
					target: { kind: "guest", guest } as PartyTarget,
					names: [guest.name.toLowerCase(),
						guest.character.name.toLowerCase()],
				})),
		];
		for (const candidate of candidates)
		{
			if (candidate.names.includes(wanted))
			{
				return candidate.target;
			}
		}
		const prefixed = candidates.filter((candidate) =>
			candidate.names.some((name) => name.startsWith(wanted)
				|| name.split(/\s+/)[0] === wanted));
		return prefixed.length === 1 ? prefixed[0].target : null;
	}

	/** Guest callbacks are glue; a throwing one must not break combat. */
	private notifyGuest(guest: PartyCombatant, text: string): void
	{
		try
		{
			guest.notify?.(text);
		} catch
		{
			// Transport trouble is the caller's to surface.
		}
	}

	private guestHpChanged(guest: PartyCombatant): void
	{
		try
		{
			guest.onHpChange?.(Math.max(0, guest.character.health.current),
				guest.character.health.max);
		} catch
		{
			// See notifyGuest.
		}
	}

	/**
	 * Shared initiative order for host, enemy, ally, and guests.
	 * Ties keep the old feel (enemy first, host last). The fight
	 * runs while the enemy lives and somebody in the party is
	 * conscious; a downed host rolls death saves on their turn
	 * instead of acting, and guests do the same.
	 * Returns INPUT_ENDED, or null when the fight resolved.
	 */
	private async PartyStart(): Promise<Combat.Outcome | null>
	{
		this.UpdateTitleWindow();
		type Actor = { who: "player" | "ally" | "enemy" | "guest";
			init: number; guest?: PartyCombatant };
		const order: Actor[] = [
			{ who: "enemy", init: this.enemy.stats.initiative },
			...(this.ally !== null
				? [{ who: "ally", init: this.allyInitiative } as Actor]
				: []),
			...this.activeParty.map((guest) => ({
				who: "guest", guest,
				init: this.guestInitiative.get(guest.id) ?? 0,
			} as Actor)),
			{ who: "player", init: this.character.stats.core.initiative },
		];
		order.sort((a, b) => b.init - a.init);
		const fightOver = (): boolean => this.enemy.hp < 1
			|| this.fled || this.defused || this.hostDead()
			|| this.consciousPartyCount() < 1;
		while (!fightOver())
		{
			for (const actor of order)
			{
				if (fightOver())
				{
					break;
				}
				if (actor.who === "player")
				{
					if (this.character.health.current > 0)
					{
						if (!await this.PlayerTurn())
						{
							return Combat.Outcome.INPUT_ENDED;
						}
					} else if (this.saveState({ kind: "host" })?.stable)
					{
						await Typewriter.Type("\n" + this.character.name
							+ " is stable and unconscious.", Style.WARNING);
					} else if (await this.deathSave({ kind: "host" }))
					{
						// Natural 20: back up, and the turn is theirs.
						if (!await this.PlayerTurn())
						{
							return Combat.Outcome.INPUT_ENDED;
						}
					}
				} else if (actor.who === "guest" && actor.guest !== undefined)
				{
					const guest = actor.guest;
					const target: PartyTarget = { kind: "guest", guest };
					if (this.withdrawnGuests.has(guest.id)
						|| this.saveState(target)?.dead)
					{
						continue;
					}
					if (guest.character.health.current > 0)
					{
						await this.GuestTurn(guest);
					} else if (this.saveState(target)?.stable)
					{
						await Typewriter.Type("\n" + guest.name
							+ " is stable and unconscious.", Style.WARNING);
					} else if (await this.deathSave(target))
					{
						await this.GuestTurn(guest);
					}
				} else if (actor.who === "ally")
				{
					await this.AllyTurn();
				} else
				{
					await this.EnemyTurn();
					if (!fightOver()
						&& !await this.pauseAndClear(
							"\n\nPress Enter to continue..."))
					{
						return Combat.Outcome.INPUT_ENDED;
					}
				}
			}
		}
		return null;
	}

	/**
	 * One death save at the start of a downed member's turn.
	 * Natural 20 revives at 1 HP (true: they may act), natural 1
	 * is two failures, 10+ succeeds; three successes stabilise,
	 * three failures kill for real.
	 */
	private async deathSave(target: PartyTarget): Promise<boolean>
	{
		const state = this.ensureSaves(target);
		if (state.stable || state.dead)
		{
			return false;
		}
		const name = this.targetName(target);
		const roll = Rng.roll("d20");
		if (roll === 20)
		{
			this.targetCharacter(target).health.current = 1;
			this.deathSaves.delete(this.saveKey(target));
			await Typewriter.Type("\n" + name + " rolls a natural 20 on "
				+ "their death save and gasps back awake with 1 HP!",
				Style.HEALING);
			if (target.kind === "guest")
			{
				this.guestHpChanged(target.guest);
				this.notifyGuest(target.guest,
					"You are back on your feet with 1 HP!");
			}
			return true;
		}
		if (roll === 1)
		{
			state.failures += 2;
			await Typewriter.Type("\n" + name + " rolls a natural 1 on "
				+ "their death save -- two failures! (" + state.successes
				+ " successes / " + state.failures + " failures)",
				Style.WARNING);
		} else if (roll >= 10)
		{
			state.successes++;
			await Typewriter.Type("\n" + name + " rolls " + roll
				+ " on their death save -- success (" + state.successes
				+ " successes / " + state.failures + " failures).",
				Style.XP);
		} else
		{
			state.failures++;
			await Typewriter.Type("\n" + name + " rolls " + roll
				+ " on their death save -- failure (" + state.successes
				+ " successes / " + state.failures + " failures).",
				Style.WARNING);
		}
		if (state.failures >= 3)
		{
			state.dead = true;
			await Typewriter.Type(name + " has died. Three failed death "
				+ "saves -- this death is real.", Style.ENEMY);
			if (target.kind === "guest")
			{
				this.guestHpChanged(target.guest);
				this.notifyGuest(target.guest, "You have died.");
			}
		} else if (state.successes >= 3)
		{
			state.stable = true;
			await Typewriter.Type(name + " is stabilised -- unconscious, "
				+ "but no longer dying.", Style.HEALING);
			if (target.kind === "guest")
			{
				this.guestHpChanged(target.guest);
				this.notifyGuest(target.guest,
					"You are stable and unconscious.");
			}
		}
		return false;
	}

	/**
	 * Medicine check to help a downed member (shared by host and
	 * guest turns, same thresholds as out-of-combat revive):
	 * 15+ gets them up at 1 HP, 10+ stabilises, else no change.
	 * The turn is spent either way.
	 */
	private async attemptRevive(actorName: string,
		target: PartyTarget): Promise<void>
	{
		const name = this.targetName(target);
		if (this.saveState(target)?.dead
			|| this.targetCharacter(target).health.current > 0)
		{
			await Typewriter.Type("\n" + name + " is beyond "
				+ "medicine now.", Style.WARNING);
			return;
		}
		const roll = Rng.roll("d20");
		if (roll >= 15)
		{
			this.targetCharacter(target).health.current = 1;
			this.deathSaves.delete(this.saveKey(target));
			await Typewriter.Type("\n" + actorName + " tends to " + name
				+ " (medicine " + roll + ") and gets them back up "
				+ "with 1 HP!", Style.HEALING);
			if (target.kind === "guest")
			{
				this.guestHpChanged(target.guest);
				this.notifyGuest(target.guest,
					actorName + " revived you -- you are up with 1 HP!");
			}
		} else if (roll >= 10)
		{
			this.ensureSaves(target).stable = true;
			await Typewriter.Type("\n" + actorName + " tends to " + name
				+ " (medicine " + roll + ") and stabilises them -- "
				+ "unconscious, but no longer dying.", Style.HEALING);
			if (target.kind === "guest")
			{
				this.guestHpChanged(target.guest);
				this.notifyGuest(target.guest,
					"You are stable and unconscious.");
			}
		} else
		{
			await Typewriter.Type("\n" + actorName + " tries to help "
				+ name + " (medicine " + roll
				+ ") but cannot stabilise them yet.", Style.WARNING);
		}
	}

	/** A guest's turn: prompt them, parse, allow one re-prompt. */
	private async GuestTurn(guest: PartyCombatant): Promise<void>
	{
		await Typewriter.Type("\n" + guest.name + "'s turn.");
		for (let attempt = 0; attempt < 2; attempt++)
		{
			const downed = this.downedTargets()
				.map((target) => this.targetName(target));
			const potions = guest.character.inventory.items.filter(
				(item) => item instanceof ItemPotion
					&& item.type === ItemPotion.PotionType.HEALTH_POTION)
				.length;
			let prompt = guest.name + "'s turn. You have "
				+ guest.character.health.current + "/"
				+ guest.character.health.max + " HP; " + this.enemy.name
				+ " has " + this.enemy.hp + " HP.\n"
				+ "What would you like to do? [attack, heal"
				+ (potions > 0 ? " (" + potions + " potion"
					+ (potions === 1 ? "" : "s") + ")" : " (no potions)")
				+ ", revive <name>, run]";
			if (downed.length > 0)
			{
				prompt += "\nDowned: " + downed.join(", ")
					+ " -- 'revive " + downed[0] + "' to help them.";
			}
			if (attempt > 0)
			{
				prompt += "\n(One more try -- anything unclear and "
					+ "you attack.)";
			}
			let raw: string;
			try
			{
				raw = await guest.requestAction(prompt);
			} catch
			{
				// Unreachable guest (disconnect): they withdraw
				// rather than stalling the whole fight.
				await this.guestWithdraw(guest, true);
				return;
			}
			const input = String(raw ?? "").trim().toLowerCase()
				.replace(/\s+/g, " ");
			if (input === "" || input === "attack" || input === "a"
				|| input === "hit" || input === "fight")
			{
				await this.guestAttack(guest);
				return;
			}
			if (input === "run" || input === "r" || input === "flee"
				|| input === "withdraw" || input === "leave")
			{
				await this.guestWithdraw(guest, false);
				return;
			}
			if (input === "wait" || input === "pass" || input === "defend")
			{
				await Typewriter.Type("\n" + guest.name
					+ " holds their ground and waits.");
				return;
			}
			if (input === "heal" || input === "h"
				|| input.startsWith("heal ") || input.startsWith("drink ")
				|| input.startsWith("use "))
			{
				const named = input.replace(/^(heal|drink|use)\s+/, "")
					.trim();
				let target: PartyTarget = { kind: "guest", guest };
				if (named !== "" && named !== "heal" && named !== "h"
					&& named !== "me" && named !== "self"
					&& !named.includes("potion"))
				{
					const found = this.findPartyTarget(named);
					if (found === null)
					{
						await Typewriter.Type("\n" + guest.name
							+ " looks around -- no party member named "
							+ named + ".", Style.WARNING);
						continue;
					}
					target = found;
				}
				if (await this.guestHeal(guest, target))
				{
					return;
				}
				continue;
			}
			if (input === "revive" || input === "stabilize"
				|| input === "stabilise"
				|| input.startsWith("revive ")
				|| input.startsWith("stabilize ")
				|| input.startsWith("stabilise "))
			{
				const named = input
					.replace(/^(revive|stabilize|stabilise)\s*/, "").trim();
				const downedNow = this.downedTargets();
				const target = named === ""
					? (downedNow.length === 1 ? downedNow[0] : null)
					: this.findPartyTarget(named);
				if (target === null
					|| this.targetCharacter(target).health.current > 0)
				{
					await Typewriter.Type("\n" + guest.name + " -- "
						+ (downedNow.length === 0
							? "nobody is downed to revive."
							: "revive who? Downed: " + downedNow.map(
								(t) => this.targetName(t)).join(", ") + "."),
						Style.WARNING);
					continue;
				}
				await this.attemptRevive(guest.name, target);
				return;
			}
			await Typewriter.Type("\n" + guest.name + " hesitates -- "
				+ "'attack', 'heal', 'revive <name>', or 'run'?",
				Style.WARNING);
		}
		// Re-prompt spent: default to attacking, turn not wasted.
		await Typewriter.Type("\n" + guest.name + " shakes it off "
			+ "and attacks!");
		await this.guestAttack(guest);
	}

	/** Guest weapon attack on the enemy (rage halving included). */
	private async guestAttack(guest: PartyCombatant): Promise<void>
	{
		const character = guest.character;
		const mainHand = character.inventory.main_hand as Weapon | null;
		const weapon = mainHand !== null && mainHand !== undefined
			&& mainHand.name.length > 0 && mainHand.damage
			? mainHand : null;
		const weaponName = weapon === null ? "fists" : weapon.name;
		const damageDice = weapon === null ? "1d4" : weapon.damage;
		// No finesse/ranged flags on Weapon; go by name. Ranged
		// uses Dexterity, finesse the better of the two.
		const lower = weaponName.toLowerCase();
		const ranged = /bow|crossbow|sling|dart/.test(lower);
		const finesse = /dagger|shortsword|rapier|scimitar|whip/
			.test(lower);
		const strMod = Combat.abilityMod(character, "strength");
		const dexMod = Combat.abilityMod(character, "dexterity");
		const mod = ranged ? dexMod : finesse
			? Math.max(strMod, dexMod) : strMod;
		const natural = Rng.roll("d20");
		const roll = natural + Combat.guestProficiency(character) + mod;
		await Typewriter.Type("\n" + guest.name + " attacks "
			+ this.enemy.name + " with " + weaponName + ". (roll "
			+ roll + " vs AC " + this.enemy.ac + ")");
		if (natural === 1 || (natural !== 20 && roll < this.enemy.ac))
		{
			await Typewriter.Type(guest.name + " misses with "
				+ weaponName + ".", Style.WARNING);
			return;
		}
		const crit = natural === 20;
		let damage = Math.max(1, Rng.roll(crit
			? Combat.doubleDice(damageDice) : damageDice) + mod);
		const element = weapon === null ? null : Enchantments.of(weapon);
		if (element !== null)
		{
			const elemental = Rng.roll(Enchantments.DAMAGE_DICE);
			damage += elemental;
			await Typewriter.Type("The " + weaponName + " bites with "
				+ element.noun + ". +" + elemental + " "
				+ element.damageType + " damage.", Style.XP);
		}
		if (this.enemy.rageActive && damage > 1)
		{
			damage = Math.max(1, Math.trunc(damage / 2));
			await Typewriter.Type(this.enemy.name
				+ "'s rage shrugs off half of it.", Style.ENEMY);
		}
		this.enemy.hp -= damage;
		this.damageDealt += damage;
		await Typewriter.Type(guest.name + (crit ? " crits " : " hits ")
			+ this.enemy.name + " for " + damage + " damage!",
			Style.DAMAGE_DEALT);
		await this.CheckEnemyHP();
	}

	/**
	 * Guest drinks (or administers) their weakest healing potion.
	 * False = nothing drunk, so the caller re-prompts once.
	 */
	private async guestHeal(guest: PartyCombatant,
		target: PartyTarget): Promise<boolean>
	{
		let potion: ItemPotion | null = null;
		for (const item of guest.character.inventory.items)
		{
			if (item instanceof ItemPotion
				&& item.type === ItemPotion.PotionType.HEALTH_POTION
				&& (potion === null
					|| potionLevelOrdinal(item.level)
						< potionLevelOrdinal(potion.level)))
			{
				potion = item;
			}
		}
		if (potion === null)
		{
			await Typewriter.Type("\n" + guest.name
				+ " has no healing potion to use!", Style.WARNING);
			return false;
		}
		const targetCharacter = this.targetCharacter(target);
		if (this.saveState(target)?.dead)
		{
			await Typewriter.Type("\n" + this.targetName(target)
				+ " is beyond potions now.", Style.WARNING);
			return false;
		}
		if (targetCharacter.health.current >= targetCharacter.health.max)
		{
			await Typewriter.Type("\n" + this.targetName(target)
				+ " is already at full health.", Style.WARNING);
			return false;
		}
		const index = guest.character.inventory.items.indexOf(potion);
		if (index >= 0)
		{
			guest.character.inventory.items.splice(index, 1);
		}
		const wasDown = targetCharacter.health.current < 1;
		const before = Math.max(0, targetCharacter.health.current);
		targetCharacter.health.current = Math.min(
			targetCharacter.health.max,
			before + Rng.roll(potion.level.getValue()));
		if (wasDown)
		{
			this.deathSaves.delete(this.saveKey(target));
		}
		const recovered = targetCharacter.health.current - before;
		await Typewriter.Type("\n" + (target.kind === "guest"
				&& target.guest === guest
			? guest.name + " drinks the " + potion.name
			: guest.name + " pours the " + potion.name + " down "
				+ this.targetName(target) + "'s throat")
			+ " and " + (wasDown ? "brings them back up, recovering "
				: "recovers ") + recovered + " HP. ("
			+ this.targetName(target) + ": "
			+ targetCharacter.health.current + "/"
			+ targetCharacter.health.max + " HP)", Style.HEALING);
		if (target.kind === "guest")
		{
			this.guestHpChanged(target.guest);
			if (target.guest !== guest)
			{
				this.notifyGuest(target.guest, guest.name
					+ " healed you for " + recovered + " HP.");
			}
		}
		return true;
	}

	/**
	 * Guest run: they withdraw from this fight only -- the party
	 * fights on without them (unlike the host fleeing, which
	 * ends the encounter).
	 */
	private async guestWithdraw(guest: PartyCombatant,
		unreachable: boolean): Promise<void>
	{
		this.withdrawnGuests.add(guest.id);
		this.partyCombatants = this.partyCombatants.filter(
			(other) => other.id !== guest.id);
		const downed = this.downedTargets()
			.map((target) => this.targetName(target));
		await Typewriter.Type("\n" + guest.name + (unreachable
			? " can't be reached and withdraws from the fight."
			: " withdraws from the fight!")
			+ (downed.length > 0
				? " " + downed.join(", ") + " is still downed..."
				: ""), Style.WARNING);
		this.notifyGuest(guest, "You withdrew from the fight.");
	}

	/** Enemy picks a random conscious party member to attack. */
	private pickEnemyTarget(): PartyTarget
	{
		const conscious: PartyTarget[] = [];
		if (this.character.health.current > 0)
		{
			conscious.push({ kind: "host" });
		}
		for (const guest of this.activeParty)
		{
			if (guest.character.health.current > 0
				&& !this.withdrawnGuests.has(guest.id))
			{
				conscious.push({ kind: "guest", guest });
			}
		}
		if (conscious.length === 0)
		{
			return { kind: "host" };
		}
		return conscious.length === 1 ? conscious[0]
			: conscious[Rng.nextInt(conscious.length)];
	}

	/** Apply damage to a guest without announcing it yet. */
	private applyGuestDamage(guest: PartyCombatant, amount: number): void
	{
		guest.character.health.current = Math.max(0,
			guest.character.health.current - amount);
	}

	/**
	 * Announce a guest's HP after damage: charm revive, downed,
	 * or HP left -- and sync the guest either way.
	 */
	private async announceGuestHp(guest: PartyCombatant): Promise<void>
	{
		const character = guest.character;
		if (character.health.current < 1
			&& typeof character.tryRevive === "function"
			&& character.tryRevive())
		{
			this.deathSaves.delete(guest.id);
			await Typewriter.Type("\nThe Second-Chance Charm breaks "
				+ "instead of " + guest.name + " -- and they gasp back "
				+ "to life with " + character.health.current + " HP!",
				Style.HEALING);
			this.guestHpChanged(guest);
			this.notifyGuest(guest, "Your Second-Chance Charm broke "
				+ "-- you are back up with " + character.health.current
				+ " HP!");
		} else if (character.health.current < 1)
		{
			this.ensureSaves({ kind: "guest", guest });
			await Typewriter.Type("\n" + guest.name + " is DOWNED -- "
				+ "not dead yet. Death saves begin; revive them!",
				Style.WARNING);
			this.guestHpChanged(guest);
			this.notifyGuest(guest, "You are DOWNED! Death saves "
				+ "begin on your turns; a party member can revive you.");
		} else
		{
			await Typewriter.Type("\n" + guest.name + " has "
				+ character.health.current + " HP left.");
			this.guestHpChanged(guest);
		}
	}

	private async damageGuest(guest: PartyCombatant,
		amount: number): Promise<void>
	{
		this.applyGuestDamage(guest, amount);
		await this.announceGuestHp(guest);
	}

	/**
	 * The enemy's attack when it picks a guest: same cantrip
	 * chance, attack/damage bonuses, sneak/smite/flurry, venom,
	 * and meal absorption as the host path in EnemyTurn, rolled
	 * against the guest's AC and HP instead.
	 */
	private async enemyAttackGuest(guest: PartyCombatant): Promise<void>
	{
		const character = guest.character;
		const ac = typeof character.recalculateAC === "function"
			? character.recalculateAC() : character.ac;
		const cooking = { version: 1 as const,
			knownRecipes: character.knownRecipes,
			buff: character.dishBuff };
		const absorb = async (damage: number): Promise<number> =>
		{
			const result = Cooking.absorbDamage(cooking, damage);
			character.dishBuff = cooking.buff;
			if (result.absorbed > 0)
			{
				await Typewriter.Type(guest.name + "'s meal's warmth "
					+ "absorbs " + result.absorbed + " damage.",
					Style.HEALING);
			}
			return result.remaining;
		};
		if (this.enemy.cantripDice !== null && Rng.nextInt(100) < 45)
		{
			await Typewriter.Type("\n" + this.enemy.name + " casts "
				+ this.enemy.cantripName + " at " + guest.name + ".",
				Style.ENEMY);
			const attack = Rng.roll("d20") + this.enemy.spellAttackBonus;
			if (attack >= ac + Cooking.acBonus(cooking))
			{
				const damage = Math.max(1,
					Rng.roll(this.enemy.cantripDice) + 2);
				this.applyGuestDamage(guest, await absorb(damage));
				await Typewriter.Type("It hits " + guest.name + " for "
					+ damage + ".", Style.DAMAGE_TAKEN);
			} else
			{
				await Typewriter.Type("It misses " + guest.name + ".");
			}
			this.shieldBonus = 0;
			await this.announceGuestHp(guest);
			return;
		}
		const act = this.enemy.actions[Rng.nextInt(this.enemy.actions.length)];
		await Typewriter.Type("\n" + this.enemy.name + " readies to use "
			+ act.name + " on " + guest.name, Style.ENEMY);
		await Typewriter.Type("\nRolling for attack.");
		const penalty = this.enemyAttackPenalty;
		this.enemyAttackPenalty = 0;
		const roll = Rng.roll("d20") + this.enemy.attackBonus - penalty;
		await Typewriter.Type("Got: " + roll
			+ (penalty > 0 ? " (hindered -" + penalty + ")" : ""));
		if (roll < ac + Cooking.acBonus(cooking))
		{
			await Typewriter.Type("\n" + this.enemy.name + " misses "
				+ guest.name + " with " + act.name);
			this.shieldBonus = 0;
			return;
		}
		await Typewriter.Type("\n" + this.enemy.name + " attacks "
			+ guest.name + " with " + act.name, Style.ENEMY);
		let damage = Math.max(1, Rng.roll(act.hit) + this.enemy.damageBonus);
		if (this.enemy.sneakAttackDice !== null)
		{
			const sneak = Rng.roll(this.enemy.sneakAttackDice);
			damage += sneak;
			this.enemy.sneakAttackDice = null;
			await Typewriter.Type("Sneak attack! +" + sneak + " damage.",
				Style.ENEMY);
		}
		if (this.enemy.smiteDice !== null && this.enemy.smitesLeft > 0
			&& !this.enemy.smiteUsedThisFight)
		{
			const smite = Rng.roll(this.enemy.smiteDice);
			damage += smite;
			this.enemy.smitesLeft--;
			this.enemy.smiteUsedThisFight = true;
			await Typewriter.Type("Divine smite! " + this.enemy.name
				+ "'s blade flares with " + (this.enemy.smiteNecrotic
					? "dark, necrotic" : "radiant") + " light. +" + smite
				+ " damage.", Style.ENEMY);
		}
		this.applyGuestDamage(guest, await absorb(damage));
		await Typewriter.Type("Hits " + guest.name + " for " + damage,
			Style.DAMAGE_TAKEN);
		if (!character.poisoned && /bite/i.test(act.name)
			&& /gnoll|treasure chest|mimic/i.test(
				this.enemy.baseName + " " + this.enemy.name)
			&& Rng.nextInt(100) < 25)
		{
			if (character.poisonGuard)
			{
				character.poisonGuard = false;
				await Typewriter.Type("Venom slicks the wound -- and "
					+ "slides off. The antitoxin holds.", Style.HEALING);
			} else
			{
				character.poisoned = true;
				await Typewriter.Type("The bite burns wrong. " + guest.name
					+ " is POISONED -- antitoxin, rest, or Mousey can "
					+ "cure it.", Style.WARNING);
			}
		}
		if (this.enemy.canFlurry && !this.enemy.flurryUsed
			&& character.health.current > 0)
		{
			this.enemy.flurryUsed = true;
			const flurryRoll = Rng.roll("d20") + this.enemy.attackBonus;
			if (flurryRoll >= ac)
			{
				const flurry = Math.max(1,
					Rng.roll("1d4") + this.enemy.damageBonus);
				this.applyGuestDamage(guest, flurry);
				await Typewriter.Type("Flurry of Blows! An extra strike "
					+ "hits " + guest.name + " for " + flurry + ".",
					Style.ENEMY);
			} else
			{
				await Typewriter.Type("Flurry of Blows! The extra strike "
					+ "whistles past " + guest.name + ".", Style.ENEMY);
			}
		}
		this.shieldBonus = 0;
		await this.announceGuestHp(guest);
	}

	/** Returns false only when input ended. */
	private async PlayerTurn(): Promise<boolean>
	{
		this.UpdateTitleWindow();
		while (true)
		{
			await Typewriter.Type("\nWhat would you like to do?");
			let options = "[Attack, Heal";
			const actions: string[] = ["attack", "heal"];
			if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0)
			{
				options += ", Lay on Hands (" + this.character.layOnHandsRemaining()
					+ " pool)";
				actions.push("lay on hands");
			}
			if (this.character.isPaladin() && this.character.level >= 2
				&& (this.character.smiteRemaining() > 0
					|| this.character.greaterSmiteRemaining() > 0)
				&& !this.smiteDeclared && !this.greaterSmiteDeclared)
			{
				options += ", Smite (" + this.character.smiteRemaining()
					+ " uses";
				if (this.character.greaterSmiteRemaining() > 0)
				{
					options += ", " + this.character.greaterSmiteRemaining()
						+ " greater";
				}
				options += ")";
				actions.push("smite");
			}
			if (this.character.isCaster() && this.character.knownSpells.length > 0)
			{
				options += ", Cast <spell>";
				actions.push("cast");
			}
			if ((this.character.mana?.current ?? 0) > 0
				&& this.character.rechargeOptions().length > 0)
			{
				options += ", Recharge (MP)";
				actions.push("recharge");
			}
			const feature = this.featureOption();
			if (feature !== null)
			{
				options += ", " + feature;
				actions.push(feature.split(" (")[0].toLowerCase());
			}
			if (this.defuseHandler !== null)
			{
				options += ", Defuse";
				actions.push("defuse");
			}
			if (this.throwableItems().length > 0)
			{
				options += ", Throw <item>";
				actions.push("throw");
			}
			if (this.partyActive)
			{
				const downedGuests = this.downedTargets()
					.filter((target) => target.kind === "guest");
				if (downedGuests.length > 0)
				{
					options += ", Revive <name> (" + downedGuests.map(
						(target) => this.targetName(target)).join(", ")
						+ ")";
					for (const target of downedGuests)
					{
						actions.push("revive "
							+ this.targetName(target).toLowerCase());
					}
				}
			}
			options += ", Run]";
			actions.push("run");
			if (printsActionOptions(this.io)) {
				await Typewriter.Type(options);
			} else if (this.character.isPaladin()
				&& (this.character.layOnHandsRemaining() > 0
					|| this.character.smiteRemaining() > 0
					|| this.character.greaterSmiteRemaining() > 0)) {
				// Buttons carry the options; keep the pool counts the
				// bracketed list used to show (combat status).
				await Typewriter.Type("Lay on Hands pool "
					+ this.character.layOnHandsRemaining() + ", Smite "
					+ this.character.smiteRemaining() + " uses, "
					+ this.character.greaterSmiteRemaining() + " greater.");
			}
			this.emitHealContext();
			this.io.setActions?.(actions);
			this.io.setClickableItems?.("", null);
			const rawInput = await this.io.readLine();
			if (rawInput === null)
			{
				return false;
			}
			const playerInput = rawInput.trim().toLowerCase();

			if (playerInput === "attack" || playerInput === "a")
			{
				await this.Attack();
				return true;
			}
			if (playerInput === "heal" || playerInput === "h"
				|| playerInput.startsWith("heal ")
				|| playerInput.startsWith("drink ")
				|| playerInput.startsWith("eat ")
				|| playerInput.startsWith("use "))
			{
				const named = playerInput
					.replace(/^(heal|drink|eat|use)\s+/, "").trim();
				if (await this.Heal(named === "heal" || named === "h" ? "" : named))
				{
					return true;
				}
				// Nothing to use: don't waste the turn, ask again.
				continue;
			}
			if (playerInput === "throw" || playerInput.startsWith("throw ")
				|| playerInput.startsWith("scatter "))
			{
				const named = playerInput.replace(/^(throw|scatter)\s+/, "").trim();
				if (named === "" || named === "throw")
				{
					const throwGroups = groupItems(this.character.inventory.items
						.filter(item => Gear.isThrowable(item)));
					const options = throwGroups
						.map(group => group.label.toLowerCase());
					await Typewriter.Type(options.length === 0
						? "\nNothing throwable in your pack."
						: "\nThrow what? (" + options.join(", ") + ")",
						Style.COMMAND);
					if (options.length > 0)
					{
						this.io.setActions?.([...throwGroups.map(
							group => "throw " + group.item.name.toLowerCase()),
							"cancel"]);
						this.io.setClickableItems?.("", null);
						const pick = await this.io.readLine();
						if (pick !== null && pick.trim().toLowerCase() !== "cancel"
							&& await this.ThrowItem(pick.trim().toLowerCase()
								.replace(/^throw\s+/, "")))
						{
							return true;
						}
					}
					continue;
				}
				if (await this.ThrowItem(named))
				{
					return true;
				}
				continue;
			}
			if (playerInput === "lay on hands" || playerInput === "lay"
				|| playerInput === "hands")
			{
				if (await this.LayOnHands())
				{
					return true;
				}
				continue;
			}
			if (playerInput === "smite" || playerInput === "greater smite"
				|| playerInput === "divine smite")
			{
				// Declaring is free; the use is spent when a hit lands.
				let greater = playerInput.startsWith("greater");
				if (greater && this.character.greaterSmiteRemaining() <= 0)
				{
					await Typewriter.Type("\nNo greater smites left.", Style.WARNING);
					continue;
				}
				if (!greater && this.character.smiteRemaining() <= 0
					&& this.character.greaterSmiteRemaining() > 0)
				{
					greater = true;
				}
				if (!greater && this.character.smiteRemaining() <= 0)
				{
					await Typewriter.Type("\nNo smite uses left. Rest in town to restore them.",
						Style.WARNING);
					continue;
				}
				this.smiteDeclared = !greater;
				this.greaterSmiteDeclared = greater;
				await Typewriter.Type("\nYou ready a " + (greater ? "greater " : "")
					+ "divine smite. Your next landed hit will carry it.", Style.XP);
				continue;
			}
			if (playerInput === "cast" || playerInput.startsWith("cast "))
			{
				if (await this.Cast(playerInput.substring(4).trim()))
				{
					return true;
				}
				continue;
			}
			if (playerInput === "recharge" || playerInput.startsWith("recharge "))
			{
				// Instant MP recharge: free, does not spend the turn.
				await this.Recharge(playerInput.substring(8).trim());
				continue;
			}
			if (playerInput === "inspire" || playerInput === "channel"
				|| playerInput === "turn" || playerInput === "wild shape"
				|| playerInput === "shape")
			{
				if (await this.UseFeature(playerInput))
				{
					return true;
				}
				continue;
			}
			if (this.partyActive && (playerInput === "revive"
				|| playerInput === "stabilize"
				|| playerInput === "stabilise"
				|| playerInput.startsWith("revive ")
				|| playerInput.startsWith("stabilize ")
				|| playerInput.startsWith("stabilise ")))
			{
				const named = playerInput
					.replace(/^(revive|stabilize|stabilise)\s*/, "").trim();
				const downedNow = this.downedTargets()
					.filter((target) => target.kind === "guest");
				const target = named === ""
					? (downedNow.length === 1 ? downedNow[0] : null)
					: this.findPartyTarget(named);
				if (target === null || target.kind !== "guest"
					|| target.guest.character.health.current > 0)
				{
					await Typewriter.Type("\n" + (downedNow.length === 0
						? "Nobody is downed to revive."
						: "Revive who? Downed: " + downedNow.map(
							(t) => this.targetName(t)).join(", ") + "."),
						Style.WARNING);
					continue;
				}
				await this.attemptRevive(this.character.name, target);
				return true;
			}
			if (playerInput === "run" || playerInput === "r" || playerInput === "flee")
			{
				await this.Run();
				return true;
			}
			if (this.defuseHandler !== null && (playerInput === "defuse"
				|| playerInput === "talk" || playerInput === "d"))
			{
				// Success ends the fight; failure wastes the turn.
				this.defused = typeof this.defuseHandler === "function"
					? await this.defuseHandler(this, this.enemy)
					: await this.defuseHandler.attempt(this, this.enemy);
				return true;
			}
			await Typewriter.Type("\nInvalid action. Try again.");
		}
	}

	private featureOption(): string | null
	{
		if (this.character.featureUsesRemaining() <= 0)
		{
			return null;
		}
		switch (this.character.className())
		{
		case "Bard": return "Inspire (" + this.character.featureUsesRemaining() + ")";
		case "Cleric": return "Channel (" + this.character.featureUsesRemaining() + ")";
		case "Druid": return this.wildShape ? null
			: "Wild Shape (" + this.character.featureUsesRemaining() + ")";
		default: return null;
		}
	}

	/** Signature features: Bard inspiration, Cleric channel, Druid wild shape. */
	private async UseFeature(input: string): Promise<boolean>
	{
		const cls = this.character.className();
		if (input === "inspire" && cls === "Bard" && this.character.spendFeatureUse())
		{
			this.inspirationPending = true;
			await Typewriter.Type("\nYou inspire yourself with a cutting verse. +1d6 to your next "
				+ "attack roll.", Style.XP);
			return false; // free-ish: still take your turn
		}
		if ((input === "channel" || input === "turn") && cls === "Cleric"
			&& this.character.spendFeatureUse())
		{
			const foe = this.enemy.name.toLowerCase();
			const undead = foe.includes("ghost") || foe.includes("skeleton")
				|| foe.includes("zombie");
			const damage = await playerRoll(this.io, "Channel Divinity", "2d6") + this.character.castingMod();
			if (undead)
			{
				this.enemy.hp -= damage;
				this.damageDealt += damage;
				await Typewriter.Type("\nChannel Divinity! Radiant power sears the undead for "
					+ damage + ".", Style.XP);
				await this.CheckEnemyHP();
			} else
			{
				const heal = Math.max(1, damage);
				this.character.health.Restore(heal);
				await Typewriter.Type("\nChannel Divinity: preserving life, you recover " + heal
					+ " HP.", Style.HEALING);
			}
			return true;
		}
		if ((input === "wild shape" || input === "shape") && cls === "Druid"
			&& !this.wildShape && this.character.spendFeatureUse())
		{
			this.wildShape = true;
			this.wildShapeHpBefore = this.character.health.current;
			const temp = 10 + this.character.level;
			this.character.health.current += temp;
			await Typewriter.Type("\nWild Shape! You become a bear (+"
				+ temp + " HP for this fight, claws 1d8+Str). The extra HP fades after.",
				Style.XP);
			return true;
		}
		await Typewriter.Type("\nYou can't do that.", Style.WARNING);
		return false;
	}

	/** Bear HP is temporary: whatever of it remains fades at fight's end. */
	private async endWildShape(): Promise<void>
	{
		if (this.wildShape && this.wildShapeHpBefore >= 0
			&& this.character.health.current > this.wildShapeHpBefore)
		{
			this.character.health.current = this.wildShapeHpBefore;
			await Typewriter.Type("\nYour bear shape fades; the borrowed HP goes with it.", Style.XP);
		}
		this.wildShape = false;
	}

	/**
	 * Instant class-feature recharge with MP (0.6.0): Lay on
	 * Hands pool 1 MP/5, smite 3 MP, greater smite 5 MP, feature
	 * use 3 MP. Bare "recharge" prompts with buttons; typed
	 * "recharge lay on hands" etc. works directly. Free action.
	 */
	private async Recharge(argument: string): Promise<void>
	{
		const kindOf = (text: string): string | null =>
		{
			const t = text.trim().toLowerCase();
			if (t === "lay" || t === "lay on hands" || t === "hands"
				|| t === "pool") return "lay";
			if (t === "smite" || t === "divine smite") return "smite";
			if (t === "greater" || t === "greater smite") return "greater";
			if (t === "feature" || t === "inspiration"
				|| t === "bardic inspiration" || t === "channel"
				|| t === "channel divinity" || t === "wild shape"
				|| t === "sorcery" || t === "sorcery point") return "feature";
			return null;
		};
		let kind = kindOf(argument);
		if (kind === null)
		{
			const options = this.character.rechargeOptions();
			if (options.length === 0)
			{
				await Typewriter.Type("\nNothing to recharge: your class "
					+ "features are full (or you have none).", Style.WARNING);
				return;
			}
			await Typewriter.Type("\nRecharge what with MP? (you have "
				+ this.character.mana.current + " MP) "
				+ options.map((o) => o.label + " -- " + o.cost + " MP")
					.join("; "), Style.COMMAND);
			this.io.setActions?.([...options.map((o) =>
				"recharge " + (o.kind === "lay" ? "lay on hands"
					: o.kind === "greater" ? "greater smite" : o.kind)),
				"cancel"]);
			this.io.setContextChoices?.(options.map((o) => ({
				kind: "recharge",
				label: o.label,
				command: "recharge " + (o.kind === "lay" ? "lay on hands"
					: o.kind === "greater" ? "greater smite" : o.kind),
				detail: o.cost + " MP, instant, no turn spent",
				disabled: this.character.mana.current < o.cost
					&& o.kind !== "lay",
				disabledReason: "needs " + o.cost + " MP",
			})));
			const input = await this.io.readLine();
			if (input === null || input.trim() === ""
				|| input.trim().toLowerCase() === "cancel")
			{
				return;
			}
			kind = kindOf(input.trim().toLowerCase().replace(/^recharge\s+/, ""));
			if (kind === null)
			{
				await Typewriter.Type("\nRecharge what? (recharge lay on hands / "
					+ "smite / greater smite / feature)", Style.WARNING);
				return;
			}
		}
		const result = this.character.rechargeWithMana(kind);
		await Typewriter.Type("\n" + result.message,
			result.ok ? Style.XP : Style.WARNING);
	}

	/** Cast a known spell. False = no turn spent (unknown/no slot). */
	private async Cast(argument: string): Promise<boolean>
	{
		// Optional MP spend (0.6.0): "cast fire bolt +3",
		// "cast cure wounds mp 2", "cast fire bolt with 3 mp" --
		// +1 damage (or +1 healing) per MP. Null = not specified,
		// so damage/healing spells prompt; explicit +0 skips it.
		let mpSpend: number | null = null;
		const mpMatch = argument.match(
			/\s+(?:\+\s*(\d+)|mp\s*(\d+)|with\s+(\d+)\s*mp)\s*$/i);
		if (mpMatch !== null)
		{
			mpSpend = Math.trunc(Number(mpMatch[1] ?? mpMatch[2] ?? mpMatch[3]));
			argument = argument.substring(0, mpMatch.index).trim();
		}
		const empowered = argument.startsWith("empowered ");
		if (empowered)
		{
			argument = argument.substring("empowered ".length).trim();
		}
		if (argument === "")
		{
			await Typewriter.Type("\nKnown spells: " + this.character.knownSpells.join(", ")
				+ "\nCast which? (cast <spell>)", Style.COMMAND);
			this.io.setActions?.([...this.character.knownSpells.map(s => s.toLowerCase()), "cancel"]);
			this.io.setClickableItems?.("", null);
			const input = await this.io.readLine();
			if (input === null || input.trim() === ""
				|| input.trim().toLowerCase() === "cancel")
			{
				return false;
			}
			argument = input.trim().toLowerCase()
				.replace(/^cast\s+/, "");
			const picked = argument.match(
				/\s+(?:\+\s*(\d+)|mp\s*(\d+)|with\s+(\d+)\s*mp)\s*$/i);
			if (picked !== null)
			{
				mpSpend = Math.trunc(Number(picked[1] ?? picked[2] ?? picked[3]));
				argument = argument.substring(0, picked.index).trim();
			}
		}
		let spell: Spells.Spell | null = null;
		for (const known of this.character.knownSpells)
		{
			if (known.toLowerCase() === argument.toLowerCase())
			{
				spell = Spells.byName(known);
			}
		}
		if (spell === null || spell === undefined)
		{
			await Typewriter.Type("\nYou don't know that spell. Known: "
				+ this.character.knownSpells.join(", "), Style.WARNING);
			return false;
		}
		const spellName = spell.name();
		const spellLevel = spell.level();
		const spellKind = spell.kind();
		const spellDice = spell.dice();
		const saveForHalf = spell.saveForHalf();
		if (spellLevel > 0 && this.character.slotsRemaining(spellLevel) <= 0)
		{
			await Typewriter.Type("\nNo level " + spellLevel + " slots left. Rest at the inn.",
				Style.WARNING);
			return false;
		}
		if (empowered && this.character.className() !== "Sorcerer")
		{
			await Typewriter.Type("\nOnly sorcerers empower spells.", Style.WARNING);
			return false;
		}
		if (empowered && !this.character.spendFeatureUse())
		{
			await Typewriter.Type("\nNo sorcery points left.", Style.WARNING);
			return false;
		}
		// MP prompt for damaging/healing spells when the amount
		// was not typed. No cap beyond MP held; spent when the
		// spell is cast (a miss still burns it). Cancel = no
		// slot, no turn.
		const mpApplies = spellKind === Spells.Kind.DAMAGE
			|| spellKind === Spells.Kind.HEAL;
		if (mpApplies && mpSpend === null && (this.character.mana?.current ?? 0) > 0)
		{
			const effect = spellKind === Spells.Kind.HEAL ? "healing" : "damage";
			await Typewriter.Type("\nPour MP into " + spellName + "? +1 "
				+ effect + " per MP (you have " + this.character.mana.current
				+ " MP). Type a number, or 0 for none.", Style.COMMAND);
			const amounts = [0, 1, 2, 3, 5]
				.filter((n) => n <= this.character.mana.current);
			if (!amounts.includes(this.character.mana.current))
			{
				amounts.push(this.character.mana.current);
			}
			this.io.setActions?.([...amounts.map((n) =>
				"cast " + spellName.toLowerCase() + " +" + n), "cancel"]);
			this.io.setContextChoices?.(amounts.map((n) => ({
				kind: "mp",
				label: n === 0 ? "No MP" : "+" + n + " MP",
				command: "cast " + spellName.toLowerCase() + " +" + n,
				detail: n === 0 ? "cast as-is"
					: "+" + n + " " + effect + " for " + n + " MP",
			})));
			const input = await this.io.readLine();
			if (input === null)
			{
				return false;
			}
			const answer = input.trim().toLowerCase();
			if (answer === "cancel")
			{
				return false;
			}
			const answerMatch = answer.match(
				/(?:\+\s*(\d+)|mp\s*(\d+)|^(\d+)$)/);
			mpSpend = answer === "" ? 0
				: answerMatch !== null
					? Math.trunc(Number(answerMatch[1] ?? answerMatch[2]
						?? answerMatch[3]))
					: 0;
		}
		const mpBonus = mpApplies && mpSpend !== null && mpSpend > 0
			? this.character.spendManaForDamage(mpSpend) : 0;
		if (mpBonus > 0)
		{
			await Typewriter.Type("You pour " + mpBonus + " MP into the spell (+"
				+ mpBonus + " " + (spellKind === Spells.Kind.HEAL
					? "healing" : "damage") + ").", Style.XP);
		}
		this.character.spendSlot(spellLevel);
		const mod = this.character.castingMod();
		switch (spellKind)
		{
		case Spells.Kind.HEAL:
		{
			const heal = Math.max(1, await playerRoll(this.io, spellName + " healing", spellDice) + mod + mpBonus
				+ (spellName === "Mass Healing Word" ? this.character.level : 0));
			this.character.health.Restore(heal);
			await Typewriter.Type("\nYou cast " + spellName + " and recover " + heal + " HP.",
				Style.HEALING);
			break;
		}
		case Spells.Kind.SHIELD:
			this.shieldBonus = 5;
			await Typewriter.Type("\nShield! +5 AC until your next turn.", Style.XP);
			break;
		case Spells.Kind.MAGE_ARMOR:
			this.character.mageArmor = true;
			this.character.recalculateAC();
			await Typewriter.Type("\nMage Armor settles over you. AC " + this.character.ac + ".",
				Style.XP);
			break;
		case Spells.Kind.MARK:
			this.markDice = spellDice;
			await Typewriter.Type("\nYou cast " + spellName + ". Your hits bite deeper.",
				Style.XP);
			break;
		case Spells.Kind.HOLD:
		{
			const save = Rng.roll("d20") + 2;
			if (save >= this.character.spellSaveDc())
			{
				await Typewriter.Type("\n" + this.enemy.name + " shrugs off Hold Person.",
					Style.WARNING);
			} else
			{
				this.enemyHeld = true;
				await Typewriter.Type("\nHold Person! " + this.enemy.name + " freezes.", Style.XP);
			}
			break;
		}
		case Spells.Kind.UTILITY:
			await Typewriter.Type("\nLight blooms. The dark thinks better of it.", Style.XP);
			break;
		default:
		{
			const autoHit = spellName === "Magic Missile";
			const attack = await playerRoll(this.io, spellName + " attack", "d20") + this.character.spellAttackBonus();
			if (!autoHit && !saveForHalf && attack < this.enemy.ac)
			{
				await Typewriter.Type("\nYour " + spellName + " misses " + this.enemy.name + ".",
					Style.WARNING);
				break;
			}
			let dice = spellDice;
			if (spellName === "Eldritch Blast" && this.character.level >= 5)
			{
				dice = "2d10";
			}
			let damage = Math.max(1, await playerRoll(this.io, spellName + " damage", dice) + mpBonus
				+ (spellLevel === 0 ? mod : 0) + (empowered ? Math.max(1, mod) : 0));
			if (saveForHalf)
			{
				const save = Rng.roll("d20") + 2;
				if (save >= this.character.spellSaveDc())
				{
					damage = Math.max(1, Math.trunc(damage / 2));
					await Typewriter.Type(this.enemy.name + " saves for half.", Style.WARNING);
				}
			}
			if (this.enemy.rageActive && damage > 1)
			{
				damage = Math.max(1, Math.trunc(damage / 2));
			}
			this.enemy.hp -= damage;
			this.damageDealt += damage;
			await Typewriter.Type("\n" + spellName + " hits " + this.enemy.name + " for "
				+ damage + " damage.", Style.DAMAGE_DEALT);
			await this.CheckEnemyHP();
			break;
		}
		}
		return true;
	}

	private async Attack(): Promise<void>
	{
		const weapon: Weapon | null = this.combatTestMode
			? Items.LONGSWORD : this.character.inventory.mainHandWeapon();
		let weaponName = weapon === null ? "fists" : weapon.name;
		const damageDice = this.wildShape ? "1d8" : weapon === null ? "1d2" : weapon.damage;
		if (this.wildShape)
		{
			weaponName = "bear claws";
		}

		await Typewriter.Type("\nRolling for attack.");
		let roll = (Settings.dicePopup
			? await playerRoll(this.io, "Attack roll", "d20") + this.character.stats.core.GetStrengthMod() + this.character.CalculateProficiency()
			: this.character.stats.core.GetAttackRoll())
			+ Cooking.attackBonus({version:1 as const,knownRecipes:this.character.knownRecipes,buff:this.character.dishBuff});
		if (this.inspirationPending)
		{
			this.inspirationPending = false;
			const inspiration = await playerRoll(this.io, "Bardic Inspiration", "1d6");
			roll += inspiration;
			await Typewriter.Type("Bardic Inspiration adds +" + inspiration + ".");
		}
		await Typewriter.Type("Got: " + roll);
		if (roll >= this.enemy.ac)
		{
			await Typewriter.Type("\nAttacking " + this.enemy.name + " with " + weaponName);
			await Typewriter.Type("Rolling for damage");
			roll = Math.max(1, await playerRoll(this.io, weaponName + " damage", damageDice) + this.character.stats.core.GetStrengthMod());
			if (this.smiteDeclared || this.greaterSmiteDeclared)
			{
				const greater = this.greaterSmiteDeclared;
				if (this.character.spendSmite(greater))
				{
					const smite = await playerRoll(this.io, "Divine Smite", greater ? "3d8" : "2d8");
					roll += smite;
					const fallen = this.character.isFallenPaladin();
					await Typewriter.Type("Divine smite! Your blade flares with "
						+ (fallen ? "dark, necrotic" : "radiant") + " light. +" + smite
						+ " damage.", Style.XP);
				}
				this.smiteDeclared = false;
				this.greaterSmiteDeclared = false;
			}
			if (this.markDice !== null)
			{
				const mark = await playerRoll(this.io, "Mark damage", this.markDice);
				roll += mark;
				await Typewriter.Type("Your mark bites for +" + mark + " damage.", Style.XP);
			}
			if (this.character.poisonedWeapon)
			{
				this.character.poisonedWeapon = false;
				const poison = await playerRoll(this.io, "Poison damage", "2d4");
				roll += poison;
				await Typewriter.Type("Basic poison bites for +" + poison
					+ " damage.", Style.XP);
			}
			// Ali's elemental enchant (0.6.0): +1d6 of the element
			// on a landed hit, added before rage halving like smite,
			// mark, and poison. Wild Shape claws carry no enchant.
			const element = this.wildShape || weapon === null
				? null : Enchantments.of(weapon);
			if (element !== null)
			{
				const elemental = await playerRoll(this.io, "Elemental damage", Enchantments.DAMAGE_DICE);
				roll += elemental;
				await Typewriter.Type("The " + weaponName + " bites with "
					+ element.noun + ". +" + elemental + " "
					+ element.damageType + " damage.", Style.XP);
			}
			if (this.enemy.rageActive && roll > 1)
			{
				roll = Math.max(1, Math.trunc(roll / 2));
				await Typewriter.Type(this.enemy.name + "'s rage shrugs off half of it.", Style.ENEMY);
			}
			await Typewriter.Type("Hit " + this.enemy.name + " for " + roll + " damage",
				Style.DAMAGE_DEALT);
			this.enemy.hp -= roll;
			this.damageDealt += roll;
			await this.CheckEnemyHP();
		} else
		{
			await Typewriter.Type("\nYou missed with " + weaponName, Style.WARNING);
		}
	}

	/**
	 * Healing choices for the web heal popup, emitted every player
	 * turn: each health potion owned (grouped, with its heal dice),
	 * Lay on Hands with the pool remaining, and known healing spells
	 * with their dice and slots left (greyed when out of slots).
	 * Commands are the exact typed equivalents: "heal <potion>",
	 * "lay on hands", "cast <spell>". With nothing available, one
	 * disabled placeholder carries the reason so the heal button can
	 * grey out with it instead of wasting a turn.
	 */
	private emitHealContext(): void
	{
		const choices: ContextChoice[] = [];
		if (this.combatTestMode)
		{
			choices.push({ kind: "item",
				label: Items.LESSER_POTION_OF_HEALING.name,
				command: "heal " + Items.LESSER_POTION_OF_HEALING.name.toLowerCase(),
				detail: "heals " + Items.LESSER_POTION_OF_HEALING.level.getValue()
					+ " HP \u00b7 combat-test supply" });
		}
		else
		{
			const owned = new Map<string, { potion: ItemPotion; count: number }>();
			for (const item of this.character.inventory.items)
			{
				if (item instanceof ItemPotion
					&& item.type === ItemPotion.PotionType.HEALTH_POTION)
				{
					const entry = owned.get(item.name) ?? { potion: item, count: 0 };
					entry.count++;
					owned.set(item.name, entry);
				}
			}
			for (const { potion, count } of owned.values())
			{
				choices.push({ kind: "item",
					label: count > 1 ? potion.name + " x" + count : potion.name,
					command: "heal " + potion.name.toLowerCase(),
					detail: "heals " + potion.level.getValue() + " HP \u00b7 "
						+ count + " owned" });
			}
			// Food and drink heal less than potions but belong in
			// the same popup -- eating is a heal choice too.
			const foodBonus = Gear.foodBonus(this.character.inventory.items);
			for (const group of groupItems(this.character.inventory.items))
			{
				const item = group.item;
				const count = group.count;
				if (!Gear.isFood(item) || (item.charges ?? 1) <= 0)
				{
					continue;
				}
				const def = Gear.def(item.name) as Gear.Def;
				choices.push({ kind: "item",
					label: group.label,
					command: "heal " + item.name.toLowerCase(),
					detail: "heals " + def.heal
						+ (foodBonus > 0 && def.kind === "food"
							? "+" + foodBonus : "")
						+ " HP \u00b7 " + count + " owned" });
			}
			for (const group of groupItems(this.character.inventory.items))
			{
				if (group.item.name === "Healer's Kit")
				{
					choices.push({ kind: "item",
						label: group.label,
						command: "heal healer's kit",
						detail: "heals 1d4+1 HP \u00b7 "
							+ (group.item.charges ?? 0) + " charges each" });
				}
			}
			if (this.character.poisoned
				&& Gear.has(this.character.inventory.items, "Antitoxin"))
			{
				const antitoxin = groupItems(this.character.inventory.items)
					.find((group) => group.item.name === "Antitoxin");
				choices.push({ kind: "item",
					label: antitoxin?.label ?? "Antitoxin",
					command: "heal antitoxin",
					detail: "cures your poison" });
			}
		}
		if (this.character.isPaladin() && this.character.layOnHandsRemaining() > 0)
		{
			choices.push({ kind: "spell", label: "Lay on Hands",
				command: "lay on hands",
				detail: "pool " + this.character.layOnHandsRemaining()
					+ " HP remaining" });
		}
		for (const known of this.character.knownSpells)
		{
			const spell = Spells.byName(known);
			if (spell === null || spell === undefined
				|| spell.kind() !== Spells.Kind.HEAL)
			{
				continue;
			}
			const level = spell.level();
			const slots = level === 0 ? Number.POSITIVE_INFINITY
				: this.character.slotsRemaining(level);
			const mod = this.character.castingMod();
			choices.push({ kind: "spell", label: spell.name(),
				command: "cast " + spell.name().toLowerCase(),
				detail: "heals " + spell.dice()
					+ (mod !== 0 ? (mod > 0 ? "+" : "") + mod : "")
					+ " HP \u00b7 level " + level + " \u00b7 "
					+ (level === 0 ? "cantrip"
						: slots + (slots === 1 ? " slot" : " slots") + " left"),
				disabled: slots <= 0,
				disabledReason: slots <= 0
					? "No level " + level + " slots left" : undefined });
		}
		if (!choices.some(choice => choice.disabled !== true))
		{
			choices.push({ kind: "item", label: "No healing available",
				command: "heal",
				detail: "No potions, food, or healing magic available",
				disabled: true,
				disabledReason: "No potions, food, or healing magic available" });
		}
		this.io.setContextChoices?.(choices);
	}

	/**
	 * Drink a healing potion: bare "heal" takes the weakest, "heal
	 * <potion name>" (the heal popup's exact command) the named one.
	 * Returns false when there's no such potion to drink.
	 */
	private async Heal(named: string = ""): Promise<boolean>
	{
		if (this.combatTestMode)
		{
			this.character.health.Restore(await playerRoll(this.io,
				"Healing potion", Items.LESSER_POTION_OF_HEALING.level.getValue()));
			await Typewriter.Type("\nYou have " + this.character.health.current + " HP left.");
			return true;
		}
		// Named food / healer's kit / antitoxin (heal popup rows).
		if (named !== "")
		{
			const gear = this.namedGear(named);
			if (gear !== null)
			{
				return this.useGearHeal(gear);
			}
		}
		const potion = named === "" ? this.weakestHealingPotion()
			: this.namedHealingPotion(named);
		if (potion === null)
		{
			if (named === "")
			{
				const food = this.weakestFood();
				if (food !== null)
				{
					return this.useGearHeal(food);
				}
			}
			await Typewriter.Type(named === ""
				? "\nYou have no healing potion or food to use!"
				: "\nYou have no " + named + " to use!", Style.WARNING);
			return false;
		}
		const index = this.character.inventory.items.indexOf(potion);
		if (index >= 0)
		{
			this.character.inventory.items.splice(index, 1);
		}
		const before = this.character.health.current;
		potion.onUseRolled(this.character, await playerRoll(this.io, potion.name, potion.level.getValue()));
		await Typewriter.Type("\nYou drink the " + potion.name + " and recover "
			+ (this.character.health.current - before) + " HP.", Style.HEALING);
		await Typewriter.Type("You have " + this.character.health.current + " HP left.");
		return true;
	}

	/** Food/drink, Healer's Kit, or Antitoxin matching a typed name. */
	private namedGear(named: string): Item | null
	{
		let partial: Item | null = null;
		for (const item of this.character.inventory.items)
		{
			const def = Gear.def(item.name);
			if (def === null || !(Gear.isFood(item)
				|| def.kind === "healer" || def.kind === "antitoxin"))
			{
				continue;
			}
			if (item.name.toLowerCase() === named)
			{
				return item;
			}
			if (item.name.toLowerCase().includes(named) && partial === null)
			{
				partial = item;
			}
		}
		return partial;
	}

	/** Weakest food/drink owned (by average heal), for bare "heal". */
	private weakestFood(): Item | null
	{
		let weakest: Item | null = null;
		let weakestAvg = Infinity;
		for (const item of this.character.inventory.items)
		{
			if (!Gear.isFood(item) || (item.charges ?? 1) <= 0)
			{
				continue;
			}
			const avg = Combat.diceAverage(
				(Gear.def(item.name) as Gear.Def).heal as string);
			if (avg < weakestAvg)
			{
				weakestAvg = avg;
				weakest = item;
			}
		}
		return weakest;
	}

	private static diceAverage(notation: string): number
	{
		const match = /^(\d*)d(\d+)([+-]\d+)?$/.exec(notation);
		if (match === null)
		{
			return 0;
		}
		const count = match[1] === "" ? 1 : Number(match[1]);
		return count * (Number(match[2]) + 1) / 2
			+ (match[3] === undefined ? 0 : Number(match[3]));
	}

	/** Eat/drink, spend a healer charge, or take antitoxin. */
	private async useGearHeal(item: Item): Promise<boolean>
	{
		const def = Gear.def(item.name) as Gear.Def;
		const before = this.character.health.current;
		if (def.kind === "antitoxin")
		{
			this.removeItem(item);
			if (this.character.poisoned)
			{
				this.character.poisoned = false;
				await Typewriter.Type("\nYou take the antitoxin. The poison "
					+ "loosens its grip and lets go.", Style.HEALING);
			} else
			{
				this.character.poisonGuard = true;
				await Typewriter.Type("\nYou take the antitoxin. Whatever "
					+ "bites you next, its venom will find no purchase.",
					Style.HEALING);
			}
			return true;
		}
		if (def.kind === "healer")
		{
			if (Gear.spendCharge(item) === "empty")
			{
				this.removeItem(item);
			}
			this.character.health.Restore(await playerRoll(this.io, "Healer's kit", "1d4+1"));
			await Typewriter.Type("\nYou patch yourself up with the healer's kit "
				+ "and recover " + (this.character.health.current - before)
				+ " HP. (" + (item.charges ?? 0) + " charges left)",
				Style.HEALING);
			await Typewriter.Type("You have " + this.character.health.current + " HP left.");
			return true;
		}
		// Food or drink.
		if ((item.charges ?? 1) <= 0)
		{
			await Typewriter.Type("\nThe " + item.name.toLowerCase()
				+ " is empty (0/" + (Gear.fullCharges(item.name) ?? 0)
				+ "). Refill it at a fountain.", Style.WARNING);
			return false;
		}
		const bonus = def.kind === "food"
			? Gear.foodBonus(this.character.inventory.items) : 0;
		this.character.health.Restore(await playerRoll(this.io, item.name, def.heal as string) + bonus);
		if (Gear.spendCharge(item) !== "spent")
		{
			this.removeItem(item);
		}
		await Typewriter.Type("\nYou " + (def.kind === "drink" ? "drink" : "eat")
			+ " the " + item.name
			+ (Gear.keepsWhenEmpty(item)
				? " (" + (item.charges ?? 0) + "/"
					+ (Gear.fullCharges(item.name) ?? 0) + " left)" : "")
			+ " and recover "
			+ (this.character.health.current - before) + " HP.", Style.HEALING);
		await Typewriter.Type("You have " + this.character.health.current + " HP left.");
		return true;
	}

	private removeItem(item: Item): void
	{
		const index = this.character.inventory.items.indexOf(item);
		if (index >= 0)
		{
			this.character.inventory.items.splice(index, 1);
		}
	}

	/** Throwable/scatterable gear in the pack, distinct by name. */
	private throwableItems(): Item[]
	{
		const seen = new Set<string>();
		const items: Item[] = [];
		for (const item of this.character.inventory.items)
		{
			if (Gear.isThrowable(item) && !seen.has(item.name))
			{
				seen.add(item.name);
				items.push(item);
			}
		}
		return items;
	}

	/**
	 * Throw/scatter a consumable: holy water, acid, alchemist's
	 * fire, ball bearings, caltrops, net, hunting trap, oil.
	 * Thrown vials roll d20 + Dex + proficiency vs AC; hindrances
	 * force a Dex save (d20+2 vs 12) or the enemy attacks at a
	 * penalty next turn. False = nothing thrown, turn not spent.
	 */
	private async ThrowItem(named: string): Promise<boolean>
	{
		let item: Item | null = null;
		for (const candidate of this.character.inventory.items)
		{
			if (!Gear.isThrowable(candidate))
			{
				continue;
			}
			if (candidate.name.toLowerCase() === named)
			{
				item = candidate;
				break;
			}
			if (item === null && candidate.name.toLowerCase().includes(named))
			{
				item = candidate;
			}
		}
		if (item === null)
		{
			await Typewriter.Type("\nYou have no " + named + " to throw.",
				Style.WARNING);
			return false;
		}
		const def = Gear.def(item.name) as Gear.Def;
		this.removeItem(item);
		const foe = this.enemy.name;
		if (def.kind === "hindrance" || def.kind === "trap"
			|| def.kind === "net" || def.kind === "oil")
		{
			await this.applyHindrance(item.name, true);
			return true;
		}
		// Thrown vial: ranged attack roll.
		const roll = await playerRoll(this.io, "Throw " + item.name, "d20")
			+ this.character.stats.core.GetDexterityMod()
			+ this.character.CalculateProficiency();
		await Typewriter.Type("\nYou throw the " + item.name + " at " + foe
			+ ". (attack " + roll + " vs AC " + this.enemy.ac + ")");
		if (roll < this.enemy.ac)
		{
			await Typewriter.Type("It shatters on the stone, wasted.",
				Style.WARNING);
			return true;
		}
		let damage: number;
		if (item.name === "Holy Water")
		{
			const undead = /ghost|skeleton|zombie|undead|vampire|wight/i
				.test(foe + " " + this.enemy.baseName);
			damage = await playerRoll(this.io, "Holy Water damage", undead ? "2d6" : "1d4");
			await Typewriter.Type("Holy water bursts over " + foe + " for "
				+ damage + (undead ? " radiant" : " splash")
				+ " damage.", Style.DAMAGE_DEALT);
		} else if (item.name === "Acid Vial")
		{
			damage = await playerRoll(this.io, "Acid Vial damage", "2d6");
			await Typewriter.Type("Acid eats into " + foe + " for " + damage
				+ " damage.", Style.DAMAGE_DEALT);
		} else
		{
			// Alchemist's Fire: sticky flame, burning for 2 turns.
			damage = await playerRoll(this.io, "Alchemist's Fire damage", "1d4") + (this.enemyOiled ? await playerRoll(this.io, "Oil bonus damage", "1d6") : 0);
			this.enemyOiled = false;
			this.enemyBurningTurns = 2;
			await Typewriter.Type("Alchemist's fire clings and burns " + foe
				+ " for " + damage + " damage -- and keeps burning.",
				Style.DAMAGE_DEALT);
		}
		this.enemy.hp -= damage;
		this.damageDealt += damage;
		await this.CheckEnemyHP();
		return true;
	}

	/**
	 * Ball bearings / caltrops / net / trap / oil effect, shared by
	 * the throw action and a pre-scattered room hazard.
	 */
	private async applyHindrance(name: string, announced: boolean): Promise<void>
	{
		const foe = this.enemy.name;
		const save = Rng.roll("d20") + 2;
		switch (name)
		{
		case "Ball Bearings":
			if (save >= 12)
			{
				await Typewriter.Type("\nBall bearings scatter; " + foe
					+ " keeps its footing. (save " + save + " vs 12)");
			} else
			{
				this.enemyAttackPenalty = Math.max(this.enemyAttackPenalty, 3);
				await Typewriter.Type("\nBall bearings scatter under " + foe
					+ "! It windmills for balance. (save " + save
					+ " vs 12; attacks at -3 next turn)", Style.XP);
			}
			break;
		case "Caltrops":
			if (save >= 12)
			{
				await Typewriter.Type("\nCaltrops scatter; " + foe
					+ " steps between them. (save " + save + " vs 12)");
			} else
			{
				const damage = await playerRoll(this.io, "Caltrops damage", "1d4");
				this.enemyAttackPenalty = Math.max(this.enemyAttackPenalty, 3);
				this.enemy.hp -= damage;
				this.damageDealt += damage;
				await Typewriter.Type("\nCaltrops bite into " + foe + " for "
					+ damage + " damage; it limps. (save " + save
					+ " vs 12; attacks at -3 next turn)", Style.DAMAGE_DEALT);
				await this.CheckEnemyHP();
			}
			break;
		case "Net":
			if (save >= 12)
			{
				await Typewriter.Type("\nThe net sails over " + foe
					+ " and tangles on the floor. (save " + save + " vs 12)");
			} else
			{
				this.enemyHeld = true;
				await Typewriter.Type("\nThe net wraps " + foe
					+ " tight! It loses its next turn struggling. (save "
					+ save + " vs 12)", Style.XP);
			}
			break;
		case "Hunting Trap":
		{
			const damage = await playerRoll(this.io, "Hunting Trap damage", "1d6");
			this.enemyAttackPenalty = Math.max(this.enemyAttackPenalty, 2);
			this.enemy.hp -= damage;
			this.damageDealt += damage;
			await Typewriter.Type("\nThe hunting trap snaps shut on " + foe
				+ " for " + damage + " damage. (attacks at -2 next turn)",
				Style.DAMAGE_DEALT);
			await this.CheckEnemyHP();
			break;
		}
		case "Oil Flask":
			this.enemyOiled = true;
			this.enemyAttackPenalty = Math.max(this.enemyAttackPenalty, 2);
			await Typewriter.Type("\nOil slicks the floor and " + foe
				+ " -- slippery now, and very flammable. "
				+ "(attacks at -2 next turn)", Style.XP);
			break;
		default:
			if (announced)
			{
				await Typewriter.Type("\nNothing happens.");
			}
			break;
		}
	}

	/**
	 * Paladin Lay on Hands in combat: choose an amount up to pool and
	 * missing HP (blank = as much as helps). False when unavailable,
	 * so the turn isn't wasted.
	 */
	private async LayOnHands(): Promise<boolean>
	{
		if (!this.character.isPaladin() || this.character.layOnHandsRemaining() <= 0)
		{
			await Typewriter.Type("\nNo lay on hands pool left. Rest in town to restore it.",
				Style.WARNING);
			return false;
		}
		const missing = this.character.health.max - this.character.health.current;
		if (missing <= 0)
		{
			await Typewriter.Type("\nYou're already at full health.", Style.WARNING);
			return false;
		}
		const most = Math.min(this.character.layOnHandsRemaining(), missing);
		await Typewriter.Type("\nHeal how much? (1-" + most + ", blank for " + most + ")");
		this.io.setActions?.([String(most), "cancel"]);
		this.io.setClickableItems?.("", null);
		const input = await this.io.readLine();
		if (input === null || input.trim().toLowerCase() === "cancel")
		{
			return false;
		}
		let amount = most;
		if (input.trim() !== "")
		{
			if (!/^[+-]?\d+$/.test(input.trim()))
			{
				await Typewriter.Type("\nThat's not a number.", Style.WARNING);
				return false;
			}
			amount = Number.parseInt(input.trim(), 10);
		}
		const healed = this.character.layOnHands(amount);
		if (healed <= 0)
		{
			return false;
		}
		const fallen = this.character.isFallenPaladin();
		await Typewriter.Type("\nYou lay a " + (fallen ? "cold, dark" : "glowing")
			+ " hand on your wounds and recover " + healed + " HP. (Pool left: "
			+ this.character.layOnHandsRemaining() + ")", Style.HEALING);
		await Typewriter.Type("You have " + this.character.health.current + " HP left.");
		return true;
	}

	/** Weakest owned health potion whose name matches (exact, then partial). */
	private namedHealingPotion(named: string): ItemPotion | null
	{
		let partial: ItemPotion | null = null;
		for (const item of this.character.inventory.items)
		{
			if (item instanceof ItemPotion
				&& item.type === ItemPotion.PotionType.HEALTH_POTION)
			{
				if (item.name.toLowerCase() === named)
				{
					return item;
				}
				if (item.name.toLowerCase().includes(named)
					&& (partial === null
						|| potionLevelOrdinal(item.level)
							< potionLevelOrdinal(partial.level)))
				{
					partial = item;
				}
			}
		}
		return partial;
	}

	/** Weakest healing potion in the backpack, so big ones are saved for later. */
	private weakestHealingPotion(): ItemPotion | null
	{
		let weakest: ItemPotion | null = null;
		for (const item of this.character.inventory.items)
		{
			if (item instanceof ItemPotion
				&& item.type === ItemPotion.PotionType.HEALTH_POTION)
			{
				if (weakest === null
					|| potionLevelOrdinal(item.level) < potionLevelOrdinal(weakest.level))
				{
					weakest = item;
				}
			}
		}
		return weakest;
	}

	private async Run(): Promise<void>
	{
		if (this.combatTestMode)
		{
			// Original combat-test behavior.
			this.enemy.hp = 0;
			await Save.Write(this.character, this.character.name + ".char");
		}
		this.fled = true;
		await Typewriter.Type("\nYou run away!");
	}

	private async EnemyTurn(): Promise<void>
	{
		this.UpdateTitleWindow();
		// Pre-scattered room hazard (ball bearings etc.) springs
		// on the enemy's first turn in the room.
		if (this.roomHazard !== null)
		{
			const hazard = this.roomHazard;
			this.roomHazard = null;
			await Typewriter.Type("\nYour scattered " + hazard.toLowerCase()
				+ " do their work!", Style.XP);
			await this.applyHindrance(hazard, false);
			if (this.enemy.hp < 1)
			{
				return;
			}
		}
		// Alchemist's fire keeps burning at the start of its turn.
		if (this.enemyBurningTurns > 0)
		{
			this.enemyBurningTurns--;
			const burn = Rng.roll("1d4");
			this.enemy.hp -= burn;
			this.damageDealt += burn;
			await Typewriter.Type("\n" + this.enemy.name + " burns for "
				+ burn + " more damage.", Style.DAMAGE_DEALT);
			await this.CheckEnemyHP();
			if (this.enemy.hp < 1)
			{
				return;
			}
		}
		// Troll regeneration (0.5.0): heals at the start of its
		// turn, never above the HP it started the fight with.
		// Burn above can still outpace it; so can focused damage.
		if (this.enemy.regenPerTurn > 0 && this.enemy.hp > 0
			&& this.enemy.hp < this.enemyStartHp)
		{
			const regen = Math.min(this.enemy.regenPerTurn,
				this.enemyStartHp - this.enemy.hp);
			this.enemy.hp += regen;
			await Typewriter.Type("\n" + this.enemy.name
				+ "'s wounds knit closed. It regenerates " + regen
				+ " HP. (" + this.enemy.hp + " HP left.)", Style.ENEMY);
		}
		// Poison ticks while you fight (antitoxin/rest/Mousey cure).
		if (this.character.poisoned && this.character.health.current > 0)
		{
			const tick = Rng.roll("1d4");
			this.character.health.Remove(tick);
			await Typewriter.Type("\nPoison burns through you for " + tick
				+ " damage.", Style.DAMAGE_TAKEN);
			await this.CheckPlayerHP();
			if (this.character.health.current < 1
				&& (!this.partyActive || this.consciousPartyCount() < 1))
			{
				return;
			}
		}
		// Guests' poison ticks on the same beat as the host's.
		if (this.partyActive)
		{
			for (const guest of this.activeParty)
			{
				if (guest.character.poisoned
					&& guest.character.health.current > 0
					&& !this.withdrawnGuests.has(guest.id))
				{
					const tick = Rng.roll("1d4");
					await Typewriter.Type("\nPoison burns through "
						+ guest.name + " for " + tick + " damage.",
						Style.DAMAGE_TAKEN);
					await this.damageGuest(guest, tick);
				}
			}
			if (this.consciousPartyCount() < 1)
			{
				return;
			}
		}
		if (this.enemyHeld)
		{
			this.enemyHeld = false;
			await Typewriter.Type("\n" + this.enemy.name + " is held fast and loses its turn.",
				Style.XP);
			this.shieldBonus = 0;
			this.enemyAttackPenalty = 0;
			return;
		}
		// Barbarian rage: once bloodied, for the rest of the fight.
		if (this.enemy.canRage && !this.enemy.rageActive && this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.rageActive = true;
			this.enemy.damageBonus += 2;
			await Typewriter.Type("\n" + this.enemy.name + " ROARS. Rage! (+2 damage, weapon damage "
				+ "against them halved)", Style.ENEMY);
		}
		// Fighter Second Wind: once per fight, costs the turn.
		if (this.enemy.secondWindDice !== null && !this.enemy.secondWindUsed
			&& this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.secondWindUsed = true;
			const heal = Rng.roll(this.enemy.secondWindDice);
			this.enemy.hp += heal;
			await Typewriter.Type("\n" + this.enemy.name + " catches a second wind and recovers "
				+ heal + " HP.", Style.HEALING);
			await Typewriter.Type("Enemy has " + this.enemy.hp + " HP left.");
			return;
		}
		// Paladin lay on hands: once per fight, when badly hurt, and
		// it costs her the turn. Clearly messaged, never silent.
		if (this.enemy.layOnHandsPool > 0 && !this.enemy.layOnHandsUsed
			&& this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.layOnHandsUsed = true;
			// Same pool rule as player paladins (5 x level), spent at
			// most 10 at a time: she is defending her inn, not
			// executing a guest. The rest of the pool persists.
			const heal = Math.min(10, this.enemy.layOnHandsPool);
			this.enemy.layOnHandsPool -= heal;
			this.enemy.hp += heal;
			await Typewriter.Type("\n" + this.enemy.name
				+ " presses a glowing hand to her wounds. Lay on hands -- she recovers "
				+ heal + " HP.", Style.HEALING);
			await Typewriter.Type("Enemy has " + this.enemy.hp + " HP left.");
			return;
		}
		// Caster NPCs: heal when hurt, else cantrip sometimes.
		if (this.enemy.healSpellDice !== null && this.enemy.spellUses > 0
			&& this.enemy.hp * 2 <= this.enemyStartHp)
		{
			this.enemy.spellUses--;
			const heal = Math.max(1, Rng.roll(this.enemy.healSpellDice) + 3);
			this.enemy.hp += heal;
			await Typewriter.Type("\n" + this.enemy.name + " casts Cure Wounds and recovers "
				+ heal + " HP.", Style.HEALING);
			this.shieldBonus = 0;
			return;
		}
		// Ally aggro (0.6.0): the boss sometimes turns on the ally
		// instead -- a plain weapon attack against their AC. Their
		// HP/down state persists for retreats and the run save.
		if (this.ally !== null && !this.ally.down && this.ally.hp > 0
			&& Rng.nextInt(100) < 40)
		{
			const ally = this.ally;
			const act = this.enemy.actions[Rng.nextInt(this.enemy.actions.length)];
			await Typewriter.Type("\n" + this.enemy.name + " turns on " + ally.name
				+ " with " + act.name + "!", Style.ENEMY);
			const roll = Rng.roll("d20") + this.enemy.attackBonus
				- this.enemyAttackPenalty;
			this.enemyAttackPenalty = 0;
			if (roll >= ally.ac)
			{
				const damage = Math.max(1,
					Rng.roll(act.hit) + this.enemy.damageBonus);
				ally.hp -= damage;
				await Typewriter.Type("It hits " + ally.name + " for " + damage
					+ ". (" + Math.max(0, ally.hp) + "/" + ally.maxHp + " HP)",
					Style.DAMAGE_TAKEN);
				if (ally.hp < 1)
				{
					ally.hp = 0;
					ally.down = true;
					await Typewriter.Type(ally.name + " goes down! They crawl "
						+ "clear of the fight, alive but out of it.", Style.WARNING);
				}
			} else
			{
				await Typewriter.Type(ally.name + " dodges aside -- it misses!",
					Style.XP);
			}
			this.shieldBonus = 0;
			return;
		}
		// Party targeting: a random conscious member (host or
		// guest) takes the attack. Picking the host falls
		// through to the original path below untouched.
		if (this.partyActive)
		{
			const target = this.pickEnemyTarget();
			if (target.kind === "guest")
			{
				await this.enemyAttackGuest(target.guest);
				return;
			}
		}
		if (this.enemy.cantripDice !== null && Rng.nextInt(100) < 45)
		{
			await Typewriter.Type("\n" + this.enemy.name + " casts " + this.enemy.cantripName + ".",
				Style.ENEMY);
			const attack = Rng.roll("d20") + this.enemy.spellAttackBonus;
			if (attack >= this.character.ac + this.shieldBonus + Cooking.acBonus({version:1 as const,knownRecipes:this.character.knownRecipes,buff:this.character.dishBuff}))
			{
				const damage = Math.max(1, Rng.roll(this.enemy.cantripDice) + 2);
				{ const cs={version:1 as const,knownRecipes:this.character.knownRecipes,buff:this.character.dishBuff}; const ab=Cooking.absorbDamage(cs,damage); this.character.dishBuff=cs.buff; if(ab.absorbed>0){await Typewriter.Type('Your meal\'s warmth absorbs '+ab.absorbed+' damage.',Style.HEALING);} this.character.health.Remove(ab.remaining); }
				await Typewriter.Type("It hits you for " + damage + ".", Style.DAMAGE_TAKEN);
			} else
			{
				await Typewriter.Type("It misses you.");
			}
			this.shieldBonus = 0;
			await this.CheckPlayerHP();
			return;
		}
		const act = this.enemy.actions[Rng.nextInt(this.enemy.actions.length)];
		await Typewriter.Type("\n" + this.enemy.name + " readies to use " + act.name, Style.ENEMY);
		await Typewriter.Type("\nRolling for attack.");
		const penalty = this.enemyAttackPenalty;
		this.enemyAttackPenalty = 0;
		const roll = Rng.roll("d20") + this.enemy.attackBonus - penalty;
		await Typewriter.Type("Got: " + roll
			+ (penalty > 0 ? " (hindered -" + penalty + ")" : ""));
		if (roll >= this.character.ac + this.shieldBonus + Cooking.acBonus({version:1 as const,knownRecipes:this.character.knownRecipes,buff:this.character.dishBuff}))
		{
			await Typewriter.Type("\n" + this.enemy.name + " attacks with " + act.name, Style.ENEMY);
			let damage = Math.max(1, Rng.roll(act.hit) + this.enemy.damageBonus);
			if (this.enemy.sneakAttackDice !== null)
			{
				const sneak = Rng.roll(this.enemy.sneakAttackDice);
				damage += sneak;
				this.enemy.sneakAttackDice = null;
				await Typewriter.Type("Sneak attack! +" + sneak + " damage.", Style.ENEMY);
			}
			if (this.enemy.smiteDice !== null && this.enemy.smitesLeft > 0
				&& !this.enemy.smiteUsedThisFight)
			{
				const smite = Rng.roll(this.enemy.smiteDice);
				damage += smite;
				this.enemy.smitesLeft--;
				this.enemy.smiteUsedThisFight = true;
				await Typewriter.Type("Divine smite! " + this.enemy.name + "'s blade flares with "
					+ (this.enemy.smiteNecrotic ? "dark, necrotic" : "radiant") + " light. +"
					+ smite + " damage.", Style.ENEMY);
			}
			{ const cs={version:1 as const,knownRecipes:this.character.knownRecipes,buff:this.character.dishBuff}; const ab=Cooking.absorbDamage(cs,damage); this.character.dishBuff=cs.buff; if(ab.absorbed>0){await Typewriter.Type('Your meal\'s warmth absorbs '+ab.absorbed+' damage.',Style.HEALING);} this.character.health.Remove(ab.remaining); }
			await Typewriter.Type("Hits you for " + damage, Style.DAMAGE_TAKEN);
			// Venomous bites: gnolls and mimics sometimes poison.
			if (!this.character.poisoned
				&& /bite/i.test(act.name)
				&& /gnoll|treasure chest|mimic/i.test(
					this.enemy.baseName + " " + this.enemy.name)
				&& Rng.nextInt(100) < 25)
			{
				if (this.character.poisonGuard)
				{
					this.character.poisonGuard = false;
					await Typewriter.Type("Venom slicks the wound -- and "
						+ "slides off. The antitoxin holds.", Style.HEALING);
				} else
				{
					this.character.poisoned = true;
					await Typewriter.Type("The bite burns wrong. You are "
						+ "POISONED -- antitoxin, rest, or Mousey can cure it.",
						Style.WARNING);
				}
			}
			if (this.enemy.canFlurry && !this.enemy.flurryUsed && this.character.health.current > 0)
			{
				this.enemy.flurryUsed = true;
				const flurryRoll = Rng.roll("d20") + this.enemy.attackBonus;
				if (flurryRoll >= this.character.ac)
				{
					const flurry = Math.max(1, Rng.roll("1d4") + this.enemy.damageBonus);
					this.character.health.Remove(flurry);
					await Typewriter.Type("Flurry of Blows! An extra strike hits you for " + flurry + ".",
						Style.ENEMY);
				} else
				{
					await Typewriter.Type("Flurry of Blows! The extra strike whistles past you.",
						Style.ENEMY);
				}
			}
			await this.CheckPlayerHP();
		} else
		{
			await Typewriter.Type("\n" + this.enemy.name + " misses with " + act.name
				+ (this.shieldBonus > 0 ? " -- your Shield turns it aside." : ""));
		}
		this.shieldBonus = 0;
	}

	private async CheckPlayerHP(): Promise<void>
	{
		if (this.character.health.current < 1 && this.character.tryRevive())
		{
			// Revive item consumed: the fight goes on, boss damage
			// already dealt stays dealt.
			await Typewriter.Type("\nThe Second-Chance Charm breaks instead of you -- "
				+ "and you gasp back to life with " + this.character.health.current
				+ " HP!", Style.HEALING);
			if (this.partyActive)
			{
				this.deathSaves.delete("\0host");
			}
		} else if (this.character.health.current < 1)
		{
			if (this.partyActive)
			{
				this.ensureSaves({ kind: "host" });
				await Typewriter.Type("\n" + this.character.name
					+ " is DOWNED -- not dead yet. Death saves begin; "
					+ "revive them!", Style.WARNING);
			} else
			{
				await Typewriter.Type("\nYou have died.", Style.ENEMY);
			}
		} else
		{
			await Typewriter.Type("\nYou have " + this.character.health.current + " HP left.");
		}
	}

	private async CheckEnemyHP(): Promise<void>
	{
		if (this.enemy.hp < 1)
		{
			this.enemy.hp = 0;
			await Typewriter.Type("\nEnemy has died.", Style.XP);
			await Typewriter.Type("Gained " + this.enemy.xp + " XP.", Style.XP);
			await this.character.GainEXP(this.enemy.xp);
			await this.LootDrops();
			this.character.battles++;
			if (this.combatTestMode)
			{
				await Save.Write(this.character, this.character.name + ".char");
			}
			// In the dungeon, banking happens when you leave after the
			// boss; the run save (not the .char) tracks progress meanwhile.
		} else
		{
			await Typewriter.Type("\nEnemy has " + this.enemy.hp + " HP left.");
		}
	}

	private async LootDrops(): Promise<void>
	{
		await Typewriter.Type("\nSearching enemy inventory.\n");
		if (!this.enemy.fixedLoot)
		{
			this.enemy.RandomizeInventory();
		}
		for (const item of this.enemy.inventory.items)
		{
			if (Gear.isRevive(item) && this.character.carriesRevive())
			{
				await Typewriter.Type("Found " + item.name
					+ " -- but one charm to a soul; it crumbles unclaimed.",
					Style.WARNING);
				continue;
			}
			this.character.inventory.items.push(item.copy());
			await Typewriter.Type("Found " + item.name, Style.ITEM);
		}

		if (this.enemy.inventory.platinum > 0)
		{
			this.character.inventory.platinum += this.enemy.inventory.platinum;
			await Typewriter.Type("Found " + this.enemy.inventory.platinum + " platinum!",
				Style.CURRENCY);
		}

		if (this.enemy.inventory.gold > 0)
		{
			this.character.inventory.gold += this.enemy.inventory.gold;
			await Typewriter.Type("Found " + this.enemy.inventory.gold + " gold!", Style.CURRENCY);
		}

		if (this.enemy.inventory.electrum > 0)
		{
			this.character.inventory.electrum += this.enemy.inventory.electrum;
			await Typewriter.Type("Found " + this.enemy.inventory.electrum + " electrum!",
				Style.CURRENCY);
		}

		if (this.enemy.inventory.silver > 0)
		{
			this.character.inventory.silver += this.enemy.inventory.silver;
			await Typewriter.Type("Found " + this.enemy.inventory.silver + " silver!",
				Style.CURRENCY);
		}

		if (this.enemy.inventory.copper > 0)
		{
			this.character.inventory.copper += this.enemy.inventory.copper;
			await Typewriter.Type("Found " + this.enemy.inventory.copper + " copper!",
				Style.CURRENCY);
		}
	}

	private UpdateTitleWindow(): void
	{
		this.io.setTitle(this.character.name + " HP: " + this.character.health.current + "  "
			+ this.enemy.name + " HP: " + this.enemy.hp + "\n");
		// Keep the web sheet modal's HP/MP current mid-fight.
		this.io.setCharacterSnapshot?.(characterSnapshot(this.character));
	}
}

export namespace Combat
{
	export enum Outcome
	{
		VICTORY = "VICTORY",
		DEFEAT = "DEFEAT",
		FLED = "FLED",
		INPUT_ENDED = "INPUT_ENDED",
		/** Talked a town NPC down; combat ends, opinion suffers. */
		DEFUSED = "DEFUSED",
	}

	/**
	 * How a defuse attempt is judged, for town NPC combat. Returns
	 * true when the NPC stands down. The town owns the DC, opinion
	 * changes, and dialogue; combat owns the turn. May be async when
	 * the handler prints.
	 */
	export type DefuseHandler =
		| { attempt(combat: Combat, enemy: Enemy): boolean | Promise<boolean> }
		| ((combat: Combat, enemy: Enemy) => boolean | Promise<boolean>);
}
