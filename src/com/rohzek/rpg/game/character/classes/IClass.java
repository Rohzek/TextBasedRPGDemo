package com.rohzek.rpg.game.character.classes;

import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.religion.God;

public interface IClass
{
	String getName();

	String getDescription();

	void setDescription(String var1);

	God getGod();

	void setGod(God var1);

	Alignment getAlignment();

	void setAlignment(Alignment var1);

	String getHitDice();

	String getManaDice();

	int getBaseHP();

	int getBaseMP();

	IClass copy();
}
