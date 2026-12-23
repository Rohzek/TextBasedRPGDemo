import { Settings } from "./Settings.js";

/**
 * Central display formatter for measurements. Internal values never
 * change (height cm/feet+inches, weight pounds); only the printed
 * form follows the player's imperial/metric setting. Rounding:
 * height whole cm, body weight whole lb / kg to 1 decimal, carried
 * weight lb trimmed / kg to 1 decimal (grams whole under 1 kg),
 * distance whole feet / meters to 1 decimal.
 */
export class Units
{
	private constructor()
	{
	}

	static metric(): boolean
	{
		return Settings.measurements.toLowerCase() === "metric";
	}

	static height(feet: number, inches: number, centimeters: number,
		metric: boolean = Units.metric()): string
	{
		// Java Math.round(float): floor(x + 0.5).
		return metric ? Math.floor(centimeters + 0.5) + " cm"
			: feet + "'" + inches + "\"";
	}

	/** Body weight from internal pounds. */
	static bodyWeight(pounds: number, metric: boolean = Units.metric()): string
	{
		return metric ? Units.trim(pounds * 0.45359237, 1) + " kg"
			: Units.trim(pounds, 2) + " lb";
	}

	/** Carried/coin weight from internal pounds. */
	static weight(pounds: number, metric: boolean = Units.metric()): string
	{
		if (!metric)
		{
			return Units.trim(pounds, 2) + " lb";
		}
		const kg = pounds * 0.45359237;
		return kg < 1.0 ? Math.floor(kg * 1000 + 0.5) + " g" : Units.trim(kg, 1) + " kg";
	}

	/** Distance/depth from internal feet. */
	static distanceFeet(feet: number, metric: boolean = Units.metric()): string
	{
		return metric ? Units.trim(feet * 0.3048, 1) + " m" : Units.trim(feet, 0) + " ft";
	}

	/** Coin-weight rule of thumb, in the player's units. */
	static coinNote(): string
	{
		return Units.metric() ? "coins at about 9 g each" : "coins at 50 to the pound";
	}

	static trim(value: number, decimals: number): string
	{
		// Java String.format(Locale.ROOT, "%.<decimals>f", value):
		// round-half-up. JS toFixed rounds half-to-even on exact
		// halves and can differ on binary-representation edges, so
		// nudge by a relative epsilon before formatting, matching
		// Java's decimal rounding of the exact double value.
		const factor = 10 ** decimals;
		const rounded = Math.round((value + Math.sign(value) * 1e-9) * factor) / factor;
		let text = rounded.toFixed(decimals);
		if (text.includes("."))
		{
			text = text.replace(/0+$/, "").replace(/\.$/, "");
		}
		return text;
	}
}
