import { Units } from "../../../util/Units.js";
import type { Trait } from "../traits/Trait.js";

export class Race
{
	public name = "";
	public age = 0;
	/** Java float; stored float32-rounded. */
	public weight = 0.0;
	public description = "";
	public size: Race.RaceSize = Race.RaceSize.MEDIUM;
	public speed = 30;
	public heightFeet = 0;
	public heightInches = 0;
	/** Java float; stored float32-rounded. */
	public heightCentimeters = 0.0;
	public traits: Trait[] = [];
	public languages: string[] = [];

	constructor(name: string, age: number, weight: number, description: string,
		size: Race.RaceSize, cm: number, speed: number,
		traits: Trait[], languages: string[]);
	constructor(name: string, age: number, weight: number, description: string,
		size: Race.RaceSize, feet: number, inches: number,
		speed: number, traits: Trait[], languages: string[]);
	constructor(name: string, age: number, weight: number, description: string,
		size: Race.RaceSize, cmOrFeet: number, speedOrInches: number,
		speedOrTraits: number | Trait[], traitsOrLanguages: Trait[] | string[],
		languages?: string[])
	{
		this.name = name;
		this.age = age;
		this.weight = Math.fround(weight);
		this.description = description;
		// Bug fix (from Java): size and speed were accepted but never
		// stored, so every race copy lost them (size came back null,
		// speed always 30).
		this.size = size;
		if (languages === undefined)
		{
			// (…, cm, speed, traits, languages)
			this.speed = speedOrInches;
			this.traits = speedOrTraits as Trait[];
			this.languages.push(...(traitsOrLanguages as string[]));
			this.centimetersToFeetInches(cmOrFeet);
		} else
		{
			// (…, feet, inches, speed, traits, languages)
			this.speed = speedOrTraits as number;
			this.traits = traitsOrLanguages as Trait[];
			this.languages.push(...languages);
			this.feetInchesToCentimeters(cmOrFeet, speedOrInches);
			this.centimetersToFeetInches(this.heightCentimeters);
		}
	}

	copy(): Race
	{
		return new Race(this.name, this.age, this.weight, this.description, this.size,
			this.heightCentimeters, this.speed, this.traits, this.languages);
	}

	getHeight(way: string): string
	{
		return Units.height(this.heightFeet, this.heightInches,
			this.heightCentimeters, way.toLowerCase() !== "imperial");
	}

	getWeight(way: string): string
	{
		return Units.bodyWeight(this.weight,
			way.toLowerCase() !== "imperial");
	}

	centimetersToFeetInches(cm: number): void
	{
		this.heightCentimeters = Math.fround(cm);
		let inches = Math.fround(cm / 2.54);
		const feet = Math.fround(inches / 12.0);
		inches = Math.fround(inches % 12.0);
		this.heightFeet = Math.trunc(feet);
		this.heightInches = Math.trunc(inches);
	}

	feetInchesToCentimeters(feet: number, inches: number): void
	{
		const totalInches = Math.fround(feet * 12.0 + inches);
		this.heightCentimeters = Math.fround(totalInches * 2.54);
	}

	toString(): string
	{
		return this.name;
	}
}

export namespace Race
{
	export const RaceSize = {
		SMALL: "SMALL",
		MEDIUM: "MEDIUM",
		LARGE: "LARGE",
	} as const;
	export type RaceSize = (typeof RaceSize)[keyof typeof RaceSize];
}
