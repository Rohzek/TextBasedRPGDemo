import { Inventory } from "../character/Inventory.js";
import { Proficiencies } from "../character/classes/Proficiencies.js";
import { Core } from "../character/stats/Core.js";
import { Enemy } from "../enemies/Enemy.js";
import { EAction } from "../enemies/actions/EAction.js";
import type { Armor } from "../items/Armor.js";
import { Items } from "../items/Items.js";
import type { Shield } from "../items/Shield.js";
import type { Weapon } from "../items/Weapon.js";
import { Spells } from "../magic/Spells.js";
import type { JavaRandom } from "../../util/JavaRandom.js";

/**
 * One NPC ruleset for town and dungeon alike (Erika: dungeon NPCs
 * follow the same class, skillset, and hidden rules as town NPCs).
 * Every NPC has a real class from the five player classes, a level,
 * stats, alignment, class-legal gear (rogues/monk: no shield; monk:
 * no armor, unarmored AC), exactly one weapon, and class abilities
 * in combat:
 * - Barbarian: rage at half HP (+2 damage, incoming weapon damage
 *   halved) for the rest of the fight.
 * - Fighter: Second Wind once per fight at half HP (1d10+level).
 * - Monk: unarmored AC 10+Dex+Wis; Flurry of Blows once per fight
 *   (an extra unarmed strike after a landed hit).
 * - Paladin: Lay on Hands pool 5 x level and Divine Smite uses on
 *   the player table (L2:2, L3-4:3, L5+:4 + 2 greater); AI spends at
 *   most one smite and 10 pool per fight, remainders persist. Fallen
 *   paladins (not Lawful Good/Neutral) smite necrotic.
 * - Rogue: sneak attack on first landed hit, dice scale with
 *   level (1d6, 2d6 at 3, 3d6 at 5).
 * Town NPCs are the persistent special case (fixed sheets in
 * TownNpc, town.json); dungeon NPCs are generated per floor and
 * persist in the .run save for that run.
 */
export class NpcSheet
{
	public name = "";
	public race = "";
	public className = "";
	public level = 0;
	public maxHp = 0;
	public xp = 0;
	public weaponName = "";
	public armorNames: string[] = [];
	public shieldName: string | null = null;
	public carriedNames: string[] = [];
	/** STR DEX CON INT WIS CHA */
	public stats: number[] = [0, 0, 0, 0, 0, 0];
	public alignment = "";
	/** Pronouns ("they/them" for Skye); empty when unspecified. */
	public pronouns = "";
	public stealDc = 0;
	public blurb = "";
	/**
	 * Authored level before player-relative scaling (0.5.0); 0 when
	 * this sheet is unscaled. Set only on scaledForPlayer() copies.
	 * Derived, never persisted: town saves keep base-level state and
	 * scaling is recomputed from the current character's level.
	 */
	public baseLevel = 0;

	/** The twelve player classes; dungeon NPCs draw from these. */
	public static readonly CLASSES: string[] = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter",
		"Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];
	/**
	 * NPC-only classes (0.6.0): Merchant is for Lawrence, Holo, and
	 * dungeon merchants. Never added to player Classes.CLASSES, so
	 * character creation, load, and Wickhin retraining cannot pick
	 * it; sheets/opinions/combat treat it as a real class.
	 */
	public static readonly NPC_ONLY_CLASSES: string[] = ["Merchant"];
	private static readonly RACES: string[] =
		["Human", "Half-Elf", "Dwarf", "Elf", "Halfling", "Half-Orc", "Gnome", "Tiefling"];
	private static readonly ALIGNMENTS: string[] =
		["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral",
			"Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil"];
	private static readonly NAMES: string[] =
		["Bram", "Sella", "Tomas", "Ivy", "Corin", "Maren", "Joss", "Alba", "Fenwick", "Odette",
			"Rurik", "Tamsin", "Hollis", "Petra", "Silas", "Wren"];

	/** Seeded dungeon NPC: class uniform over the five, level scales with floor. */
	public static generate(floor: number, random: JavaRandom,
		forcedClass: string | null = null): NpcSheet
	{
		const sheet = new NpcSheet();
		sheet.name = NpcSheet.NAMES[random.nextInt(NpcSheet.NAMES.length)];
		sheet.race = NpcSheet.RACES[random.nextInt(NpcSheet.RACES.length)];
		sheet.className = forcedClass
			?? NpcSheet.CLASSES[random.nextInt(NpcSheet.CLASSES.length)];
		sheet.level = Math.min(8, Math.max(1, floor + random.nextInt(3)));
		sheet.alignment = NpcSheet.ALIGNMENTS[random.nextInt(NpcSheet.ALIGNMENTS.length)];
		// Standard array, primary/secondary by class, rest shuffled.
		const array = [15, 14, 13, 12, 10, 8];
		let primary: number;
		switch (sheet.className)
		{
		case "Rogue": case "Monk": case "Ranger": primary = 1; break;
		case "Wizard": primary = 3; break;
		case "Cleric": case "Druid": primary = 4; break;
		case "Bard": case "Sorcerer": case "Warlock": case "Merchant":
			primary = 5; break; // Merchant: Charisma is the trade.
		default: primary = 0; break;
		}
		let secondary: number;
		switch (sheet.className)
		{
		case "Monk": case "Ranger": secondary = 4; break;
		case "Paladin": secondary = 5; break;
		case "Wizard": case "Sorcerer": case "Warlock": case "Bard": secondary = 1; break;
		case "Merchant": secondary = 3; break; // Merchant: ledgers, margins.
		default: secondary = 2; break;
		}
		const rest = [0, 1, 2, 3, 4, 5];
		rest.splice(rest.indexOf(primary), 1);
		rest.splice(rest.indexOf(secondary), 1);
		sheet.stats[primary] = array[0] + Math.min(2, floor - 1);
		sheet.stats[secondary] = array[1];
		for (let i = 0; i < rest.length; i++)
		{
			sheet.stats[rest[i]] = array[2 + i];
		}
		if (sheet.className === "Monk")
		{
			sheet.stats[1] = Math.max(sheet.stats[1], 15);
			sheet.stats[4] = Math.max(sheet.stats[4], 14);
		}
		const conMod = NpcSheet.mod(sheet.stats[2]);
		const hitDie = NpcSheet.hitDieFor(sheet.className);
		sheet.maxHp = hitDie + conMod + (sheet.level - 1) * (Math.trunc(hitDie / 2) + 1 + conMod);
		sheet.xp = 25 * sheet.level + 10 * floor;
		NpcSheet.gearFor(sheet, floor, random);
		sheet.stealDc = 11 + NpcSheet.mod(sheet.stats[1]) + Math.trunc(sheet.level / 2);
		return sheet;
	}

	public static hitDieFor(className: string): number
	{
		switch (className)
		{
		case "Barbarian": return 12;
		case "Fighter": case "Paladin": case "Ranger": return 10;
		case "Sorcerer": case "Wizard": return 6;
		case "Merchant": return 8;
		default: return 8;
		}
	}

	/**
	 * Player-relative town NPC level (0.5.0). Town regulars are
	 * authored at base 5-6 and stay ahead of the player:
	 *
	 *   effective = clamp(max(base, playerLevel + 3), base, 20)
	 *
	 * Player 1-2: base level (5-6), as always. Player 5 -> NPC 8,
	 * player 6 -> NPC 9, player 10 -> NPC 13. Cap 20: a player who
	 * grinds past 17 eventually closes the gap, which is earned.
	 * Sheets authored below level 5 (Lamp, Bard 2) do not scale --
	 * he is a shameful errand for a mid-level character by design,
	 * and scaling him to 8 would break the character. Dungeon NPCs
	 * scale by floor at generation and are not passed through here.
	 */
	public static effectiveLevel(baseLevel: number, playerLevel: number): number
	{
		if (baseLevel < 5)
		{
			return baseLevel;
		}
		return Math.min(20, Math.max(baseLevel,
			Math.max(1, Math.trunc(playerLevel)) + 3));
	}

	/**
	 * A copy of this sheet scaled to stay ahead of a player of the
	 * given level (see effectiveLevel). The authored sheet is never
	 * mutated, and nothing here is persisted: callers derive the
	 * scaled sheet whenever they show/fight the NPC, so a fresh
	 * level-1 character meets base-level NPCs again in the same
	 * town. Scaling per level gained:
	 * - HP: +(hit-die average + Con mod) per level, on top of the
	 *   authored maxHp (town HP is authored, not formula-derived).
	 * - Ability increases at levels 8/12/16/19 crossed: +2 to the
	 *   class's primary stat (cap 20, overflow to Con).
	 * - Weapon enchantment: +1 at effective 8, +2 at 9, +3 at 13,
	 *   only upward and only if that variant exists in the catalog
	 *   and is class-legal (Skye's scimitar has no +1 variant and
	 *   stays plain -- catalog gap, noted in INTEGRATION-C.md).
	 * - Carried healing potion upgrades at effective 9 / 13.
	 * - Abilities derive from level as usual (sneak dice, smites,
	 *   Lay on Hands pool, Second Wind, spell uses/cantrips).
	 * - XP scales proportionally; steal DC +1 per two levels.
	 */
	public scaledForPlayer(playerLevel: number): NpcSheet
	{
		const sheet = this.copySheet();
		const base = this.baseLevel > 0 ? this.baseLevel : this.level;
		const effective = NpcSheet.effectiveLevel(base, playerLevel);
		sheet.baseLevel = base;
		if (effective <= base)
		{
			sheet.level = base;
			return sheet;
		}
		const delta = effective - base;
		// Ability score increases for thresholds crossed.
		const primary = sheet.primaryStatIndex();
		for (const asi of [8, 12, 16, 19])
		{
			if (base < asi && asi <= effective)
			{
				let points = 2;
				const room = Math.max(0, 20 - sheet.stats[primary]);
				const applied = Math.min(points, room);
				sheet.stats[primary] += applied;
				points -= applied;
				if (points > 0)
				{
					sheet.stats[2] = Math.min(20, sheet.stats[2] + points);
				}
			}
		}
		sheet.level = effective;
		const perLevel = Math.trunc(NpcSheet.hitDieFor(sheet.className) / 2) + 1
			+ NpcSheet.mod(sheet.stats[2]);
		sheet.maxHp = this.maxHp + delta * Math.max(1, perLevel);
		sheet.xp = Math.floor(this.xp * effective / base + 0.5);
		sheet.stealDc = this.stealDc + Math.trunc(delta / 2);
		// Weapon enchantment tier by effective level.
		const target = effective >= 13 ? 3 : effective >= 9 ? 2 : 1;
		const match = /^(.*?)(\+(\d+))?$/.exec(sheet.weaponName);
		if (match !== null)
		{
			const current = match[3] === undefined ? 0 : parseInt(match[3], 10);
			if (target > current)
			{
				const candidate = match[1] + "+" + target;
				const item = Items.byName(candidate);
				if (item !== null && Proficiencies.canEquip(sheet.className, item))
				{
					sheet.weaponName = candidate;
				}
			}
		}
		// Carried potion keeps pace.
		const potion = effective >= 13 ? "Large Potion of Healing"
			: "Potion of Healing";
		sheet.carriedNames = sheet.carriedNames.map(name =>
			name.endsWith("Potion of Healing") ? potion : name);
		return sheet;
	}

	/** Deep-enough copy: every field, arrays cloned. */
	public copySheet(): NpcSheet
	{
		const sheet = new NpcSheet();
		sheet.name = this.name;
		sheet.race = this.race;
		sheet.className = this.className;
		sheet.level = this.level;
		sheet.maxHp = this.maxHp;
		sheet.xp = this.xp;
		sheet.weaponName = this.weaponName;
		sheet.armorNames = [...this.armorNames];
		sheet.shieldName = this.shieldName;
		sheet.carriedNames = [...this.carriedNames];
		sheet.stats = [...this.stats];
		sheet.alignment = this.alignment;
		sheet.pronouns = this.pronouns;
		sheet.stealDc = this.stealDc;
		sheet.blurb = this.blurb;
		sheet.baseLevel = this.baseLevel;
		return sheet;
	}

	/**
	 * Current HP under scaling. Town state persists HP against the
	 * AUTHORED max; derive the scaled current HP from it: full
	 * stays full, wounded keeps the same fraction (rounded up,
	 * at least 1 while alive), dead stays dead. Callers must NOT
	 * write the scaled value back into the save.
	 */
	public scaledCurrentHp(currentHp: number, playerLevel: number): number
	{
		if (currentHp <= 0)
		{
			return 0;
		}
		const scaled = this.scaledForPlayer(playerLevel);
		if (currentHp >= this.maxHp)
		{
			return scaled.maxHp;
		}
		return Math.max(1, Math.ceil(currentHp * scaled.maxHp / this.maxHp));
	}

	/**
	 * A persisted resource remainder (Lay on Hands pool, smites)
	 * under scaling: a full authored pool is a full scaled pool, a
	 * spent one keeps its spent amount. Same no-write-back rule.
	 */
	public static scaleResource(persisted: number, baseMax: number,
		scaledMax: number): number
	{
		if (persisted >= baseMax)
		{
			return scaledMax;
		}
		return Math.max(0, Math.min(persisted, scaledMax));
	}

	/**
	 * Inverse of scaledCurrentHp: convert a scaled combat HP back
	 * to the authored-max HP the town save stores. Coordinators
	 * MUST write this back, never the scaled value, or the NPC
	 * would keep scaled HP against a base max on reload.
	 */
	public unscaledCurrentHp(scaledHp: number, playerLevel: number): number
	{
		if (scaledHp <= 0)
		{
			return 0;
		}
		const scaled = this.scaledForPlayer(playerLevel);
		return Math.max(1, Math.min(this.maxHp,
			Math.ceil(scaledHp * this.maxHp / scaled.maxHp)));
	}

	/** Inverse of scaleResource: spent amount is what persists. */
	public static unscaleResource(scaledRemainder: number, baseMax: number,
		scaledMax: number): number
	{
		const spent = Math.max(0, scaledMax - scaledRemainder);
		return Math.max(0, baseMax - spent);
	}

	/**
	 * One line for town dialogue when this NPC has scaled up, so the
	 * level is visible in conversation, not just the sheet. Empty
	 * when unscaled. Coordinator wires it into TownDialogue.
	 */
	public scalingLine(playerLevel: number): string
	{
		const scaled = this.scaledForPlayer(playerLevel);
		if (scaled.level <= (scaled.baseLevel || scaled.level))
		{
			return "";
		}
		return "You've gotten stronger. So have I -- level " + scaled.level
			+ " now, and I intend to stay ahead of you.";
	}

	/**
	 * The Mayor, ready to wire in as a town NPC (0.5.0). There is no
	 * Mayor in TownNpc/Town yet and Part C does not edit those
	 * files, so this factory is the sheet half; INTEGRATION-C.md
	 * lists the TownNpc/Town/Game wiring. Base level 6, so the
	 * player-relative scaling above applies like the other
	 * regulars. Name is a parameter: Erika names her mayor.
	 */
	public static mayor(name = "The Mayor"): NpcSheet
	{
		const sheet = new NpcSheet();
		sheet.name = name;
		sheet.race = "Human";
		sheet.className = "Bard";
		sheet.level = 6;
		sheet.maxHp = 45;
		sheet.xp = 350;
		sheet.weaponName = "Shortsword+1";
		sheet.armorNames = ["Studded Leather Breastplate",
			"Studded Leather Boots"];
		sheet.carriedNames = ["Potion of Healing"];
		sheet.stats = [12, 13, 14, 15, 14, 17];
		sheet.alignment = "Lawful Neutral";
		sheet.stealDc = 14;
		sheet.blurb = "Runs the town, or at least runs the meetings "
			+ "where the town decides it was already running itself.";
		return sheet;
	}

	/** Index into stats of the class's primary ability. */
	public primaryStatIndex(): number
	{
		switch (this.className)
		{
		case "Rogue": case "Monk": case "Ranger": return 1;
		case "Wizard": return 3;
		case "Cleric": case "Druid": return 4;
		case "Bard": case "Sorcerer": case "Warlock": case "Merchant": return 5;
		default: return 0;
		}
	}

	private static gearFor(sheet: NpcSheet, floor: number, random: JavaRandom): void
	{
		const deep = floor >= 3;
		const mid = floor >= 2;
		switch (sheet.className)
		{
		case "Barbarian":
			sheet.weaponName = deep ? "Greatsword+1" : "Greatsword";
			sheet.armorNames = [
				mid ? "Studded Leather Breastplate" : "Leather Breastplate",
				"Leather Greaves"];
			// Two-handed weapon: no shield, by choice not restriction.
			break;
		case "Fighter":
			sheet.weaponName = deep ? "Longsword+1" : "Longsword";
			sheet.armorNames = [
				deep ? "Iron Breastplate" : mid ? "Studded Leather Breastplate"
					: "Leather Breastplate",
				deep ? "Iron Greaves" : "Leather Greaves"];
			sheet.shieldName = deep ? "Leather Kite Shield" : "Leather Heater Shield";
			break;
		case "Monk":
			sheet.weaponName = random.nextBoolean() ? "Quarterstaff" : "Shortsword";
			if (deep && sheet.weaponName === "Quarterstaff")
			{
				sheet.weaponName = "Quarterstaff+1";
			}
			// No armor, no shield: unarmored defense is the armor.
			break;
		case "Paladin":
			sheet.weaponName = deep ? "Longsword+1" : "Longsword";
			sheet.armorNames = [
				deep ? "Iron Breastplate" : mid ? "Studded Leather Breastplate"
					: "Leather Breastplate",
				deep ? "Iron Greaves" : "Leather Greaves"];
			sheet.shieldName = deep ? "Leather Kite Shield" : "Leather Heater Shield";
			sheet.carriedNames.push("Holy Symbol");
			break;
		case "Bard":
			sheet.weaponName = deep ? "Shortsword+1" : "Shortsword";
			sheet.armorNames = ["Leather Breastplate", "Leather Boots"];
			break;
		case "Cleric":
			sheet.weaponName = deep ? "Mace+1" : "Mace";
			sheet.armorNames = [
				mid ? "Studded Leather Breastplate" : "Leather Breastplate",
				"Leather Greaves"];
			sheet.shieldName = "Leather Heater Shield";
			sheet.carriedNames.push("Holy Symbol");
			break;
		case "Druid":
			sheet.weaponName = "Quarterstaff";
			sheet.armorNames = ["Leather Breastplate", "Leather Greaves"];
			sheet.shieldName = "Wooden Buckler"; // non-metal
			break;
		case "Ranger":
			sheet.weaponName = deep ? "Longsword+1" : "Longsword";
			sheet.armorNames = [
				mid ? "Studded Leather Breastplate" : "Leather Breastplate",
				"Leather Greaves", "Leather Boots"];
			break;
		case "Sorcerer": case "Wizard":
			sheet.weaponName = "Quarterstaff";
			// No armor, no shield.
			sheet.carriedNames.push(sheet.className === "Wizard" ? "Spellbook" : "Arcane Focus");
			break;
		case "Warlock":
			sheet.weaponName = "Dagger";
			sheet.armorNames = ["Leather Breastplate"];
			sheet.carriedNames.push("Arcane Focus");
			break;
		case "Merchant":
			sheet.weaponName = deep ? "Shortsword+1" : "Shortsword";
			sheet.armorNames = [
				mid ? "Studded Leather Breastplate" : "Leather Breastplate",
				"Leather Boots"];
			// No shield: both hands stay free for coin and goods.
			break;
		default: // Rogue: light armor, never a shield.
			sheet.weaponName = deep ? "Shortsword+1" : "Shortsword";
			sheet.armorNames = [
				mid ? "Studded Leather Breastplate" : "Leather Breastplate",
				mid ? "Studded Leather Greaves" : "Leather Greaves",
				"Leather Boots"];
			break;
		}
		sheet.carriedNames.push(mid ? "Small Potion of Healing" : "Lesser Potion of Healing");
	}

	public static mod(stat: number): number
	{
		return Math.floor((stat - 10) / 2);
	}

	public isFallenPaladin(): boolean
	{
		return this.className === "Paladin" && this.alignment !== "Lawful Good"
			&& this.alignment !== "Lawful Neutral";
	}

	public classTitle(): string
	{
		return this.isFallenPaladin() ? "Fallen Paladin (Oathbreaker)" : this.className;
	}

	public weapon(): Weapon
	{
		return Items.byName(this.weaponName) as Weapon;
	}

	public armorPieces(): Armor[]
	{
		const pieces: Armor[] = [];
		for (const name of this.armorNames)
		{
			pieces.push(Items.byName(name) as Armor);
		}
		return pieces;
	}

	public shield(): Shield | null
	{
		return this.shieldName === null ? null : Items.byName(this.shieldName) as Shield;
	}

	public gearNames(): string[]
	{
		const gear: string[] = [];
		gear.push(this.weaponName);
		gear.push(...this.armorNames);
		if (this.shieldName !== null)
		{
			gear.push(this.shieldName);
		}
		gear.push(...this.carriedNames);
		return gear;
	}

	/** Every worn/wielded piece passes the same proficiency gate as players. */
	public gearIsClassLegal(): boolean
	{
		for (const name of this.gearNames())
		{
			const item = Items.byName(name);
			if (item === null || item === undefined || !Proficiencies.canEquip(this.className, item))
			{
				return false;
			}
		}
		return true;
	}

	public proficiency(): number
	{
		return Math.floor(2.0 + 0.25 * (this.level - 2));
	}

	public abilityMod(): number
	{
		switch (this.className)
		{
		case "Rogue": case "Monk": case "Ranger": case "Bard":
		case "Merchant": return NpcSheet.mod(this.stats[1]);
		case "Wizard": return NpcSheet.mod(this.stats[3]);
		case "Cleric": case "Druid": return NpcSheet.mod(this.stats[4]);
		case "Sorcerer": case "Warlock": return NpcSheet.mod(this.stats[5]);
		default: return NpcSheet.mod(this.stats[0]);
		}
	}

	public attackBonus(): number
	{
		return this.proficiency() + this.abilityMod();
	}

	public ac(): number
	{
		if (this.className === "Monk" && this.armorNames.length === 0 && this.shieldName === null)
		{
			return 10 + NpcSheet.mod(this.stats[1]) + NpcSheet.mod(this.stats[4]);
		}
		return 10 + NpcSheet.mod(this.stats[1])
			+ Inventory.armorClassBonusOf(this.armorPieces(), this.shield());
	}

	public layOnHandsMax(): number
	{
		return this.className === "Paladin" ? 5 * this.level : 0;
	}

	public smiteMax(): number
	{
		if (this.className !== "Paladin" || this.level < 2)
		{
			return 0;
		}
		// Identical to pre-0.5.0 at level <= 6; scaled town paladins
		// (level 8-9+) gain the extra slot their level implies.
		return this.level >= 9 ? 5 : this.level >= 5 ? 4
			: this.level >= 3 ? 3 : 2;
	}

	public greaterSmiteMax(): number
	{
		if (this.className !== "Paladin" || this.level < 5)
		{
			return 0;
		}
		return this.level >= 11 ? 3 : 2;
	}

	public sneakDice(): string
	{
		// ceil(level/2)d6, the 5e curve; identical to the old
		// 1d6/2d6/3d6 steps at level <= 6, 4d6 at scaled level 8.
		return Math.max(1, Math.ceil(this.level / 2)) + "d6";
	}

	public abilitiesText(): string
	{
		switch (this.className)
		{
		case "Barbarian":
			return "Rage: at half HP, +2 damage and weapon damage against them is halved.";
		case "Fighter":
			return "Second Wind: once per fight at half HP, heals 1d10+" + this.level + ".";
		case "Monk":
			return "Monk defense (AC 10+Dex+Wis). Flurry of Blows: one extra strike per fight.";
		case "Paladin":
			return "Lay on Hands pool " + this.layOnHandsMax() + "; Divine Smite x" + this.smiteMax()
				+ (this.greaterSmiteMax() > 0 ? " (+" + this.greaterSmiteMax() + " greater)" : "")
				+ (this.level < 2 ? " (smite from level 2)" : "")
				+ (this.isFallenPaladin() ? ", necrotic -- the oath is broken." : ", radiant.");
		case "Bard":
			return "Spellcasting (Cha) + Vicious Mockery; inspiration-flavored taunts.";
		case "Cleric":
			return "Spellcasting (Wis); Sacred Flame, Cure Wounds, Channel Divinity.";
		case "Druid":
			return "Spellcasting (Wis); Produce Flame, Cure Wounds, Wild Shape flavor.";
		case "Ranger":
			return "Half-caster (Wis) from level 2; Hunter's Mark, tracking.";
		case "Sorcerer":
			return "Spellcasting (Cha); Fire Bolt, sorcery points.";
		case "Warlock":
			return "Pact magic (Cha); Eldritch Blast, Hex.";
		case "Wizard":
			return "Spellcasting (Int); Fire Bolt, Magic Missile, spellbook.";
		case "Merchant":
			return "Merchant (NPC-only): appraises at a glance, haggles by "
				+ "instinct, and fights only to keep the stock. No spells, "
				+ "no smites -- just a shortsword and strong opinions on price.";
		default:
			return "Sneak attack: first landed hit each fight deals +" + this.sneakDice() + ".";
		}
	}

	public sheet(currentHp: number, opinion: number): string
	{
		const labels = ["STR", "DEX", "CON", "INT", "WIS", "CHA"];
		let sheet = "";
		sheet += this.name + " -- level " + this.level + " " + this.race + " "
			+ this.classTitle() + ", " + this.alignment + "\n";
		sheet += "HP " + currentHp + "/" + this.maxHp + "  AC " + this.ac()
			+ "  Attack +" + this.attackBonus() + "  Damage "
			+ this.weapon().damage + (this.abilityMod() >= 0 ? "+" : "") + this.abilityMod()
			+ "\n";
		for (let i = 0; i < labels.length; i++)
		{
			if (i > 0)
			{
				sheet += "  ";
			}
			sheet += labels[i] + " " + this.stats[i];
		}
		sheet += "\nWearing: " + this.gearNames().join(", ");
		sheet += "\n" + Proficiencies.describe(this.className);
		sheet += "\n" + this.abilitiesText();
		if (this.pronouns !== "") {
			sheet += "\nPronouns: " + this.pronouns;
		}
		if (this.baseLevel > 0 && this.level > this.baseLevel)
		{
			sheet += "\n(Keeping ahead of you: authored level "
				+ this.baseLevel + ", scaled to " + this.level + ".)";
		}
		sheet += "\nOpinion of you: " + NpcSheet.opinionLabel(opinion);
		if (this.blurb.trim() !== "")
		{
			sheet += "\n" + this.blurb;
		}
		return sheet;
	}

	public static opinionLabel(opinion: number): string
	{
		if (opinion >= 30)
		{
			return "grateful (" + opinion + ")";
		}
		if (opinion >= 10)
		{
			return "warm (" + opinion + ")";
		}
		if (opinion > -10)
		{
			return "neutral (" + opinion + ")";
		}
		if (opinion > -30)
		{
			return "cold (" + opinion + ")";
		}
		return "hostile (" + opinion + ")";
	}

	/**
	 * Combat opponent from this sheet. Fixed loot: death is handled by
	 * the caller putting gear/purse into the room/tile loot pool, so
	 * defusing or fleeing duplicates nothing.
	 */
	public toEnemy(currentHp: number, layPool: number, smites: number, greaterSmites: number,
		secondWindUsed: boolean): Enemy
	{
		const weapon = this.weapon();
		const action = new EAction(weapon.name, weapon.damage,
			EAction.ActionType.MELEE_WEAPON_ATTACK, weapon.type, 5, 1);
		const enemy = new Enemy(this.name, Enemy.EnemyType.HUMANOID,
			null as never, "1d1", this.ac(),
			this.xp,
			new Core(this.stats[0], this.stats[1], this.stats[2], this.stats[3], this.stats[4],
				this.stats[5]), 30,
			new Inventory(), [action]);
		enemy.hp = Math.max(1, currentHp);
		enemy.maxHp = this.maxHp;
		enemy.attackBonus = this.attackBonus();
		enemy.damageBonus = this.abilityMod();
		enemy.fixedLoot = true;
		enemy.npcClass = this.className;
		switch (this.className)
		{
		case "Rogue":
			enemy.sneakAttackDice = this.sneakDice();
			break;
		case "Paladin":
			enemy.smiteDice = "2d8";
			enemy.smitesLeft = smites;
			enemy.greaterSmitesLeft = greaterSmites;
			enemy.smiteNecrotic = this.isFallenPaladin();
			enemy.layOnHandsPool = layPool;
			break;
		case "Barbarian":
			enemy.canRage = true;
			break;
		case "Fighter":
			enemy.secondWindDice = "1d10+" + this.level;
			enemy.secondWindUsed = secondWindUsed;
			break;
		case "Monk":
			enemy.canFlurry = true;
			break;
		case "Bard": case "Cleric": case "Druid": case "Ranger":
		case "Sorcerer": case "Warlock": case "Wizard":
		{
			const known = Spells.startingKnown(this.className);
			enemy.knownSpells = [...known];
			enemy.spellAttackBonus = this.proficiency() + this.abilityMod();
			enemy.spellUses = this.level >= 11 ? 5 : this.level >= 7 ? 4
				: this.level >= 3 ? 3 : 2;
			for (const spellName of known)
			{
				const spell = Spells.byName(spellName);
				if (spell !== null && spell.level() === 0
					&& spell.kind() === Spells.Kind.DAMAGE)
				{
					enemy.cantripName = spell.name();
					// Cantrip dice grow at 11/17 (the 5e steps past
					// the ones base-level NPCs already had; Eldritch
					// Blast keeps its level-5 second beam).
					let dice = spell.dice();
					const parsed = /^(\d+)d(\d+)(.*)$/.exec(dice);
					if (parsed !== null)
					{
						let count = parseInt(parsed[1], 10)
							+ (this.level >= 11 ? 1 : 0)
							+ (this.level >= 17 ? 1 : 0);
						if (spell.name() === "Eldritch Blast" && this.level >= 5)
						{
							count = Math.max(count, 2);
						}
						dice = count + "d" + parsed[2] + parsed[3];
					}
					enemy.cantripDice = dice;
				}
				if (spell !== null && spell.kind() === Spells.Kind.HEAL)
				{
					enemy.healSpellDice = spell.dice();
				}
			}
			break;
		}
		case "Merchant":
			break; // No class combat trick; the stock is the point.
		default:
			break;
		}
		return enemy;
	}
}
