import type { Item } from "../items/Item.js";
import { Enchantments } from "../items/Enchantments.js";
import { Items } from "../items/Items.js";

/**
 * Market-aware pricing (0.6.0), generic over every shop.
 *
 * A shop registers what it currently offers as quotes: item name,
 * price in copper, quantity in stock (Infinity for always-in-
 * stock racks like Ben's), and a shop id. Any seller pricing a
 * second-hand / recovered copy (Skye today; a future pawnbroker
 * or buyback stall tomorrow) asks this module instead of
 * hard-coding a markup:
 *
 * - If the item is in stock somewhere else, the second-hand
 *   price undercuts the cheapest replacement quote (90% of it):
 *   cheaper than buying new, never a reason to skip the real
 *   shop's shelf entirely... well, a small reason.
 * - If it is not available anywhere, the price gouges over
 *   catalog value: 150% for ordinary goods, 250% for rare
 *   (+2/+3, elemental-enchanted, or high-value) goods, 300%
 *   for quest items -- scarcity is the product.
 * - Either way the price is capped at 3x replacement cost
 *   (cheapest in-stock quote when one exists, else catalog
 *   value), so gouging has a ceiling tied to what replacing
 *   the thing would actually cost.
 *
 * Opinion multipliers are applied by the caller on top, the
 * same way every other town price works. Adding a future shop
 * means adding its quotes in Town.marketQuotes(); no pricing
 * code changes.
 */
export class MarketPricing
{
	/** One shop's current offer for one item. */
	static readonly Quote = class Quote
	{
		constructor(
			/** Stable shop id ("rose", "ben", "market-duo", ...). */
			public readonly shop: string,
			public readonly itemName: string,
			/** Price to buy one, copper, before opinion. */
			public readonly priceCopper: number,
			/** Units in stock; Infinity = always in stock. */
			public readonly quantity: number,
		) {}
	};

	/** Fraction of the cheapest replacement quote charged second-hand. */
	static readonly UNDER_CUT = 0.9;
	/** Markup over catalog when unavailable elsewhere. */
	static readonly UNAVAILABLE_MARKUP = 1.5;
	/** Markup for rare goods unavailable elsewhere. */
	static readonly RARE_MARKUP = 2.5;
	/** Markup for quest items unavailable elsewhere. */
	static readonly QUEST_MARKUP = 3.0;
	/** Hard cap as a multiple of replacement cost. */
	static readonly CAP_MULTIPLE = 3.0;
	/** Catalog value (gp) at/above which a good counts as rare. */
	static readonly RARE_VALUE_GP = 50;

	/** Cheapest in-stock quote for an item, excluding one shop. */
	static cheapestReplacement(itemName: string,
		quotes: InstanceType<typeof MarketPricing.Quote>[],
		excludeShop: string): InstanceType<typeof MarketPricing.Quote> | null
	{
		let best: InstanceType<typeof MarketPricing.Quote> | null = null;
		for (const quote of quotes)
		{
			if (quote.shop === excludeShop || quote.quantity <= 0)
			{
				continue;
			}
			if (quote.itemName.toLowerCase() !== itemName.toLowerCase())
			{
				continue;
			}
			if (best === null || quote.priceCopper < best.priceCopper)
			{
				best = quote;
			}
		}
		return best;
	}

	/** Rare = +2/+3, elemental-enchanted, or high catalog value. */
	static isRare(item: Item): boolean
	{
		return /\+[23]$/.test(item.name)
			|| Enchantments.of(item) !== null
			|| Items.effectiveValueGp(item) >= MarketPricing.RARE_VALUE_GP;
	}

	/**
	 * Second-hand price in copper (before opinion) for `item`
	 * sold by `sellerShop`, given every shop's current quotes.
	 * `isQuestItem` is passed in so this module stays free of
	 * quest-system imports.
	 */
	static secondHandPriceCopper(item: Item, sellerShop: string,
		quotes: InstanceType<typeof MarketPricing.Quote>[],
		isQuestItem: boolean): number
	{
		const catalogCopper = Math.max(1, Math.round(Items.effectiveValueGp(item) * 100));
		const replacement = MarketPricing.cheapestReplacement(
			item.name, quotes, sellerShop);
		let price: number;
		let replacementCost: number;
		if (replacement !== null)
		{
			// In stock elsewhere: cheaper than buying new there.
			price = Math.floor(replacement.priceCopper
				* MarketPricing.UNDER_CUT);
			replacementCost = replacement.priceCopper;
		} else
		{
			// Nowhere else has it: gouge by scarcity.
			const markup = isQuestItem ? MarketPricing.QUEST_MARKUP
				: MarketPricing.isRare(item) ? MarketPricing.RARE_MARKUP
				: MarketPricing.UNAVAILABLE_MARKUP;
			price = Math.round(catalogCopper * markup);
			replacementCost = catalogCopper;
		}
		const cap = Math.floor(replacementCost
			* MarketPricing.CAP_MULTIPLE);
		return Math.max(1, Math.min(price, cap));
	}
}
