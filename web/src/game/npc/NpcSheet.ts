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

	public static readonly CLASSES: string[] = ["Barbarian", "Bard", "Cleric", "Druid", "Fighter",
		"Monk", "Paladin", "Ranger", "Rogue", "Sorcerer", "Warlock", "Wizard"];
	private static readonly RACES: string[] =
		["Human", "Half-Elf", "Dwarf", "Elf", "Halfling", "Half-Orc", "Gnome", "Tiefling"];
	private static readonly ALIGNMENTS: string[] =
		["Lawful Good", "Neutral Good", "Chaotic Good", "Lawful Neutral", "True Neutral",
			"Chaotic Neutral", "Lawful Evil", "Neutral Evil", "Chaotic Evil"];
	private static readonly NAMES: string[] =
		["Bram", "Sella", "Tomas", "Ivy", "Corin", "Maren", "Joss", "Alba", "Fenwick", "Odette",
			"Rurik", "Tamsin", "Hollis", "Petra", "Silas", "Wren"];

	/** Seeded dungeon NPC: class uniform over the five, level scales with floor. */
	public static generate(floor: number, random: JavaRandom): NpcSheet
	{
		const sheet = new NpcSheet();
		sheet.name = NpcSheet.NAMES[random.nextInt(NpcSheet.NAMES.length)];
		sheet.race = NpcSheet.RACES[random.nextInt(NpcSheet.RACES.length)];
		sheet.className = NpcSheet.CLASSES[random.nextInt(NpcSheet.CLASSES.length)];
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
		case "Bard": case "Sorcerer": case "Warlock": primary = 5; break;
		default: primary = 0; break;
		}
		let secondary: number;
		switch (sheet.className)
		{
		case "Monk": case "Ranger": secondary = 4; break;
		case "Paladin": secondary = 5; break;
		case "Wizard": case "Sorcerer": case "Warlock": case "Bard": secondary = 1; break;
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
		let hitDie: number;
		switch (sheet.className)
		{
		case "Barbarian": hitDie = 12; break;
		case "Fighter": case "Paladin": case "Ranger": hitDie = 10; break;
		case "Sorcerer": case "Wizard": hitDie = 6; break;
		default: hitDie = 8; break;
		}
		sheet.maxHp = hitDie + conMod + (sheet.level - 1) * (Math.trunc(hitDie / 2) + 1 + conMod);
		sheet.xp = 25 * sheet.level + 10 * floor;
		NpcSheet.gearFor(sheet, floor, random);
		sheet.stealDc = 11 + NpcSheet.mod(sheet.stats[1]) + Math.trunc(sheet.level / 2);
		return sheet;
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
		case "Rogue": case "Monk": case "Ranger": case "Bard": return NpcSheet.mod(this.stats[1]);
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
		return this.level >= 5 ? 4 : this.level >= 3 ? 3 : 2;
	}

	public greaterSmiteMax(): number
	{
		return this.className === "Paladin" && this.level >= 5 ? 2 : 0;
	}

	public sneakDice(): string
	{
		return this.level >= 5 ? "3d6" : this.level >= 3 ? "2d6" : "1d6";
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
			enemy.spellUses = this.level >= 3 ? 3 : 2;
			for (const spellName of known)
			{
				const spell = Spells.byName(spellName);
				if (spell !== null && spell.level() === 0
					&& spell.kind() === Spells.Kind.DAMAGE)
				{
					enemy.cantripName = spell.name();
					enemy.cantripDice = spell.name() === "Eldritch Blast" && this.level >= 5
						? "2d10" : spell.dice();
				}
				if (spell !== null && spell.kind() === Spells.Kind.HEAL)
				{
					enemy.healSpellDice = spell.dice();
				}
			}
			break;
		}
		default:
			break;
		}
		return enemy;
	}
}
