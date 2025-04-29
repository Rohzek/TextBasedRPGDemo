package com.rohzek.rpg.game.character.race;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.Iterator;
import java.util.List;

import com.rohzek.rpg.game.character.traits.Trait;

@SuppressWarnings({ "unchecked", "rawtypes" })
public class Race implements Serializable
{
	private static final long serialVersionUID = 6876484013751776063L;
	public String name = "";
	public int age = 0;
	public float weight = 0.0F;
	public String description = "";
	public Race.RaceSize size;
	public int speed = 30;
	public int heightFeet = 0;
	public int heightInches = 0;
	public float heightCentimeters = 0.0F;
	public List<Trait> traits;
	
	public ArrayList<String> languages = new ArrayList();

	public Race(String name, int age, float weight, String description, Race.RaceSize size, float cm, int speed,
			List<Trait> traits, List<String> languages)
	{
		this.name = name;
		this.age = age;
		this.weight = weight;
		this.description = description;
		this.traits = traits;
		Iterator var11 = languages.iterator();

		while (var11.hasNext())
		{
			String string = (String) var11.next();
			this.languages.add(string);
		}

		this.centimetersToFeetInches(cm);
	}

	public Race(String name, int age, float weight, String description, Race.RaceSize size, int feet, int inches,
			int speed, List<Trait> traits, List<String> languages)
	{
		this.name = name;
		this.description = description;
		this.traits = traits;
		Iterator var12 = languages.iterator();

		while (var12.hasNext())
		{
			String string = (String) var12.next();
			this.languages.add(string);
		}

		this.feetInchesToCentimeters(feet, inches);
	}

	public Race copy()
	{
		return new Race(this.name, this.age, this.weight, this.description, this.size, this.heightCentimeters,
				this.speed, this.traits, this.languages);
	}

	public String getHeight(String way)
	{
		return way.toLowerCase().equals("imperial") ? this.heightFeet + "'" + this.heightInches + "\""
				: this.heightCentimeters + "cm";
	}

	public String getWeight(String way)
	{
		return way.toLowerCase().equals("imperial") ? this.weight + "lbs" : this.weight / 2.205F + "kgs";
	}

	public void centimetersToFeetInches(float cm)
	{
		float inches = cm / 2.54F;
		float feet = inches / 12.0F;
		inches %= 12.0F;
		this.heightFeet = (int) feet;
		this.heightInches = (int) inches;
	}

	public void feetInchesToCentimeters(int feet, int inches)
	{
		float totalInches = (float) feet * 12.0F + (float) inches;
		float cm = totalInches * 2.54F;
		this.heightCentimeters = cm;
	}

	public String toString()
	{
		return this.name;
	}

	public static enum RaceSize
	{
		SMALL, MEDIUM, LARGE;
	}
}
