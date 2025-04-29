package com.rohzek.rpg.game.character.classes;

import com.rohzek.rpg.game.character.alignment.Alignment;
import com.rohzek.rpg.game.character.religion.God;

public class Class implements IClass
{
	private String name;
	private String description;
	private Alignment alignment;
	private God god;
	private String hitDice;
	private int baseHP;
	private String manaDice;
	private int baseMP;

	public Class(String name, String hd, int base, String md, int basem, String description)
	{
		this.name = name;
		this.hitDice = hd;
		this.baseHP = base;
		this.manaDice = md;
		this.baseMP = basem;
		this.description = description;
	}

	public Class copy()
	{
		return new Class(this.name, this.hitDice, this.baseHP, this.manaDice, this.baseMP, this.description);
	}

	public String getName()
	{
		return this.name;
	}

	public String getHitDice()
	{
		return this.hitDice;
	}

	public String getManaDice()
	{
		return this.manaDice;
	}

	public int getBaseHP()
	{
		return this.baseHP;
	}

	public int getBaseMP()
	{
		return this.baseMP;
	}

	public String getDescription()
	{
		return this.description;
	}

	public God getGod()
	{
		return this.god;
	}

	public Alignment getAlignment()
	{
		return this.alignment;
	}

	public void setDescription(String description)
	{
		this.description = description;
	}

	public void setGod(God god)
	{
		this.god = god;
	}

	public void setAlignment(Alignment alignment)
	{
		this.alignment = alignment;
	}

	public String toString()
	{
		return this.getName();
	}
}
