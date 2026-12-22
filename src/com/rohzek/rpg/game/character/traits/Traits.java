package com.rohzek.rpg.game.character.traits;

import java.util.Arrays;
import java.util.List;

public class Traits
{
	public static final Trait BRAVE = new Trait("Brave", "");
	public static final Trait BREATH_WEAPON = new Trait("Breath Weapon", "");
	public static final Trait DAMAGE_RESISTANCE = new Trait("Damage Resistance", "");
	public static final Trait DARKVISION = new Trait("Darkvision", "");
	public static final Trait DRACONIC_ANCESTRY = new Trait("Draconic Ancestry", "");
	public static final Trait DWARVEN_RESILIENCE = new Trait("Dwarven Resilience", "");
	public static final Trait DWARVEN_COMBAT_TRAINING = new Trait("Dwarven Combat Training", "");
	public static final Trait FEY_ANCESTORY = new Trait("Fey Ancestory", "");
	public static final Trait GNOME_CUNNING = new Trait("Gnome Cunning", "");
	public static final Trait HALFLING_NIMBLENESS = new Trait("Halfling Nimbleness", "");
	public static final Trait HELLISH_RESISTANCE = new Trait("Hellish Resilience", "");
	public static final Trait INFERNAL_LEGACY = new Trait("Infernal Legacy", "");
	public static final Trait KEEN_SENSES = new Trait("Keen Senses", "");
	public static final Trait LUCKY = new Trait("Lucky", "");
	public static final Trait MENACING = new Trait("Menacing", "");
	public static final Trait RELENTLESS_ENDURANCE = new Trait("Relentless Endurance", "");
	public static final Trait SAVAGE_ATTACKS = new Trait("Savage Attacks", "");
	public static final Trait SKILL_VERSATILITY = new Trait("Skill Versatility", "");
	public static final Trait STONECUNNING = new Trait("Stonecunning", "");
	public static final Trait TRANCE = new Trait("Trance", "");
	public static final List<Trait> TRAITS;

	static
	{
		TRAITS = Arrays.asList(BRAVE, BREATH_WEAPON, DAMAGE_RESISTANCE, DARKVISION, DRACONIC_ANCESTRY, DWARVEN_RESILIENCE,
				DWARVEN_COMBAT_TRAINING, FEY_ANCESTORY, GNOME_CUNNING, HALFLING_NIMBLENESS, HELLISH_RESISTANCE,
				INFERNAL_LEGACY, KEEN_SENSES, LUCKY, MENACING, RELENTLESS_ENDURANCE, SAVAGE_ATTACKS, SKILL_VERSATILITY,
				STONECUNNING, TRANCE);
	}
}
