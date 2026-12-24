import { Armor } from "../items/Armor.js";
import { Item } from "../items/Item.js";
import { Items } from "../items/Items.js";
import { Shield } from "../items/Shield.js";
import { Weapon } from "../items/Weapon.js";
import { Coins } from "./Coins.js";

/**
 * What a character carries and wears. `items` is the backpack;
 * `main_hand`, `off_hand`, and `armor` are equipped and
 * are NOT also in the backpack. Equipping moves an item from the backpack
 * into its slot (swapping whatever was there back), unequipping moves it
 * back. {@link Items.NOTHING} marks an empty hand.
 */
export class Inventory
{
	public platinum = 0;
	public gold = 0;
	public electrum = 0;
	public silver = 0;
	public copper = 0;
	public items: Item[] = [];
	public main_hand: Item;
	public off_hand: Item;
	public armor: Armor[];

	constructor(pp = 0, gp = 0, sp = 0, cp = 0, items: Item[] = [],
		main_hand: Item | null = Items.NOTHING, off_hand: Item | null = Items.NOTHING,
		armor: Armor[] = [])
	{
		this.platinum = pp;
		this.gold = gp;
		this.silver = sp;
		this.copper = cp;
		this.items = items;
		this.main_hand = main_hand == null ? Items.NOTHING : main_hand;
		this.off_hand = off_hand == null ? Items.NOTHING : off_hand;
		this.armor = armor;
	}

	/** The purse as a {@link Coins} pile (a copy; write back with {@link Inventory.setCoins}). */
	public coins(): Coins
	{
		return new Coins(this.copper, this.silver, this.electrum, this.gold, this.platinum);
	}

	/** Replace the purse with exactly these coins -- never condensed. */
	public setCoins(coins: Coins): void
	{
		this.copper = coins.get(Coins.CP);
		this.silver = coins.get(Coins.SP);
		this.electrum = coins.get(Coins.EP);
		this.gold = coins.get(Coins.GP);
		this.platinum = coins.get(Coins.PP);
	}

	/** Add exact coins to the purse (loot keeps its denominations). */
	public addCoins(coins: Coins): void
	{
		const purse = this.coins();
		purse.addAll(coins);
		this.setCoins(purse);
	}

	/** Pack weight: items carried and worn, plus coins at 50 per pound. */
	public totalWeightPounds(): number
	{
		let weight = this.coins().weightPounds();
		for (const item of this.items)
		{
			weight += item.weight;
		}
		for (const item of this.equipped())
		{
			weight += item.weight;
		}
		return weight;
	}

	public copy(): Inventory
	{
		const copiedItems: Item[] = [];
		for (const item of this.items)
		{
			copiedItems.push(item.copy());
		}
		const copiedArmor: Armor[] = [];
		for (const piece of this.armor)
		{
			copiedArmor.push(piece.copy());
		}
		const copied = new Inventory(this.platinum, this.gold, this.silver, this.copper, copiedItems,
			this.main_hand.copy(), this.off_hand.copy(), copiedArmor);
		copied.electrum = this.electrum;
		return copied;
	}

	/** The equipped main-hand weapon, or null if the hand is empty/not a weapon. */
	public mainHandWeapon(): Weapon | null
	{
		return this.main_hand instanceof Weapon && this.main_hand.name.length > 0
			? this.main_hand : null;
	}

	/**
	 * Total AC bonus from equipped armor and an off-hand shield.
	 *
	 * Playtest balance change: pieces no longer stack at full value
	 * (eight leather pieces + a kite shield was +21, which nothing
	 * could ever hit). The chest piece gives its full armor class
	 * (leather 2, studded 3, iron 5 -- stronger materials and magic
	 * later slot in here), every other piece adds +1 up to +3 total
	 * (plus refinement, capped), and a shield adds its effective
	 * AC in full (0.6.0 tiers: wooden buckler +1, leather +2,
	 * iron +3; heater 2/3/4, kite 3/4/5, greatshield 4/5/6 --
	 * material and size always matter, greatshield bulk is
	 * compressed in the catalog). A full current-best plain set
	 * is about +14 over unarmored before refinement.
	 */
	public armorClassBonus(): number
	{
		let bonus = 0;
		let otherPieces = 0;
		let otherRefinement = 0;
		for (const piece of this.armor)
		{
			if (piece.slot === Armor.ArmorSlot.CHEST)
			{
				// Chest AC already includes its +tier.
				bonus += piece.armorClass;
			} else
			{
				otherPieces++;
				otherRefinement += Inventory.refinementTier(piece.name);
			}
		}
		// Non-chest pieces: +1 each up to +3, plus refinement
		// tiers up to another +3 -- a fully refined set is strong
		// but never untouchable.
		bonus += Math.min(3, otherPieces) + Math.min(3, otherRefinement);
		if (this.off_hand instanceof Shield)
		{
			// Effective AC in full; +N refinement is already in
			// the catalog armorClass (Shield.effectiveAc).
			bonus += this.off_hand.effectiveAc();
		}
		return bonus;
	}

	/** Ben's refinement tier from a "+N" name suffix (0 = plain). */
	public static refinementTier(name: string): number
	{
		const match = /\+(\d+)$/.exec(name);
		return match === null ? 0 : Math.min(3, parseInt(match[1], 10));
	}

	/** AC bonus of a hypothetical set, for the combat-test loadout. */
	public static armorClassBonusOf(pieces: Armor[], shield: Shield | null): number
	{
		const probe = new Inventory();
		probe.armor = [...pieces];
		probe.off_hand = shield == null ? Items.NOTHING : shield;
		return probe.armorClassBonus();
	}

	/**
	 * Equip a backpack item into its slot. Weapons go to the main hand
	 * (two-handed weapons clear the off hand), shields to the off hand,
	 * armor replaces the piece in its slot. Returns what happened.
	 */
	public equip(item: Item): string
	{
		if (item instanceof Armor)
		{
			return this.EquipArmor(item);
		}
		if (item instanceof Shield)
		{
			return this.EquipOffHand(item);
		}
		if (item instanceof Weapon)
		{
			return this.EquipMainHand(item);
		}
		return item.name + " can't be equipped.";
	}

	public EquipMainHand(item: Item): string
	{
		if (!(item instanceof Weapon) || item.name.length === 0)
		{
			return item.name + " can't be wielded in your main hand.";
		}
		removeItem(this.items, item);
		if (this.main_hand.name.length > 0)
		{
			this.items.push(this.main_hand);
		}
		this.main_hand = item;
		let message = "You wield the " + item.name + ".";
		if (item.handedness >= 2 && this.off_hand.name.length > 0)
		{
			message += " The " + this.off_hand.name + " goes back in your pack; the " + item.name
				+ " needs both hands.";
			this.items.push(this.off_hand);
			this.off_hand = Items.NOTHING;
		}
		return message;
	}

	public EquipOffHand(item: Item): string
	{
		const shield = item instanceof Shield;
		const offhandWeapon = item instanceof Weapon && item.offhand && item.name.length > 0;
		if (!shield && !offhandWeapon)
		{
			return item.name + " can't go in your off hand.";
		}
		if (this.main_hand instanceof Weapon && this.main_hand.handedness >= 2
			&& this.main_hand.name.length > 0)
		{
			return "Your " + this.main_hand.name + " needs both hands. Unequip it first.";
		}
		removeItem(this.items, item);
		if (this.off_hand.name.length > 0)
		{
			this.items.push(this.off_hand);
		}
		this.off_hand = item;
		return shield ? "You strap on the " + item.name + "."
			: "You hold the " + item.name + " in your off hand.";
	}

	public EquipArmor(piece: Armor): string
	{
		removeItem(this.items, piece);
		let replaced: Armor | null = null;
		for (const worn of this.armor)
		{
			if (worn.slot === piece.slot)
			{
				replaced = worn;
			}
		}
		if (replaced != null)
		{
			removeItem(this.armor, replaced);
			this.items.push(replaced);
		}
		this.armor.push(piece);
		return "You wear the " + piece.name + "."
			+ (replaced != null ? " The " + replaced.name + " goes back in your pack." : "");
	}

	/** Unequip by slot name ("main hand", "off hand", "shield") or item name. */
	public unequip(what: string | null): string
	{
		const wanted = what == null ? "" : what.trim().toLowerCase();
		if (wanted === "main hand" || wanted === "main" || wanted === "weapon"
			|| Items.matchIn([this.main_hand], wanted).found())
		{
			if (this.main_hand.name.length === 0)
			{
				return "Your main hand is already empty.";
			}
			const name = this.main_hand.name;
			this.items.push(this.main_hand);
			this.main_hand = Items.NOTHING;
			return "You put away the " + name + ".";
		}
		if (wanted === "off hand" || wanted === "off" || wanted === "shield"
			|| Items.matchIn([this.off_hand], wanted).found())
		{
			if (this.off_hand.name.length === 0)
			{
				return "Your off hand is already empty.";
			}
			const name = this.off_hand.name;
			this.items.push(this.off_hand);
			this.off_hand = Items.NOTHING;
			return "You put away the " + name + ".";
		}
		for (const piece of [...this.armor])
		{
			if (Items.matchIn([piece], wanted).found()
				|| slotName(piece).toLowerCase() === wanted)
			{
				removeItem(this.armor, piece);
				this.items.push(piece);
				return "You take off the " + piece.name + ".";
			}
		}
		return "You aren't wearing anything called \"" + what + "\".";
	}

	/** Everything currently worn/wielded, for display. */
	public equipped(): Item[]
	{
		const worn: Item[] = [];
		if (this.main_hand.name.length > 0)
		{
			worn.push(this.main_hand);
		}
		if (this.off_hand.name.length > 0)
		{
			worn.push(this.off_hand);
		}
		worn.push(...this.armor);
		return worn;
	}
}

/** Java ArmorSlot.name(), whatever the enum representation. */
function slotName(piece: Armor): string
{
	const slot: unknown = piece.slot;
	if (typeof slot === "string")
	{
		return slot;
	}
	if (slot != null && typeof slot === "object"
		&& typeof (slot as { name?: unknown }).name === "string")
	{
		return (slot as { name: string }).name;
	}
	return String(slot);
}

/** Java List.remove(item): first identity-equal element, if present. */
function removeItem<T>(list: T[], item: T): void
{
	const index = list.indexOf(item);
	if (index >= 0)
	{
		list.splice(index, 1);
	}
}
