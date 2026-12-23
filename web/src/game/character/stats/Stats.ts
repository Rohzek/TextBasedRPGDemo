import type { Character } from "../Character.js";
import { Abilities } from "./Abilities.js";
import { Core } from "./Core.js";

export class Stats
{
	public character: Character | null = null;
	public core: Core;
	public abilities: Abilities;

	constructor(character: Character);
	constructor(core: Core, abilities: Abilities);
	constructor(first: Character | Core, abilities?: Abilities)
	{
		if (first instanceof Core)
		{
			this.core = first;
			this.abilities = abilities!;
		} else
		{
			this.character = first;
			this.core = new Core(this.character);
			this.abilities = new Abilities();
		}
	}

	public copy(): Stats
	{
		// Java shares core/abilities with the original here; preserved.
		return new Stats(this.core, this.abilities);
	}

	public toString(): string
	{
		return "\nStrength: " + this.core.strength + "\nDexterity: " + this.core.dexterity
			+ "\nConstitution: " + this.core.constitution + "\nIntelligence: "
			+ this.core.intelligence + "\nWisdom: " + this.core.wisdom
			+ "\nCharisma: " + this.core.charisma;
	}
}
