package com.rohzek.rpg.game.character.race;

import java.io.Serializable;
import java.util.ArrayList;
import java.util.List;

import com.rohzek.rpg.game.character.traits.Trait;

public class Race implements Serializable
{
	private static final long serialVersionUID = 6876484013751776063L;
	public String name = "";
	public int age = 0;
	public float weight = 0.0F;
	public String description = "";
	public RaceSize size;
	public int speed = 30;
	public int heightFeet = 0;
	public int heightInches = 0;
	public float heightCentimeters = 0.0F;
	public List<Trait> traits;
	public ArrayList<String> languages = new ArrayList<>();

	public Race(String name, int age, float weight, String description, RaceSize size, float cm, int speed,
			List<Trait> traits, List<String> languages)
	{
		this.name = name;
		this.age = age;
		this.weight = weight;
		this.description = description;
		// Bug fix: size and speed were accepted but never stored, so every
		// race copy lost them (size came back null, speed always 30).
		this.size = size;
		this.speed = speed;
		this.traits = traits;
		this.languages.addAll(languages);
		this.centimetersToFeetInches(cm);
	}

	public Race(String name, int age, float weight, String description, RaceSize size, int feet, int inches,
			int speed, List<Trait> traits, List<String> languages)
	{
		this.name = name;
		// Bug fix: age, weight, size, and speed were accepted but never stored.
		this.age = age;
		this.weight = weight;
		this.description = description;
		this.size = size;
		this.speed = speed;
		this.traits = traits;
		this.languages.addAll(languages);
		this.feetInchesToCentimeters(feet, inches);
		this.centimetersToFeetInches(this.heightCentimeters);
	}

	public Race copy()
	{
		return new Race(this.name, this.age, this.weight, this.description, this.size, this.heightCentimeters,
				this.speed, this.traits, this.languages);
	}

	public String getHeight(String way)
	{
		return com.rohzek.rpg.util.Units.height(this.heightFeet, this.heightInches,
				this.heightCentimeters, !"imperial".equalsIgnoreCase(way));
	}

	public String getWeight(String way)
	{
		return com.rohzek.rpg.util.Units.bodyWeight(this.weight,
				!"imperial".equalsIgnoreCase(way));
	}

	public void centimetersToFeetInches(float cm)
	{
		this.heightCentimeters = cm;
		float inches = cm / 2.54F;
		float feet = inches / 12.0F;
		inches %= 12.0F;
		this.heightFeet = (int) feet;
		this.heightInches = (int) inches;
	}

	public void feetInchesToCentimeters(int feet, int inches)
	{
		float totalInches = feet * 12.0F + inches;
		this.heightCentimeters = totalInches * 2.54F;
	}

	public String toString()
	{
		return this.name;
	}

	public enum RaceSize
	{
		SMALL, MEDIUM, LARGE
	}
}
