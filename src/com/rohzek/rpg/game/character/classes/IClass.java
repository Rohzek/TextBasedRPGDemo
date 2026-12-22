package com.rohzek.rpg.game.character.classes;

import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.religion.God;

public interface IClass
{
	String getName();

	String getDescription();

	void setDescription(String description);

	God getGod();

	void setGod(God god);

	Alignment getAlignment();

	void setAlignment(Alignment alignment);

	String getHitDice();

	String getManaDice();

	int getBaseHP();

	int getBaseMP();

	IClass copy();
}
