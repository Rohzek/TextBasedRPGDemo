import { Item } from "./Item.js";
import { Items } from "./Items.js";
import { Weapon } from "./Weapon.js";

/**
 * Ali's elemental weapon enchants (0.6.0). An enchantment is
 * name-encoded ("Flaming Longsword+2") so every name-only store
 * (character/run/town/loot/inn/home/Skye/market) preserves it
 * with no save-format change; the catalog generates every form
 * (see Items). Enchanting works regardless of +N tier, and
 * re-enchanting replaces the element. Ben can still refine an
 * enchanted weapon because the +N suffix stays at the end.
 */
export class Enchantments
{
	/** Element word -> enchantment, damage type, flavor noun. */
	static readonly ELEMENTS: { word: string; enchantment: Weapon.Enchantment;
		damageType: string; noun: string }[] = [
		{ word: "Flaming", enchantment: Weapon.Enchantment.FLAMING,
			damageType: "fire", noun: "flame" },
		{ word: "Frost", enchantment: Weapon.Enchantment.FROST,
			damageType: "cold", noun: "frost" },
		{ word: "Storm", enchantment: Weapon.Enchantment.STORM,
			damageType: "lightning", noun: "lightning" },
		{ word: "Acid", enchantment: Weapon.Enchantment.ACID,
			damageType: "acid", noun: "acid" },
	];

	/** Extra damage dice an enchanted weapon adds on a hit. */
	static readonly DAMAGE_DICE = "1d6";

	/** Resolve a typed element ("fire", "flaming", "ice"...) or null. */
	static elementFor(text: string): typeof Enchantments.ELEMENTS[number] | null
	{
		const wanted = text.trim().toLowerCase();
		const aliases: Record<string, string> = {
			fire: "Flaming", flame: "Flaming", flaming: "Flaming",
			cold: "Frost", ice: "Frost", frost: "Frost", freezing: "Frost",
			lightning: "Storm", storm: "Storm", thunder: "Storm",
			shock: "Storm", electric: "Storm",
			acid: "Acid", corrosive: "Acid",
		};
		const word = aliases[wanted];
		if (word === undefined)
		{
			return null;
		}
		return Enchantments.ELEMENTS.find((e) => e.word === word) ?? null;
	}

	/** The element a weapon already carries, or null. */
	static of(item: Item): typeof Enchantments.ELEMENTS[number] | null
	{
		if (!(item instanceof Weapon))
		{
			return null;
		}
		return Enchantments.ELEMENTS.find(
			(e) => e.enchantment === item.enchantment) ?? null;
	}

	/** Name with any element prefix stripped ("Flaming X+2" -> "X+2"). */
	static unenchantedName(name: string): string
	{
		for (const element of Enchantments.ELEMENTS)
		{
			if (name.toLowerCase().startsWith(element.word.toLowerCase() + " "))
			{
				return name.substring(element.word.length + 1);
			}
		}
		return name;
	}

	/** Catalog name after enchanting `item` with `element`. */
	static enchantedName(item: Item,
		element: typeof Enchantments.ELEMENTS[number]): string
	{
		return element.word + " " + Enchantments.unenchantedName(item.name);
	}

	/** The enchanted catalog item, or null if not a real weapon. */
	static enchanted(item: Item,
		element: typeof Enchantments.ELEMENTS[number]): Weapon | null
	{
		if (!(item instanceof Weapon) || item.damage === "")
		{
			return null;
		}
		const found = Items.byName(Enchantments.enchantedName(item, element));
		return found instanceof Weapon ? found : null;
	}

	/**
	 * Ali's price, Ben-like: the first magic step costs
	 * max(100 gp, 10x the unrefined base weapon's catalog value),
	 * tripling per +N tier already on the weapon -- enchanting a
	 * +3 is masterwork-on-masterwork, like Ben's third refine.
	 * Replacing an existing element costs the same.
	 */
	static costCopper(item: Item): number | null
	{
		if (!(item instanceof Weapon) || item.damage === "")
		{
			return null;
		}
		const plain = Enchantments.unenchantedName(item.name);
		const tierMatch = /\+([123])$/.exec(plain);
		const tier = tierMatch === null ? 0 : parseInt(tierMatch[1], 10);
		const baseName = plain.replace(/\+[123]$/, "");
		const base = Items.byName(baseName);
		const baseValueGp = base === null ? item.value : base.value;
		const firstStepGp = Math.max(100, 10 * baseValueGp);
		return Math.round(firstStepGp * Math.pow(3, tier)) * 100;
	}
}
