package com.rohzek.rpg.util;

import java.util.Locale;

/**
 * Central display formatter for measurements. Internal values never
 * change (height cm/feet+inches, weight pounds); only the printed
 * form follows the player's imperial/metric setting. Rounding:
 * height whole cm, body weight whole lb / kg to 1 decimal, carried
 * weight lb trimmed / kg to 1 decimal (grams whole under 1 kg),
 * distance whole feet / meters to 1 decimal.
 */
public final class Units
{
	private Units()
	{
	}

	public static boolean metric()
	{
		return "metric".equalsIgnoreCase(Settings.measurements);
	}

	public static String height(int feet, int inches, float centimeters)
	{
		return height(feet, inches, centimeters, metric());
	}

	public static String height(int feet, int inches, float centimeters, boolean metric)
	{
		return metric ? Math.round(centimeters) + " cm"
				: feet + "'" + inches + "\"";
	}

	/** Body weight from internal pounds. */
	public static String bodyWeight(double pounds)
	{
		return bodyWeight(pounds, metric());
	}

	public static String bodyWeight(double pounds, boolean metric)
	{
		return metric ? trim(pounds * 0.45359237, 1) + " kg"
				: trim(pounds, 2) + " lb";
	}

	/** Carried/coin weight from internal pounds. */
	public static String weight(double pounds)
	{
		return weight(pounds, metric());
	}

	public static String weight(double pounds, boolean metric)
	{
		if (!metric)
		{
			return trim(pounds, 2) + " lb";
		}
		double kg = pounds * 0.45359237;
		return kg < 1.0 ? Math.round(kg * 1000) + " g" : trim(kg, 1) + " kg";
	}

	/** Distance/depth from internal feet. */
	public static String distanceFeet(double feet)
	{
		return distanceFeet(feet, metric());
	}

	public static String distanceFeet(double feet, boolean metric)
	{
		return metric ? trim(feet * 0.3048, 1) + " m" : trim(feet, 0) + " ft";
	}

	/** Coin-weight rule of thumb, in the player's units. */
	public static String coinNote()
	{
		return metric() ? "coins at about 9 g each" : "coins at 50 to the pound";
	}

	static String trim(double value, int decimals)
	{
		String text = String.format(Locale.ROOT, "%." + decimals + "f", value);
		if (text.contains("."))
		{
			text = text.replaceAll("0+$", "").replaceAll("\\.$", "");
		}
		return text;
	}
}
