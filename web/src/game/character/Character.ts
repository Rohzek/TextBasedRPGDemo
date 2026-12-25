import { Rng } from "../../util/Rng.js";
import { playerRoll } from "../../util/DiceRoll.js";
import { Settings } from "../../util/Settings.js";
import { Style } from "../../util/Style.js";
import { Typewriter } from "../../util/Typewriter.js";
import { Gear } from "../items/Gear.js";
import { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Shield } from "../items/Shield.js";
import { Spells } from "../magic/Spells.js";
import { Alignments } from "./alignment/Alignments.js";
import { Classes } from "./classes/Classes.js";
import { IClass } from "./classes/IClass.js";
import { Proficiencies } from "./classes/Proficiencies.js";
import { Health } from "./health/Health.js";
import { Languages } from "./language/Languages.js";
import { Magic } from "./Magic.js";
import { Mana } from "./mana/Mana.js";
import { Money } from "./Money.js";
import { Race } from "./race/Race.js";
import { Races } from "./race/Races.js";
import { Gods } from "./religion/Gods.js";
import { Stats } from "./stats/Stats.js";
import { Inventory } from "./Inventory.js";

export class Character
{
	public name = "";
	public gender = "";
	public health: Health;
	public mana: Mana;
	public ac = 0;
	public level = 0;
	public experience = 0;
	public stats: Stats;
	public race: Race | null;
	public character_class: IClass | null = null;
	public magicks: Magic[] = [];
	public inventory: Inventory;
	public battles = 0;
	/** Deepest dungeon floor reached (0 = never entered). */
	public deepestFloor = 0;
	/**
	 * Deepest dungeon floor whose boss this character has beaten
	 * (0 = none). Gates the starting-floor choice: a new run may
	 * start on any floor up to this one. Persisted; older saves
	 * migrate conservatively in Load (see deepest_cleared_floor).
	 */
	public deepestClearedFloor = 0;
	/** Transient: who/what killed this character, for the death screen. */
	public deathCause = "";
	/** Bosses beaten, ever. Rose's shipments improve as this grows. */
	public bossesBeaten = 0;
	/**
	 * Paid Erika 2 gp for the inn room: access for THIS character's
	 * lifetime. The stored items persist in the town save across
	 * characters, but each new character pays again.
	 */
	public innRoomAccess = false;
	/** Paid Elior 5 gp: THIS character may use the bank; balance persists across characters. */
	public bankAccess = false;
	/** Where in town this character is standing (TownMap tile id). */
	public townTile = "gate";
	/**
	 * Town tiles this character has looked around: entry then shows
	 * the expanded description (dynamic bits still update). Per
	 * character -- a new character sees the town fresh.
	 */
	public lookedTiles: string[] = [];
	/**
	 * Town tiles this character has been described (dynamic text
	 * speed: repeat visits type faster). Per character, like
	 * lookedTiles -- a new character sees the town fresh.
	 */
	public visitedTiles: string[] = [];
	/**
	 * Town tiles where this character examined something (dynamic
	 * text speed: familiar places type fastest). Per character.
	 */
	public examinedTiles: string[] = [];
	/**
	 * One-time notices from loading this save (e.g. gear unequipped
	 * by class-proficiency migration). Shown once, never saved.
	 */
	public readonly loadNotices: string[] = [];
	/**
	 * Paladin resources remaining. -1 means "full" (new character or
	 * pre-ability save); spend/restore materializes the number.
	 * Persisted in .char and run saves.
	 */
	public layOnHandsPool = -1;
	public smiteUses = -1;
	public greaterSmiteUses = -1;
	/** Known spells (names in game.magic.Spells); learned from Ali. */
	public knownSpells: string[] = [];
	public knownRecipes: string[] = ["campfire-roast"];
	public dishBuff: import("../cooking/Cooking.js").Cooking.DishBuff | null = null;
	/** Spell slots remaining by spell level 1..3; -1 = full. */
	public spellSlotsRemaining: number[] = [-1, -1, -1];
	/** Signature feature uses remaining (inspiration/channel/wild shape/sorcery); -1 = full. */
	public featureUses = -1;
	public arcaneRecoveryUsed = false;
	/** Mage Armor active (AC floor 13+Dex while unarmored). */
	public mageArmor = false;
	/**
	 * Poisoned (foul fountain, gnoll/mimic bite): ticks in combat
	 * and while walking the dungeon until cured by Antitoxin, a
	 * long rest, or Mousey. Persisted in .char/run saves.
	 */
	public poisoned = false;
	/** Antitoxin taken while healthy: negates the next poisoning. */
	public poisonGuard = false;
	/** Basic Poison applied: next landed weapon hit adds 2d4. */
	public poisonedWeapon = false;
	/**
	 * Mousey's Second-Chance Charm donation already claimed
	 * (0.6.0): once per character, ever -- using, losing, or
	 * selling the charm does not re-open the offer. Absent in
	 * old saves = false.
	 */
	public mouseyCharmClaimed = false;

	constructor();
	constructor(name: string, gender: string, health: Health, mana: Mana, ac: number,
		level: number, experience: number, stats: Stats, race: Race,
		character_class: IClass, magicks: Magic[], inventory: Inventory, battles: number);
	constructor(name?: string, gender?: string, health?: Health, mana?: Mana, ac?: number,
		level?: number, experience?: number, stats?: Stats, race?: Race,
		character_class?: IClass, magicks?: Magic[], inventory?: Inventory, battles?: number)
	{
		if (name === undefined)
		{
			this.stats = new Stats(this);
			this.health = new Health();
			this.mana = new Mana();
			this.race = null;
			this.inventory = new Inventory();
		} else
		{
			this.name = name;
			this.gender = gender!;
			this.health = health!;
			this.ac = ac!;
			this.mana = mana!;
			this.level = level!;
			this.experience = experience!;
			this.stats = stats!;
			this.race = race!;
			this.character_class = character_class!;
			this.magicks = magicks!;
			this.inventory = inventory!;
			this.battles = battles!;
		}
	}

	public copy(): Character
	{
		// Java shares stats/race/class/magicks with the original; preserved.
		const copied = new Character(this.name, this.gender, this.health.copy(), this.mana.copy(),
			this.ac, this.level, this.experience, this.stats, this.race!, this.character_class!,
			this.magicks, this.inventory.copy(), this.battles);
		copied.deepestFloor = this.deepestFloor;
		copied.deepestClearedFloor = this.deepestClearedFloor;
		copied.bossesBeaten = this.bossesBeaten;
		copied.innRoomAccess = this.innRoomAccess;
		copied.bankAccess = this.bankAccess;
		copied.townTile = this.townTile;
		copied.lookedTiles = [...this.lookedTiles];
		copied.visitedTiles = [...this.visitedTiles];
		copied.examinedTiles = [...this.examinedTiles];
		copied.layOnHandsPool = this.layOnHandsPool;
		copied.smiteUses = this.smiteUses;
		copied.greaterSmiteUses = this.greaterSmiteUses;
		copied.knownSpells = [...this.knownSpells];
		copied.knownRecipes = [...this.knownRecipes];
		copied.dishBuff = this.dishBuff == null ? null : { ...this.dishBuff };
		copied.spellSlotsRemaining = [...this.spellSlotsRemaining];
		copied.featureUses = this.featureUses;
		copied.arcaneRecoveryUsed = this.arcaneRecoveryUsed;
		copied.mageArmor = this.mageArmor;
		copied.poisoned = this.poisoned;
		copied.poisonGuard = this.poisonGuard;
		copied.poisonedWeapon = this.poisonedWeapon;
		copied.mouseyCharmClaimed = this.mouseyCharmClaimed;
		return copied;
	}

	/**
	 * AC is 10 + Dexterity modifier plus equipped armor/shield, with
	 * diminishing stacking (see Inventory.armorClassBonus). Monks
	 * wearing no armor and no shield instead get unarmored defense:
	 * 10 + Dexterity + Wisdom (5e). Called whenever equipment changes.
	 */
	public recalculateAC(): number
	{
		if (this.isMonk() && this.inventory.armor.length === 0
			&& !(this.inventory.off_hand instanceof Shield))
		{
			this.ac = 10 + this.stats.core.GetDexterityMod()
				+ this.stats.core.GetWisdomMod();
			return this.ac;
		}
		this.ac = 10 + this.stats.core.GetDexterityMod() + this.inventory.armorClassBonus();
		if (this.mageArmor && this.inventory.armor.length === 0)
		{
			this.ac = Math.max(this.ac, 13 + this.stats.core.GetDexterityMod());
		}
		return this.ac;
	}

	public isMonk(): boolean
	{
		return this.character_class != null
			&& this.character_class.getName().toLowerCase() === "monk";
	}

	public className(): string
	{
		return this.character_class == null ? "" : this.character_class.getName();
	}

	/**
	 * House rule (Erika): 5e has no alignment restrictions -- a
	 * chaotic evil paladin is legal -- but any Paladin who is not
	 * Lawful Good or Lawful Neutral is a Fallen Paladin /
	 * Oathbreaker. Derived from class + alignment, so no save
	 * migration: the flag follows the alignment wherever it goes.
	 * Player paladin abilities don't exist yet; when they land,
	 * fallen paladins keep the same numbers with dark flavor
	 * (necrotic smite, no lay on hands, tarnished holy symbol) --
	 * documented in docs/TOWN.md as a veto point.
	 */
	public isFallenPaladin(): boolean
	{
		if (this.className().toLowerCase() !== "paladin"
			|| this.character_class!.getAlignment() == null)
		{
			return false;
		}
		const alignment = this.character_class!.getAlignment()!.name;
		return alignment.toLowerCase() !== "lawful good"
			&& alignment.toLowerCase() !== "lawful neutral";
	}

	/** Class as shown on sheets: fallen paladins are named as such. */
	public classTitle(): string
	{
		return this.isFallenPaladin() ? "Fallen Paladin (Oathbreaker)" : this.className();
	}

	public isPaladin(): boolean
	{
		return this.className().toLowerCase() === "paladin";
	}

	// ------------------------------------------------------------------
	// Paladin abilities (5e-flavored; innkeeper Erika uses the same
	// rules at her level). Lay on Hands from level 1, Divine Smite
	// from level 2. Resources restore on a long rest = returning to
	// town (leaving the dungeon / resting before a run). The descend
	// rest heal does NOT restore them. Fallen paladins: same numbers,
	// dark flavor -- necrotic smite, and lay on hands still works
	// (oathbreaker mercy is still mercy; veto point in docs).
	// ------------------------------------------------------------------

	/** Lay on Hands pool maximum: 5 x paladin level (level 1+). */
	public layOnHandsMax(): number
	{
		return this.isPaladin() ? 5 * Math.max(1, this.level) : 0;
	}

	public layOnHandsRemaining(): number
	{
		if (!this.isPaladin())
		{
			return 0;
		}
		return this.layOnHandsPool < 0 ? this.layOnHandsMax()
			: Math.min(this.layOnHandsPool, this.layOnHandsMax());
	}

	/** Divine Smite uses by level, approximating 5e spell slots. */
	public smiteMax(): number
	{
		if (!this.isPaladin() || this.level < 2)
		{
			return 0;
		}
		switch (this.level)
		{
		case 2: return 2;
		case 3:
		case 4: return 3;
		default: return 4;
		}
	}

	/** Greater smites (+1d8, 2nd-level slots) from level 5. */
	public greaterSmiteMax(): number
	{
		return this.isPaladin() && this.level >= 5 ? 2 : 0;
	}

	public smiteRemaining(): number
	{
		return this.smiteUses < 0 ? this.smiteMax() : Math.min(this.smiteUses, this.smiteMax());
	}

	public greaterSmiteRemaining(): number
	{
		return this.greaterSmiteUses < 0 ? this.greaterSmiteMax()
			: Math.min(this.greaterSmiteUses, this.greaterSmiteMax());
	}

	/** Long rest: pool and smite uses back to full. */
	public restorePaladinResources(): void
	{
		this.layOnHandsPool = -1;
		this.smiteUses = -1;
		this.greaterSmiteUses = -1;
	}

	/**
	 * Spend Lay on Hands pool to heal. Amount is clamped to pool and
	 * missing HP. Returns HP actually restored (0 = can't/won't).
	 */
	public layOnHands(amount: number): number
	{
		const heal = Math.min(amount,
			Math.min(this.layOnHandsRemaining(), this.health.max - this.health.current));
		if (heal <= 0)
		{
			return 0;
		}
		this.layOnHandsPool = this.layOnHandsRemaining() - heal;
		this.health.Restore(heal);
		return heal;
	}

	/** Spend pool on someone else (wounded NPC). Returns HP worth spent. */
	public spendLayOnHands(amount: number): number
	{
		const spent = Math.max(0, Math.min(amount, this.layOnHandsRemaining()));
		if (spent > 0)
		{
			this.layOnHandsPool = this.layOnHandsRemaining() - spent;
		}
		return spent;
	}

	/** Spend one smite use (greater first when asked). False when none left. */
	public spendSmite(greater: boolean): boolean
	{
		if (greater)
		{
			if (this.greaterSmiteRemaining() <= 0)
			{
				return false;
			}
			this.greaterSmiteUses = this.greaterSmiteRemaining() - 1;
			return true;
		}
		if (this.smiteRemaining() <= 0)
		{
			return false;
		}
		this.smiteUses = this.smiteRemaining() - 1;
		return true;
	}

	/** Sheet line for paladin resources, or empty for other classes. */
	public paladinResourcesText(): string
	{
		if (!this.isPaladin())
		{
			return "";
		}
		let text = "";
		text += "Lay on Hands pool: " + this.layOnHandsRemaining() + "/"
			+ this.layOnHandsMax();
		if (this.level >= 2)
		{
			text += "  Divine Smite uses: " + this.smiteRemaining() + "/"
				+ this.smiteMax();
			if (this.greaterSmiteMax() > 0)
			{
				text += " (+" + this.greaterSmiteRemaining() + " greater)";
			}
			text += this.isFallenPaladin() ? " (necrotic)" : " (radiant)";
		}
		return text;
	}

	/**
	 * Equip a backpack item, enforcing class proficiencies (see
	 * {@link Proficiencies}). Refusals name the restriction and
	 * change nothing. `offHand` forces the off-hand slot.
	 */
	public equipItem(item: Item, offHand: boolean): string
	{
		const refusal = Proficiencies.refusalReason(this.className(), item);
		if (refusal != null)
		{
			return refusal;
		}
		const message = offHand ? this.inventory.EquipOffHand(item)
			: this.inventory.equip(item);
		this.recalculateAC();
		return message;
	}

	/**
	 * Migration for saves from before class restrictions: anything
	 * equipped that this class may not use goes back in the pack
	 * (never deleted), with a notice for the player. Returns the
	 * notices (also kept in {@link Character.loadNotices}).
	 */
	public unequipIllegalGear(): string[]
	{
		const notices: string[] = [];
		if (this.inventory.main_hand.name.length > 0
			&& !Proficiencies.canEquip(this.className(), this.inventory.main_hand))
		{
			notices.push("Your " + this.inventory.main_hand.name + " goes back in your pack -- "
				+ Proficiencies.refusalReason(this.className(), this.inventory.main_hand));
			this.inventory.items.push(this.inventory.main_hand);
			this.inventory.main_hand = Items.NOTHING;
		}
		if (this.inventory.off_hand.name.length > 0
			&& !Proficiencies.canEquip(this.className(), this.inventory.off_hand))
		{
			notices.push("Your " + this.inventory.off_hand.name + " goes back in your pack -- "
				+ Proficiencies.refusalReason(this.className(), this.inventory.off_hand));
			this.inventory.items.push(this.inventory.off_hand);
			this.inventory.off_hand = Items.NOTHING;
		}
		const keptArmor = [];
		for (const piece of this.inventory.armor)
		{
			if (!Proficiencies.canEquip(this.className(), piece))
			{
				notices.push("Your " + piece.name + " goes back in your pack -- "
					+ Proficiencies.refusalReason(this.className(), piece));
				this.inventory.items.push(piece);
			} else
			{
				keptArmor.push(piece);
			}
		}
		this.inventory.armor = keptArmor;
		this.loadNotices.push(...notices);
		this.recalculateAC();
		return notices;
	}

	/**
	 * A new character starts with nothing but a dagger and a randomized
	 * purse: (2d6+2) x 5 gold, plus a little silver and copper. The
	 * merchant outside the dungeon is where a lucky roll turns into gear.
	 * Returns a line describing the roll, for character creation.
	 */
	public grantStartingLoadout(): string
	{
		this.inventory = new Inventory();
		this.inventory.main_hand = Items.DAGGER.copy();
		const goldRoll = Rng.roll("2d6") + 2;
		this.inventory.gold = goldRoll * 5;
		this.inventory.silver = Rng.roll("1d10");
		this.inventory.copper = Rng.roll("1d20");
		// Creation already set knownSpells (defaults kept or spells the
		// player picked); only fill the starting set when nothing was
		// chosen, so a custom pick is never overwritten here.
		if (this.knownSpells.length === 0)
		{
			this.knownSpells = [...Spells.startingKnown(this.className())];
		}
		// A fresh character starts charged: spell slots, feature
		// uses, paladin resources, and MP all full, whatever the
		// creation flow left behind.
		this.spellSlotsRemaining = [-1, -1, -1];
		this.featureUses = -1;
		this.arcaneRecoveryUsed = false;
		this.restorePaladinResources();
		this.mana.current = this.mana.max;
		this.recalculateAC();
		return "You start with a dagger and a purse of " + Money.describe(this.inventory)
			+ " (rolled " + goldRoll + " on 2d6+2, times 5 gold).";
	}

	// ------------------------------------------------------------------
	// Spellcasting (simplified 5e; see game.magic.Spells). Slots
	// restore on a long rest at the inn (NOT by leaving the dungeon,
	// NOT on descend -- except Warlock pact slots, short-rest).
	// ------------------------------------------------------------------

	public isCaster(): boolean
	{
		return Spells.isCaster(this.className());
	}

	/** Slots of each spell level 1..3 at this character level. */
	public spellSlotsMax(): number[]
	{
		const cls = this.className();
		const lvl = Math.max(1, this.level);
		switch (cls)
		{
		case "Bard":
		case "Cleric":
		case "Druid":
		case "Sorcerer":
		case "Wizard":
			return lvl >= 5 ? [4, 3, 2]
				: lvl === 4 ? [4, 3, 0] : lvl === 3 ? [4, 2, 0]
					: lvl === 2 ? [3, 0, 0] : [2, 0, 0];
		case "Warlock":
			return lvl >= 5 ? [0, 0, 2]
				: lvl >= 3 ? [0, 2, 0] : lvl === 2 ? [2, 0, 0]
					: [1, 0, 0];
		case "Paladin":
		case "Ranger":
			return lvl >= 5 ? [4, 2, 0]
				: lvl >= 3 ? [3, 0, 0] : lvl === 2 ? [2, 0, 0]
					: [0, 0, 0];
		default:
			return [0, 0, 0];
		}
	}

	public slotsRemaining(spellLevel: number): number
	{
		if (spellLevel <= 0)
		{
			return Number.MAX_SAFE_INTEGER;
		}
		const max = this.spellSlotsMax()[spellLevel - 1];
		const remaining = this.spellSlotsRemaining[spellLevel - 1];
		return remaining < 0 ? max : Math.min(remaining, max);
	}

	public spendSlot(spellLevel: number): boolean
	{
		if (spellLevel <= 0)
		{
			return true;
		}
		if (this.slotsRemaining(spellLevel) <= 0)
		{
			return false;
		}
		this.spellSlotsRemaining[spellLevel - 1] = this.slotsRemaining(spellLevel) - 1;
		return true;
	}

	/**
	 * Optional MP spend on a damaging spell: +1 damage per point
	 * (Combat asks; typed "cast <spell> +3" / "mp 3" also works).
	 * Spends at most the MP actually held; returns points spent.
	 */
	public spendManaForDamage(points: number): number
	{
		const spent = Math.max(0, Math.min(Math.trunc(points) || 0,
			this.mana?.current ?? 0));
		if (spent > 0)
		{
			this.mana.Remove(spent);
		}
		return spent;
	}

	// ------------------------------------------------------------------
	// MP recharge (0.6.0): spend MP to instantly recharge class
	// features, no rest needed. Costs (documented default):
	//   Lay on Hands pool: 1 MP per 5 pool points (partial OK)
	//   Divine Smite use:  3 MP
	//   Greater Smite use: 5 MP
	//   Signature feature use (Bardic Inspiration / Channel
	//     Divinity / Wild Shape / sorcery point): 3 MP
	// Recharging never exceeds the resource maximum and never
	// spends MP when the resource is already full.
	// ------------------------------------------------------------------

	/** MP cost of one recharge of `kind` (lay = per 5 pool). */
	public static rechargeCost(kind: string): number
	{
		switch (kind)
		{
		case "lay": return 1;
		case "smite": return 3;
		case "greater": return 5;
		case "feature": return 3;
		default: return 0;
		}
	}

	/** Rechargeable resources currently below max, for UI lists. */
	public rechargeOptions(): { kind: string; label: string; cost: number }[]
	{
		const options: { kind: string; label: string; cost: number }[] = [];
		if (this.isPaladin() && this.layOnHandsRemaining() < this.layOnHandsMax())
		{
			const missing = this.layOnHandsMax() - this.layOnHandsRemaining();
			options.push({ kind: "lay", label: "Lay on Hands pool (+"
				+ missing + ")", cost: Math.ceil(missing / 5) });
		}
		if (this.smiteMax() > 0 && this.smiteRemaining() < this.smiteMax())
		{
			options.push({ kind: "smite", label: "Divine Smite use",
				cost: Character.rechargeCost("smite") });
		}
		if (this.greaterSmiteMax() > 0
			&& this.greaterSmiteRemaining() < this.greaterSmiteMax())
		{
			options.push({ kind: "greater", label: "Greater Smite use",
				cost: Character.rechargeCost("greater") });
		}
		if (this.featureUsesMax() > 0
			&& this.featureUsesRemaining() < this.featureUsesMax())
		{
			const label = this.className() === "Bard" ? "Bardic Inspiration use"
				: this.className() === "Cleric" ? "Channel Divinity use"
				: this.className() === "Druid" ? "Wild Shape use"
				: this.className() === "Sorcerer" ? "Sorcery point"
				: "Feature use";
			options.push({ kind: "feature", label,
				cost: Character.rechargeCost("feature") });
		}
		return options;
	}

	/**
	 * Instantly recharge one class feature with MP. Returns a
	 * player-facing result; ok=false spends nothing.
	 */
	public rechargeWithMana(kind: string):
		{ ok: boolean; mpSpent: number; message: string }
	{
		const fail = (message: string) => ({ ok: false, mpSpent: 0, message });
		if (kind === "lay")
		{
			if (!this.isPaladin())
			{
				return fail("Only paladins have a Lay on Hands pool.");
			}
			const missing = this.layOnHandsMax() - this.layOnHandsRemaining();
			if (missing <= 0)
			{
				return fail("Your Lay on Hands pool is already full ("
					+ this.layOnHandsMax() + ").");
			}
			const mp = Math.min(this.mana.current, Math.ceil(missing / 5));
			if (mp <= 0)
			{
				return fail("No MP to pour into the pool.");
			}
			this.mana.Remove(mp);
			const restored = Math.min(missing, mp * 5);
			this.layOnHandsPool = this.layOnHandsRemaining() + restored;
			return { ok: true, mpSpent: mp, message: "You pour " + mp
				+ " MP into your hands; the pool refills by " + restored
				+ " (" + this.layOnHandsRemaining() + "/"
				+ this.layOnHandsMax() + ")." };
		}
		const cost = Character.rechargeCost(kind);
		if (cost <= 0)
		{
			return fail("Recharge what? (recharge lay on hands / smite / "
				+ "greater smite / feature)");
		}
		if (kind === "smite" && (this.smiteMax() <= 0
			|| this.smiteRemaining() >= this.smiteMax()))
		{
			return fail(this.smiteMax() <= 0
				? "You have no Divine Smite uses to recharge."
				: "Your Divine Smite uses are already full.");
		}
		if (kind === "greater" && (this.greaterSmiteMax() <= 0
			|| this.greaterSmiteRemaining() >= this.greaterSmiteMax()))
		{
			return fail(this.greaterSmiteMax() <= 0
				? "You have no Greater Smite uses to recharge."
				: "Your Greater Smite uses are already full.");
		}
		if (kind === "feature" && (this.featureUsesMax() <= 0
			|| this.featureUsesRemaining() >= this.featureUsesMax()))
		{
			return fail(this.featureUsesMax() <= 0
				? "Your class has no rechargeable feature uses."
				: "Your feature uses are already full.");
		}
		if (this.mana.current < cost)
		{
			return fail("That recharge costs " + cost + " MP; you have "
				+ this.mana.current + ".");
		}
		this.mana.Remove(cost);
		if (kind === "smite")
		{
			this.smiteUses = this.smiteRemaining() + 1;
		} else if (kind === "greater")
		{
			this.greaterSmiteUses = this.greaterSmiteRemaining() + 1;
		} else
		{
			this.featureUses = this.featureUsesRemaining() + 1;
		}
		const label = kind === "smite" ? "Divine Smite"
			: kind === "greater" ? "Greater Smite" : "your feature";
		return { ok: true, mpSpent: cost, message: "You spend " + cost
			+ " MP and " + label + " recharges instantly." };
	}

	/**
	 * Darkvision trait (dwarf/elf/gnome/half-elf/half-orc/tiefling):
	 * dark dungeon rooms read as dim shapes/outlines instead of
	 * pitch black. Search/loot detail still needs real light.
	 */
	public hasDarkvision(): boolean
	{
		return this.race != null && this.race.traits.some(
			trait => trait.name.toLowerCase() === "darkvision");
	}

	/** Carrying capacity in pounds: Strength x 15 (5e). No other
	 * encumbrance penalties -- no slowdown, ever; pickup/buy past
	 * the cap is simply refused. */
	public carryCapacityPounds(): number
	{
		return Math.max(0, this.stats.core.strength) * 15;
	}

	/** Current carried weight (pack + worn + coins), pounds. */
	public carriedWeightPounds(): number
	{
		return this.inventory.totalWeightPounds();
	}

	/** True when adding `extraPounds` stays within capacity. A
	 * character already over the cap (old save, auto-loot) can
	 * still shed weight; they just cannot add more. */
	public canCarry(extraPounds: number): boolean
	{
		return this.carriedWeightPounds() + extraPounds
			<= this.carryCapacityPounds() + 1e-9;
	}

	/** Clear refusal for a pickup/buy past capacity, or null when
	 * it fits. `what` is the item's display name. */
	public carryRefusal(what: string, extraPounds: number): string | null
	{
		if (this.canCarry(extraPounds))
		{
			return null;
		}
		const fmt = (lb: number): string =>
			String(Math.round(lb * 10) / 10);
		return "Too heavy: the " + what + " (" + fmt(extraPounds)
			+ " lb) would put you at "
			+ fmt(this.carriedWeightPounds() + extraPounds)
			+ " lb, past your " + fmt(this.carryCapacityPounds())
			+ " lb limit (Strength x 15). Drop or sell something first.";
	}

	/** True when the revive item (Second-Chance Charm) is in the pack. */
	public carriesRevive(): boolean
	{
		return Gear.carriesRevive(this.inventory.items);
	}

	/**
	 * Death check (0.6.0): at 0 HP the character is dead unless a
	 * carried Second-Chance Charm breaks instead -- consumed here, HP
	 * restored to 25% of max (at least 1). Returns true when the
	 * revive fired and play continues. Every death path (combat,
	 * poison, fountain, statue) routes through this, so 0 HP
	 * always ends the character when no charm is carried.
	 */
	public tryRevive(): boolean
	{
		if (this.health.current >= 1)
		{
			return false;
		}
		const index = this.inventory.items.findIndex(
			(item) => Gear.isRevive(item));
		if (index < 0)
		{
			return false;
		}
		this.inventory.items.splice(index, 1);
		this.health.current = Math.max(1,
			Math.ceil(this.health.max / 4));
		this.poisoned = false;
		return true;
	}

	/**
	 * Wizard Arcane Recovery: once per long rest, recover spent slots
	 * whose levels total up to half your level (rounded up), lowest
	 * first. Returns slots recovered, or -1 if unavailable.
	 */
	public arcaneRecovery(): number
	{
		if (this.className() !== "Wizard" || this.arcaneRecoveryUsed)
		{
			return -1;
		}
		let budget = Math.trunc((this.level + 1) / 2);
		let recovered = 0;
		for (let spellLevel = 1; spellLevel <= 3 && budget > 0; spellLevel++)
		{
			while (budget >= spellLevel
				&& this.slotsRemaining(spellLevel) < this.spellSlotsMax()[spellLevel - 1])
			{
				this.spellSlotsRemaining[spellLevel - 1] = this.slotsRemaining(spellLevel) + 1;
				budget -= spellLevel;
				recovered++;
			}
		}
		if (recovered > 0)
		{
			this.arcaneRecoveryUsed = true;
		}
		return recovered;
	}

	public castingMod(): number
	{
		const ability = Spells.castingAbility(this.className());
		if (ability == null)
		{
			return 0;
		}
		switch (ability)
		{
		case "Intelligence": return this.stats.core.GetIntelligenceMod();
		case "Wisdom": return this.stats.core.GetWisdomMod();
		default: return this.stats.core.GetCharismaMod();
		}
	}

	public spellAttackBonus(): number
	{
		return this.CalculateProficiency() + this.castingMod();
	}

	public spellSaveDc(): number
	{
		return 8 + this.CalculateProficiency() + this.castingMod();
	}

	/** Signature feature uses maximum by class/level. */
	public featureUsesMax(): number
	{
		switch (this.className())
		{
		case "Bard": return Math.max(1, this.stats.core.GetCharismaMod());
		case "Cleric": return this.level >= 6 ? 2 : 1;
		case "Druid": return 2;
		case "Sorcerer": return Math.max(1, this.level);
		default: return 0;
		}
	}

	public featureUsesRemaining(): number
	{
		const max = this.featureUsesMax();
		return this.featureUses < 0 ? max : Math.min(this.featureUses, max);
	}

	public spendFeatureUse(): boolean
	{
		if (this.featureUsesRemaining() <= 0)
		{
			return false;
		}
		this.featureUses = this.featureUsesRemaining() - 1;
		return true;
	}

	/** Long rest (inn room): slots, paladin resources, features. NOT HP. */
	public longRest(): void
	{
		this.spellSlotsRemaining = [-1, -1, -1];
		this.featureUses = -1;
		this.arcaneRecoveryUsed = false;
		this.mageArmor = false;
		this.poisoned = false; // a long rest sweats the poison out
		this.restorePaladinResources();
		this.mana.Restore(this.mana.max);
	}

	/** Short rest (descend stairs): Warlock pact slots only. */
	public shortRest(): void
	{
		if (this.className() === "Warlock")
		{
			this.spellSlotsRemaining = [-1, -1, -1];
		}
	}

	public spellText(): string
	{
		if (!this.isCaster())
		{
			return "";
		}
		let text = "Spells known: "
			+ (this.knownSpells.length === 0 ? "none (visit Ali)" : this.knownSpells.join(", "));
		const max = this.spellSlotsMax();
		text += "\nSpell slots:";
		for (let i = 0; i < 3; i++)
		{
			if (max[i] > 0)
			{
				text += " L" + (i + 1) + " " + this.slotsRemaining(i + 1)
					+ "/" + max[i];
			}
		}
		if (this.featureUsesMax() > 0)
		{
			text += "\nFeature uses: " + this.featureUsesRemaining() + "/"
				+ this.featureUsesMax();
		}
		return text;
	}

	/** Async: level-up printing goes through Typewriter. */
	public async GainEXP(xp: number): Promise<void>
	{
		this.experience += xp;
		if (this.experience >= this.CalculateExperience())
		{
			await this.LevelUp();
		}
	}

	/** Total XP at which the next level is gained. */
	public experienceForNextLevel(): number
	{
		const scale = 150;
		return Math.trunc(scale * Math.pow(this.level + 1, 2.0) - scale * (this.level + 1));
	}

	private CalculateExperience(): number
	{
		return this.experienceForNextLevel();
	}

	/** Async: prints through Typewriter. */
	public async LevelUp(): Promise<void>
	{
		const slotsBefore = this.spellSlotsMax();
		this.level++;
		// Slots gained by leveling arrive charged: a materialized
		// remainder grows by the new capacity (a full -1 stays
		// full), so a fresh slot is usable without an inn rest.
		const slotsAfter = this.spellSlotsMax();
		for (let i = 0; i < 3; i++)
		{
			if (this.spellSlotsRemaining[i] >= 0
				&& slotsAfter[i] > slotsBefore[i])
			{
				this.spellSlotsRemaining[i] += slotsAfter[i] - slotsBefore[i];
			}
		}
		const increase = await playerRoll(null, "Level-up hit die", this.character_class!.getHitDice());
		this.health.max += increase;
		this.health.Restore(increase);
		await Typewriter.Type(this.name + " has leveled up!", Style.XP);
		await Typewriter.Type(this.name + " is now level " + this.level, Style.XP);
	}

	public CalculateProficiency(): number
	{
		return Math.floor(2.0 + 0.25 * (this.level - 2));
	}

	public CalculateBaseAC(): void
	{
		this.recalculateAC();
	}

	public ChooseClass(className: string): void
	{
		for (const cls of Classes.CLASSES)
		{
			if (cls.getName().toLowerCase() === className.toLowerCase())
			{
				this.character_class = cls;
				return;
			}
		}

		this.character_class = Classes.CLASSES[Rng.nextInt(Classes.CLASSES.length)];
	}

	public ChooseName(name: string): void
	{
		if (name.length < 1)
		{
			const randomMaleNames = ["Alexandre", "Rey", "Kyle", "Normas", "Gunter", "Guy", "Conrad",
				"Gilbert", "Chad", "Jean"];
			const randomFemaleNames = ["Heather", "Oriel", "Katherine", "Juliana", "Eloise", "Eleanor",
				"Griella", "Emma", "Eva", "Elizabeth"];
			if (this.gender.toLowerCase() === "male")
			{
				this.name = randomMaleNames[Rng.nextInt(randomMaleNames.length)];
			} else if (this.gender.toLowerCase() === "female")
			{
				this.name = randomFemaleNames[Rng.nextInt(randomFemaleNames.length)];
			} else
			{
				const ran = Rng.nextInt(100) + 1;
				if (ran > 51)
				{
					this.name = randomMaleNames[Rng.nextInt(randomMaleNames.length)];
				} else
				{
					this.name = randomFemaleNames[Rng.nextInt(randomFemaleNames.length)];
				}
			}
		} else
		{
			this.name = name;
		}
	}

	/**
	 * Gender from creation: female, male, and non-binary are
	 * first-class options (the creation buttons list all three);
	 * blank rolls random, and any other typed word is kept as-is.
	 */
	public ChooseGender(name: string): void
	{
		const wanted = (name ?? "").trim().toLowerCase();
		if (wanted === "")
		{
			const number = Rng.nextInt(100) + 1;
			this.gender = number < 51 ? "Female" : "Male";
		} else if (wanted === "1" || wanted === "f" || wanted === "female"
				|| wanted === "woman" || wanted === "girl")
		{
			this.gender = "Female";
		} else if (wanted === "2" || wanted === "m" || wanted === "male"
				|| wanted === "man" || wanted === "boy")
		{
			this.gender = "Male";
		} else if (wanted === "3" || wanted === "nb" || wanted === "enby"
				|| wanted === "non-binary" || wanted === "nonbinary"
				|| wanted === "non binary")
		{
			this.gender = "Non-Binary";
		} else
		{
			this.gender = name.trim();
		}
	}

	public ChooseRace(name: string): void
	{
		for (const race of Races.RACES)
		{
			const halfElfAlias = name.toLowerCase() === "half elf"
				&& race.name.toLowerCase() === "half-elf";
			const halfOrcAlias = name.toLowerCase() === "half orc"
				&& race.name.toLowerCase() === "half-orc";
			if (halfElfAlias || halfOrcAlias || race.name.toLowerCase() === name.toLowerCase())
			{
				this.race = race.copy();
				Races.GeneratePhysicalProperties(this.race);
				return;
			}
		}

		this.GenerateRandomRace();
	}

	public AddRacialStats(race: Race | null): void
	{
		// Racial bonuses apply after ability scores are chosen/rolled.
		// (This used to identity-compare against the Races table, which
		// never matched the copy ChooseRace stores, so bonuses silently
		// did nothing; customizable creation is the change that fixes it.)
		const raceName = race == null || race.name == null ? "" : race.name.toLowerCase();
		if (raceName === "dragonborn")
		{
			this.AddBonusStats("strength", 2);
			this.AddBonusStats("charisma", 1);
		}

		if (raceName === "dwarf")
		{
			this.AddBonusStats("constitution", 2);
		}

		if (raceName === "elf" || raceName === "halfling")
		{
			this.AddBonusStats("dexterity", 2);
		}

		if (raceName === "gnome")
		{
			this.AddBonusStats("intelligence", 2);
		}

		if (raceName === "half-orc" || raceName === "half orc")
		{
			this.AddBonusStats("strength", 2);
			this.AddBonusStats("constitution", 1);
		}

		if (raceName === "human")
		{
			this.AddBonusStats("strength", 1);
			this.AddBonusStats("dexterity", 1);
			this.AddBonusStats("constitution", 1);
			this.AddBonusStats("intelligence", 1);
			this.AddBonusStats("wisdom", 1);
			this.AddBonusStats("charisma", 1);
		}

		if (raceName === "half-elf" || raceName === "half elf")
		{
			// 5e Half-Elf: +2 Charisma here; the two chosen +1s
			// (never Charisma, never the same score twice) are
			// picked in creation and applied via AddBonusStats.
			this.AddBonusStats("charisma", 2);
		}

		if (raceName === "tiefling")
		{
			this.AddBonusStats("charisma", 2);
			this.AddBonusStats("intelligence", 1);
		}
	}

	public AddLanguage(name: string): void
	{
		for (const language of Languages.LANGUAGES)
		{
			for (const known of this.race!.languages)
			{
				if (known.toLowerCase() === name.toLowerCase())
				{
					this.GenerateRandomLanguage();
					return;
				}
			}
			if (language.toLowerCase() === name.toLowerCase())
			{
				this.race!.languages.push(language);
				return;
			}
		}

		this.GenerateRandomLanguage();
	}

	public AddBonusStats(names: string, amount = 1): void
	{
		// Distinct scores only: "dexterity dexterity" is one
		// +1, never a stacked +2 from a repeated choice.
		for (const stat of new Set(names.toLowerCase().split(/\s+/)))
		{
			switch (stat)
			{
			case "constitution":
				this.stats.core.constitution += amount;
				break;
			case "wisdom":
				this.stats.core.wisdom += amount;
				break;
			case "intelligence":
				this.stats.core.intelligence += amount;
				break;
			case "charisma":
				this.stats.core.charisma += amount;
				break;
			case "strength":
				this.stats.core.strength += amount;
				break;
			case "dexterity":
				this.stats.core.dexterity += amount;
				break;
			default:
				break;
			}
		}
	}

	public setGod(name: string): void
	{
		for (const god of Gods.GODS)
		{
			if (god.name.toLowerCase() === name.toLowerCase())
			{
				this.character_class!.setGod(god);
				return;
			}
		}

		this.GenerateRandomGod();
	}

	public setAlignment(name: string): void
	{
		for (const alignment of Alignments.ALIGNMENTS)
		{
			if (alignment.name.toLowerCase() === name.toLowerCase())
			{
				this.character_class!.setAlignment(alignment);
				return;
			}
		}

		this.GenerateRandomAlignment();
	}

	private GenerateRandomGod(): void
	{
		if (this.character_class!.getName().toLowerCase() === "paladin")
		{
			const number = Rng.nextInt(100) + 1;
			if (number >= 50)
			{
				this.character_class!.setGod(Gods.PELOR);
			} else
			{
				this.character_class!.setGod(Gods.WEE_JAS);
			}
		} else
		{
			this.character_class!.setGod(Gods.GODS[Rng.nextInt(Gods.GODS.length)]);
		}
	}

	private GenerateRandomAlignment(): void
	{
		if (this.character_class!.getName().toLowerCase() === "paladin")
		{
			this.character_class!.setAlignment(Alignments.LAWFUL_GOOD);
		} else
		{
			this.character_class!
				.setAlignment(Alignments.ALIGNMENTS[Rng.nextInt(Alignments.ALIGNMENTS.length)]);
		}
	}

	private GenerateRandomRace(): void
	{
		this.race = Races.RACES[Rng.nextInt(Races.RACES.length)].copy();
		Races.GeneratePhysicalProperties(this.race);
	}

	public GenerateRandomLanguage(): void
	{
		let language = Languages.LANGUAGES[Rng.nextInt(Languages.LANGUAGES.length)];
		// Bug fix: this compared strings with ==, so it could hand out a
		// language the character already knew.
		while (this.race!.languages.includes(language))
		{
			language = Languages.LANGUAGES[Rng.nextInt(Languages.LANGUAGES.length)];
		}
		this.race!.languages.push(language);
	}

	/** Sets chosen ability scores, then vitality/AC. Racial bonuses are
	 * applied by the caller afterwards so creation can show both steps. */
	public applyAssignedStats(scores: Map<string, number>): void
	{
		this.level = 1;
		this.experience = 0;
		this.stats.core.strength = scores.get("strength") ?? 10;
		this.stats.core.dexterity = scores.get("dexterity") ?? 10;
		this.stats.core.constitution = scores.get("constitution") ?? 10;
		this.stats.core.intelligence = scores.get("intelligence") ?? 10;
		this.stats.core.wisdom = scores.get("wisdom") ?? 10;
		this.stats.core.charisma = scores.get("charisma") ?? 10;
		this.GenerateVitality();
		this.CalculateBaseAC();
	}

	public refreshAfterRacialBonuses(): void
	{
		this.GenerateVitality();
		this.CalculateBaseAC();
	}

	public GenerateStats(): void
	{
		this.level = 1;
		this.experience = 0;
		this.stats.core.strength = Rng.roll("d20");
		this.stats.core.dexterity = Rng.roll("d20");
		this.stats.core.constitution = Rng.roll("d20");
		this.stats.core.intelligence = Rng.roll("d20");
		this.stats.core.wisdom = Rng.roll("d20");
		this.stats.core.charisma = Rng.roll("d20");
		this.GenerateVitality();
		this.CalculateBaseAC();
	}

	public GenerateVitality(): void
	{
		let value = this.character_class!.getBaseHP() + this.stats.core.GetConstitutionMod();
		this.health.max = value < 1 ? 1 : value;
		this.health.current = this.health.max;
		value = this.character_class!.getBaseMP() + this.stats.core.GetIntelligenceMod();
		this.mana.max = value < 1 ? 1 : value;
		this.mana.current = this.mana.max;
	}

	public toString(): string
	{
		return "\nName: " + this.name + "\n" + "Gender: " + this.gender + "\n" + "Race: "
			+ this.race + "\n"
			+ "Class: " + this.classTitle() + "\n" + "Alignment: "
			+ (this.character_class!.getAlignment() == null ? "unknown"
				: this.character_class!.getAlignment()!.name)
			+ (this.isFallenPaladin()
				? "\nThe oath is broken. Any holy symbol you carry looks tarnished."
				: "")
			+ "\n" + "Age: " + this.race!.age + "\n" + "Height: "
			+ this.race!.getHeight(Settings.measurements) + "\n" + "Weight: "
			+ this.race!.getWeight(Settings.measurements) + "\n" + "\n" + "Languages: ["
			+ this.race!.languages.join(", ") + "]"
			+ "\n" + "HP: " + this.health.current + "\n" + "MP: " + this.mana.current + "\n"
			+ "Level: " + this.level + "\n" + "Experience: " + this.experience + "\n"
			+ Proficiencies.describe(this.className()) + "\n"
			+ (this.paladinResourcesText().length === 0 ? "" : this.paladinResourcesText() + "\n")
			+ (this.spellText().length === 0 ? "" : this.spellText() + "\n")
			+ this.stats;
	}
}
