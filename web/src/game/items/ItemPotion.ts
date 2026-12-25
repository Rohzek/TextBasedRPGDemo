import { Rng } from "../../util/Rng.js";
import type { Character } from "../character/Character.js";
import { Item } from "./Item.js";

export class ItemPotion extends Item
{
	public type: ItemPotion.PotionType;
	public level: ItemPotion.PotionLevel;

	constructor(name: string, value: number, weight: number, type: ItemPotion.PotionType,
		level: ItemPotion.PotionLevel)
	{
		super(name, value, weight);
		this.type = type;
		this.level = level;
	}

	override copy(): ItemPotion
	{
		return new ItemPotion(this.name, this.value, this.weight, this.type, this.level);
	}

	onUse(character: Character): void
	{
		switch (this.type)
		{
		case ItemPotion.PotionType.HEALTH_POTION:
			this.Heal(character, this.level.getValue());
			break;
		case ItemPotion.PotionType.MANA_POTION:
			this.Restore(character, this.level.getValue());
			break;
		}
	}

	/** Apply an already-rolled total (dice popup path). */
	onUseRolled(character: Character, total: number): void
	{
		if (this.type === ItemPotion.PotionType.HEALTH_POTION) {
			character.health.Restore(total);
		} else {
			character.mana.Restore(total);
		}
	}

	private Heal(character: Character, amount: string): void
	{
		character.health.Restore(Rng.roll(amount));
	}

	private Restore(character: Character, amount: string): void
	{
		character.mana.Restore(Rng.roll(amount));
	}
}

export namespace ItemPotion
{
	/**
	 * Java enum with a dice-notation value per level. Members carry
	 * `name` (the enum constant name, also what JSON.stringify
	 * produces via toJSON, matching Gson) and `getValue()`.
	 */
	export class PotionLevel
	{
		static readonly LESSER = new PotionLevel("LESSER", "1d4+1");
		static readonly SMALL = new PotionLevel("SMALL", "2d4+2");
		static readonly MEDIUM = new PotionLevel("MEDIUM", "4d4+4");
		static readonly LARGE = new PotionLevel("LARGE", "8d8+4");
		static readonly GREATER = new PotionLevel("GREATER", "10d4+20");

		readonly name: string;
		private readonly value: string;

		private constructor(name: string, value: string)
		{
			this.name = name;
			this.value = value;
		}

		getValue(): string
		{
			return this.value;
		}

		toString(): string
		{
			return this.name;
		}

		toJSON(): string
		{
			return this.name;
		}

		/** Java enum values(), in declaration order. */
		static values(): PotionLevel[]
		{
			return [PotionLevel.LESSER, PotionLevel.SMALL, PotionLevel.MEDIUM,
				PotionLevel.LARGE, PotionLevel.GREATER];
		}

		/** Java enum valueOf(name); throws on an unknown name. */
		static valueOf(name: string): PotionLevel
		{
			for (const level of PotionLevel.values())
			{
				if (level.name === name)
				{
					return level;
				}
			}
			throw new Error("No enum constant ItemPotion.PotionLevel." + name);
		}
	}

	export const PotionType = {
		HEALTH_POTION: "HEALTH_POTION",
		MANA_POTION: "MANA_POTION",
	} as const;
	export type PotionType = (typeof PotionType)[keyof typeof PotionType];
}
