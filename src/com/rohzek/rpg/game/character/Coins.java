package com.rohzek.rpg.game.character;

/**
 * A pile of individual coins. Denominations and rates (Erika's spec):
 * 10 copper = 1 silver, 10 silver = 1 gold, 10 gold = 1 platinum, and
 * 1 platinum = 20 electrum, so 1 electrum = 5 silver = 50 copper and
 * 1 gold = 2 electrum. Everything is valued in copper internally:
 * cp 1, sp 10, ep 50, gp 100, pp 1000.
 *
 * Coins are NEVER condensed automatically. A purse, a merchant's till,
 * a bank balance, and a loot pile each keep the exact coins they hold
 * until a banker converts them. Payments hand over real coins and
 * change comes back as real coins from the other side's pile, so the
 * total value across both piles is conserved in every transaction
 * (see {@link #pay} and {@link #payout}).
 *
 * Weight: 50 coins of any denomination weigh 1 pound.
 */
public class Coins
{
	/** Denomination indexes, smallest to largest. */
	public static final int CP = 0;
	public static final int SP = 1;
	public static final int EP = 2;
	public static final int GP = 3;
	public static final int PP = 4;

	public static final int[] VALUES = { 1, 10, 50, 100, 1000 };
	public static final String[] UNITS = { "cp", "sp", "ep", "gp", "pp" };
	public static final String[] NAMES = { "copper", "silver", "electrum", "gold", "platinum" };
	public static final int COINS_PER_POUND = 50;

	private final int[] counts = new int[5];

	public Coins()
	{
	}

	public Coins(int cp, int sp, int ep, int gp, int pp)
	{
		this.counts[CP] = cp;
		this.counts[SP] = sp;
		this.counts[EP] = ep;
		this.counts[GP] = gp;
		this.counts[PP] = pp;
	}

	/**
	 * The highest-denomination breakdown of a copper amount -- what a
	 * banker hands back when converting "to the highest denominations".
	 * Used ONLY for banker conversion and for describing prices; never
	 * applied to a purse behind the player's back.
	 */
	public static Coins canonical(int copper)
	{
		Coins coins = new Coins();
		int remaining = Math.max(0, copper);
		for (int denom = PP; denom >= CP; denom--)
		{
			coins.counts[denom] = remaining / VALUES[denom];
			remaining %= VALUES[denom];
		}
		return coins;
	}

	/** Denomination index for "cp"/"copper"/"ep"/"electrum"/..., or -1. */
	public static int denomination(String word)
	{
		String text = word == null ? "" : word.trim().toLowerCase();
		for (int denom = CP; denom <= PP; denom++)
		{
			if (text.equals(UNITS[denom]) || text.equals(NAMES[denom]))
			{
				return denom;
			}
		}
		return -1;
	}

	public int get(int denom)
	{
		return this.counts[denom];
	}

	public void set(int denom, int count)
	{
		this.counts[denom] = Math.max(0, count);
	}

	public void add(int denom, int count)
	{
		this.counts[denom] = Math.max(0, this.counts[denom] + count);
	}

	public int totalCopper()
	{
		int total = 0;
		for (int denom = CP; denom <= PP; denom++)
		{
			total += this.counts[denom] * VALUES[denom];
		}
		return total;
	}

	public int coinCount()
	{
		int total = 0;
		for (int count : this.counts)
		{
			total += count;
		}
		return total;
	}

	/** 50 coins of any denomination = 1 pound. */
	public double weightPounds()
	{
		return coinCount() / (double) COINS_PER_POUND;
	}

	public boolean isEmpty()
	{
		return coinCount() == 0;
	}

	public Coins copy()
	{
		return new Coins(this.counts[CP], this.counts[SP], this.counts[EP], this.counts[GP],
				this.counts[PP]);
	}

	public void addAll(Coins other)
	{
		for (int denom = CP; denom <= PP; denom++)
		{
			this.counts[denom] += other.counts[denom];
		}
	}

	/** Subtract exact coins; false (changing nothing) if not held. */
	public boolean subtractAll(Coins other)
	{
		for (int denom = CP; denom <= PP; denom++)
		{
			if (this.counts[denom] < other.counts[denom])
			{
				return false;
			}
		}
		for (int denom = CP; denom <= PP; denom++)
		{
			this.counts[denom] -= other.counts[denom];
		}
		return true;
	}

	public void clear()
	{
		for (int denom = CP; denom <= PP; denom++)
		{
			this.counts[denom] = 0;
		}
	}

	/** "1 pp, 3 gp, 2 ep, 4 sp, 7 cp" -- zero denominations omitted. */
	public String describe()
	{
		StringBuilder text = new StringBuilder();
		for (int denom = PP; denom >= CP; denom--)
		{
			if (this.counts[denom] > 0)
			{
				if (text.length() > 0)
				{
					text.append(", ");
				}
				text.append(this.counts[denom]).append(' ').append(UNITS[denom]);
			}
		}
		return text.length() == 0 ? "no coins" : text.toString();
	}

	/** "23 coins, 0.46 lb" (or grams) for inventory display. */
	public String describeWeight()
	{
		return coinCount() + " coins, "
				+ com.rohzek.rpg.util.Units.weight(weightPounds());
	}

	public static String trimWeight(double pounds)
	{
		if (pounds == Math.floor(pounds))
		{
			return Integer.toString((int) pounds);
		}
		return String.format(java.util.Locale.ROOT, "%.2f", pounds).replaceAll("0+$", "")
				.replaceAll("\\.$", "");
	}

	/**
	 * Choose exact coins totalling {@code copper} from {@code available},
	 * or null if it can't be made. {@code preferSmallest} spends small
	 * coins first (a player emptying their pockets); otherwise the
	 * largest denominations go first (a merchant paying out, change).
	 */
	public static Coins exactFrom(Coins available, int copper, boolean preferSmallest)
	{
		if (copper < 0 || available.totalCopper() < copper)
		{
			return null;
		}
		if (copper == 0)
		{
			return new Coins();
		}
		// Bounded knapsack over 5 denominations. Cost per coin steers
		// the preference: smallest-first makes big coins expensive to
		// spend, largest-first makes small coins expensive.
		int unreachable = Integer.MAX_VALUE / 2;
		int[] best = new int[copper + 1];
		java.util.Arrays.fill(best, unreachable);
		best[0] = 0;
		int[][] used = new int[copper + 1][];
		used[0] = new int[5];
		for (int denom = CP; denom <= PP; denom++)
		{
			int value = VALUES[denom];
			int maxUse = Math.min(available.counts[denom], copper / value);
			int costPerCoin = preferSmallest ? (denom + 1) * (denom + 1) : (PP - denom + 1) * (PP - denom + 1);
			// Snapshot so each denomination is bounded by its count.
			int[] prevBest = best.clone();
			int[][] prevUsed = used.clone();
			for (int amount = 0; amount <= copper; amount++)
			{
				if (prevBest[amount] == unreachable)
				{
					continue;
				}
				for (int take = 1; take <= maxUse && amount + take * value <= copper; take++)
				{
					int next = amount + take * value;
					int cost = prevBest[amount] + take * costPerCoin;
					if (cost < best[next])
					{
						best[next] = cost;
						int[] choice = prevUsed[amount].clone();
						choice[denom] = take;
						used[next] = choice;
					}
				}
			}
		}
		if (best[copper] == unreachable || used[copper] == null)
		{
			return null;
		}
		Coins result = new Coins();
		for (int denom = CP; denom <= PP; denom++)
		{
			result.counts[denom] = used[copper][denom];
		}
		return result;
	}

	/** One completed exchange: coins handed over, change handed back. */
	public static class Transaction
	{
		public final Coins handed;
		public final Coins change;
		public final int priceCopper;

		Transaction(Coins handed, Coins change, int priceCopper)
		{
			this.handed = handed;
			this.change = change;
			this.priceCopper = priceCopper;
		}

		/** "You hand over 1 pp; change: 5 gp, 2 ep." style summary. */
		public String describe(String handedVerb)
		{
			String text = handedVerb + " " + handed.describe();
			if (!change.isEmpty())
			{
				text += "; change back: " + change.describe();
			}
			return text + ".";
		}
	}

	/**
	 * Pay {@code priceCopper} from {@code purse} into {@code till},
	 * moving real coins both ways. Exact payment (smallest coins
	 * first) when possible; otherwise the smallest sufficient higher
	 * coin is broken and the till makes accurate change. Returns null,
	 * changing nothing, when the purse can't cover it or no
	 * combination lets the till make exact change -- value is never
	 * created or destroyed.
	 */
	public static Transaction pay(Coins purse, Coins till, int priceCopper)
	{
		if (priceCopper < 0 || purse.totalCopper() < priceCopper)
		{
			return null;
		}
		if (priceCopper == 0)
		{
			return new Transaction(new Coins(), new Coins(), 0);
		}
		Coins exact = exactFrom(purse, priceCopper, true);
		if (exact != null)
		{
			purse.subtractAll(exact);
			till.addAll(exact);
			return new Transaction(exact, new Coins(), priceCopper);
		}
		// Break the smallest coin that covers the shortfall, topping up
		// with exact smaller coins, and take change from the till
		// (which now includes the handed-over coins).
		for (int denom = CP; denom <= PP; denom++)
		{
			if (purse.counts[denom] == 0)
			{
				continue;
			}
			Coins handed = new Coins();
			handed.counts[denom] = 1;
			int remainder = priceCopper - VALUES[denom];
			if (remainder > 0)
			{
				Coins rest = purse.copy();
				rest.subtractAll(handed);
				Coins topUp = exactFrom(rest, remainder, true);
				if (topUp == null)
				{
					continue;
				}
				handed.addAll(topUp);
			}
			int changeDue = handed.totalCopper() - priceCopper;
			if (changeDue < 0)
			{
				continue;
			}
			Coins tillPlusHanded = till.copy();
			tillPlusHanded.addAll(handed);
			Coins change = exactFrom(tillPlusHanded, changeDue, false);
			if (change == null)
			{
				continue;
			}
			purse.subtractAll(handed);
			purse.addAll(change);
			till.addAll(handed);
			till.subtractAll(change);
			return new Transaction(handed, change, priceCopper);
		}
		// Last resort: hand over the whole purse and take change.
		Coins handed = purse.copy();
		int changeDue = handed.totalCopper() - priceCopper;
		Coins tillPlusHanded = till.copy();
		tillPlusHanded.addAll(handed);
		Coins change = exactFrom(tillPlusHanded, changeDue, false);
		if (change == null)
		{
			return null;
		}
		purse.clear();
		purse.addAll(change);
		till.addAll(handed);
		till.subtractAll(change);
		return new Transaction(handed, change, priceCopper);
	}

	/**
	 * Pay {@code amountCopper} OUT of {@code till} into {@code purse}
	 * (selling loot, withdrawing). Exact coins, largest first, when
	 * the till can make them; otherwise the till hands a larger coin
	 * and the purse makes the change. Null, changing nothing, when
	 * impossible -- value is always conserved.
	 */
	public static Transaction payout(Coins till, Coins purse, int amountCopper)
	{
		if (amountCopper < 0 || till.totalCopper() < amountCopper)
		{
			return null;
		}
		if (amountCopper == 0)
		{
			return new Transaction(new Coins(), new Coins(), 0);
		}
		Coins exact = exactFrom(till, amountCopper, false);
		if (exact != null)
		{
			till.subtractAll(exact);
			purse.addAll(exact);
			return new Transaction(exact, new Coins(), amountCopper);
		}
		for (int denom = CP; denom <= PP; denom++)
		{
			if (till.counts[denom] == 0)
			{
				continue;
			}
			Coins handed = new Coins();
			handed.counts[denom] = 1;
			int remainder = amountCopper - VALUES[denom];
			if (remainder > 0)
			{
				Coins rest = till.copy();
				rest.subtractAll(handed);
				Coins topUp = exactFrom(rest, remainder, false);
				if (topUp == null)
				{
					continue;
				}
				handed.addAll(topUp);
			}
			int changeDue = handed.totalCopper() - amountCopper;
			if (changeDue < 0)
			{
				continue;
			}
			Coins change = exactFrom(purse, changeDue, true);
			if (change == null)
			{
				continue;
			}
			till.subtractAll(handed);
			till.addAll(change);
			purse.subtractAll(change);
			purse.addAll(handed);
			return new Transaction(handed, change, amountCopper);
		}
		return null;
	}
}
