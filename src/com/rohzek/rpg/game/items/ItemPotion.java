package com.rohzek.rpg.game.items;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.health.Health;
import com.rohzek.rpg.game.character.mana.Mana;

public class ItemPotion extends Item
{
	public ItemPotion.PotionType type;
	public ItemPotion.PotionLevel level;
	// $FF: synthetic field
	private static int[] $SWITCH_TABLE$cf$rohzek$rpg$game$items$ItemPotion$PotionType;

	public ItemPotion(String name, double value, float weight, ItemPotion.PotionType type, ItemPotion.PotionLevel level)
	{
		super(name, value, weight);
		this.type = type;
		this.level = level;
	}

	public void onUse(Character character)
	{
		switch ($SWITCH_TABLE$cf$rohzek$rpg$game$items$ItemPotion$PotionType()[this.type.ordinal()])
		{
		case 1:
			this.Heal(character, this.level.getValue());
			break;
		case 2:
			this.Restore(character, this.level.getValue());
		}

	}

	private void Heal(Character character, String amount)
	{
		Health hp = character.health;
		hp.current += RPGGame.dice.Roll(amount);
		if (character.health.current > character.health.max)
		{
			character.health.current = character.health.max;
		}

	}

	private void Restore(Character character, String amount)
	{
		Mana mana = character.mana;
		mana.current += RPGGame.dice.Roll(amount);
		if (character.mana.current > character.mana.max)
		{
			character.mana.current = character.mana.max;
		}

	}

	// $FF: synthetic method
	static int[] $SWITCH_TABLE$cf$rohzek$rpg$game$items$ItemPotion$PotionType()
	{
		int[] var10000 = $SWITCH_TABLE$cf$rohzek$rpg$game$items$ItemPotion$PotionType;
		if (var10000 != null)
		{
			return var10000;
		} else
		{
			int[] var0 = new int[ItemPotion.PotionType.values().length];

			try
			{
				var0[ItemPotion.PotionType.HEALTH_POTION.ordinal()] = 1;
			} catch (NoSuchFieldError var2)
			{
			}

			try
			{
				var0[ItemPotion.PotionType.MANA_POTION.ordinal()] = 2;
			} catch (NoSuchFieldError var1)
			{
			}

			$SWITCH_TABLE$cf$rohzek$rpg$game$items$ItemPotion$PotionType = var0;
			return var0;
		}
	}

	public static enum PotionLevel
	{
		LESSER("1d4+1"), SMALL("2d4+2"), MEDIUM("4d4+4"), LARGE("8d8+4"), GREATER("10d4+20");

		private final String value;

		private PotionLevel(String newValue)
		{
			this.value = newValue;
		}

		public String getValue()
		{
			return this.value;
		}
	}

	public static enum PotionType
	{
		HEALTH_POTION, MANA_POTION;
	}
}
