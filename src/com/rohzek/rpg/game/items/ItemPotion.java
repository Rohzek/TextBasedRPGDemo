package com.rohzek.rpg.game.items;

import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.util.Rng;

public class ItemPotion extends Item
{
	public PotionType type;
	public PotionLevel level;

	public ItemPotion(String name, double value, float weight, PotionType type, PotionLevel level)
	{
		super(name, value, weight);
		this.type = type;
		this.level = level;
	}

	@Override
	public ItemPotion copy()
	{
		return new ItemPotion(this.name, this.value, this.weight, this.type, this.level);
	}

	public void onUse(Character character)
	{
		switch (this.type)
		{
		case HEALTH_POTION:
			Heal(character, this.level.getValue());
			break;
		case MANA_POTION:
			Restore(character, this.level.getValue());
			break;
		}
	}

	private void Heal(Character character, String amount)
	{
		character.health.Restore(Rng.roll(amount));
	}

	private void Restore(Character character, String amount)
	{
		character.mana.Restore(Rng.roll(amount));
	}

	public enum PotionLevel
	{
		LESSER("1d4+1"), SMALL("2d4+2"), MEDIUM("4d4+4"), LARGE("8d8+4"), GREATER("10d4+20");

		private final String value;

		PotionLevel(String newValue)
		{
			this.value = newValue;
		}

		public String getValue()
		{
			return this.value;
		}
	}

	public enum PotionType
	{
		HEALTH_POTION, MANA_POTION
	}
}
