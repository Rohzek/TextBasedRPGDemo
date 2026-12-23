import { Units } from "../../util/Units.js";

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
 * (see {@link Coins.pay} and {@link Coins.payout}).
 *
 * Weight: 50 coins of any denomination weigh 1 pound.
 */
export class Coins
{
	/** Denomination indexes, smallest to largest. */
	public static readonly CP = 0;
	public static readonly SP = 1;
	public static readonly EP = 2;
	public static readonly GP = 3;
	public static readonly PP = 4;

	public static readonly VALUES: number[] = [1, 10, 50, 100, 1000];
	public static readonly UNITS: string[] = ["cp", "sp", "ep", "gp", "pp"];
	public static readonly NAMES: string[] = ["copper", "silver", "electrum", "gold", "platinum"];
	public static readonly COINS_PER_POUND = 50;

	/** One completed exchange: coins handed over, change handed back. */
	public static readonly Transaction: typeof Transaction;

	private readonly counts: number[] = [0, 0, 0, 0, 0];

	constructor(cp = 0, sp = 0, ep = 0, gp = 0, pp = 0)
	{
		this.counts[Coins.CP] = cp;
		this.counts[Coins.SP] = sp;
		this.counts[Coins.EP] = ep;
		this.counts[Coins.GP] = gp;
		this.counts[Coins.PP] = pp;
	}

	/**
	 * The highest-denomination breakdown of a copper amount -- what a
	 * banker hands back when converting "to the highest denominations".
	 * Used ONLY for banker conversion and for describing prices; never
	 * applied to a purse behind the player's back.
	 */
	public static canonical(copper: number): Coins
	{
		const coins = new Coins();
		let remaining = Math.max(0, copper);
		for (let denom = Coins.PP; denom >= Coins.CP; denom--)
		{
			coins.counts[denom] = Math.trunc(remaining / Coins.VALUES[denom]);
			remaining %= Coins.VALUES[denom];
		}
		return coins;
	}

	/** Denomination index for "cp"/"copper"/"ep"/"electrum"/..., or -1. */
	public static denomination(word: string | null): number
	{
		const text = word == null ? "" : word.trim().toLowerCase();
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			if (text === Coins.UNITS[denom] || text === Coins.NAMES[denom])
			{
				return denom;
			}
		}
		return -1;
	}

	public get(denom: number): number
	{
		return this.counts[denom];
	}

	public set(denom: number, count: number): void
	{
		this.counts[denom] = Math.max(0, count);
	}

	public add(denom: number, count: number): void
	{
		this.counts[denom] = Math.max(0, this.counts[denom] + count);
	}

	public totalCopper(): number
	{
		let total = 0;
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			total += this.counts[denom] * Coins.VALUES[denom];
		}
		return total;
	}

	public coinCount(): number
	{
		let total = 0;
		for (const count of this.counts)
		{
			total += count;
		}
		return total;
	}

	/** 50 coins of any denomination = 1 pound. */
	public weightPounds(): number
	{
		return this.coinCount() / Coins.COINS_PER_POUND;
	}

	public isEmpty(): boolean
	{
		return this.coinCount() === 0;
	}

	public copy(): Coins
	{
		return new Coins(this.counts[Coins.CP], this.counts[Coins.SP], this.counts[Coins.EP],
			this.counts[Coins.GP], this.counts[Coins.PP]);
	}

	public addAll(other: Coins): void
	{
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			this.counts[denom] += other.counts[denom];
		}
	}

	/** Subtract exact coins; false (changing nothing) if not held. */
	public subtractAll(other: Coins): boolean
	{
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			if (this.counts[denom] < other.counts[denom])
			{
				return false;
			}
		}
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			this.counts[denom] -= other.counts[denom];
		}
		return true;
	}

	public clear(): void
	{
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			this.counts[denom] = 0;
		}
	}

	/** "1 pp, 3 gp, 2 ep, 4 sp, 7 cp" -- zero denominations omitted. */
	public describe(): string
	{
		let text = "";
		for (let denom = Coins.PP; denom >= Coins.CP; denom--)
		{
			if (this.counts[denom] > 0)
			{
				if (text.length > 0)
				{
					text += ", ";
				}
				text += this.counts[denom] + " " + Coins.UNITS[denom];
			}
		}
		return text.length === 0 ? "no coins" : text;
	}

	/** "23 coins, 0.46 lb" (or grams) for inventory display. */
	public describeWeight(): string
	{
		return this.coinCount() + " coins, " + Units.weight(this.weightPounds());
	}

	public static trimWeight(pounds: number): string
	{
		if (pounds === Math.floor(pounds))
		{
			return String(Math.trunc(pounds));
		}
		return pounds.toFixed(2).replace(/0+$/, "").replace(/\.$/, "");
	}

	/**
	 * Choose exact coins totalling `copper` from `available`,
	 * or null if it can't be made. `preferSmallest` spends small
	 * coins first (a player emptying their pockets); otherwise the
	 * largest denominations go first (a merchant paying out, change).
	 */
	public static exactFrom(available: Coins, copper: number, preferSmallest: boolean): Coins | null
	{
		if (copper < 0 || available.totalCopper() < copper)
		{
			return null;
		}
		if (copper === 0)
		{
			return new Coins();
		}
		// Bounded knapsack over 5 denominations. Cost per coin steers
		// the preference: smallest-first makes big coins expensive to
		// spend, largest-first makes small coins expensive.
		const unreachable = Math.trunc(Number.MAX_SAFE_INTEGER / 2);
		const best: number[] = new Array(copper + 1).fill(unreachable);
		best[0] = 0;
		const used: (number[] | null)[] = new Array(copper + 1).fill(null);
		used[0] = [0, 0, 0, 0, 0];
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			const value = Coins.VALUES[denom];
			const maxUse = Math.min(available.counts[denom], Math.trunc(copper / value));
			const costPerCoin = preferSmallest ? (denom + 1) * (denom + 1)
				: (Coins.PP - denom + 1) * (Coins.PP - denom + 1);
			// Snapshot so each denomination is bounded by its count.
			const prevBest = [...best];
			const prevUsed = [...used];
			for (let amount = 0; amount <= copper; amount++)
			{
				if (prevBest[amount] === unreachable)
				{
					continue;
				}
				for (let take = 1; take <= maxUse && amount + take * value <= copper; take++)
				{
					const next = amount + take * value;
					const cost = prevBest[amount] + take * costPerCoin;
					if (cost < best[next])
					{
						best[next] = cost;
						const choice = [...prevUsed[amount]!];
						choice[denom] = take;
						used[next] = choice;
					}
				}
			}
		}
		if (best[copper] === unreachable || used[copper] == null)
		{
			return null;
		}
		const result = new Coins();
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			result.counts[denom] = used[copper]![denom];
		}
		return result;
	}

	/**
	 * Pay `priceCopper` from `purse` into `till`,
	 * moving real coins both ways. Exact payment (smallest coins
	 * first) when possible; otherwise the smallest sufficient higher
	 * coin is broken and the till makes accurate change. Returns null,
	 * changing nothing, when the purse can't cover it or no
	 * combination lets the till make exact change -- value is never
	 * created or destroyed.
	 */
	public static pay(purse: Coins, till: Coins, priceCopper: number): Transaction | null
	{
		if (priceCopper < 0 || purse.totalCopper() < priceCopper)
		{
			return null;
		}
		if (priceCopper === 0)
		{
			return new Transaction(new Coins(), new Coins(), 0);
		}
		const exact = Coins.exactFrom(purse, priceCopper, true);
		if (exact != null)
		{
			purse.subtractAll(exact);
			till.addAll(exact);
			return new Transaction(exact, new Coins(), priceCopper);
		}
		// Break the smallest coin that covers the shortfall, topping up
		// with exact smaller coins, and take change from the till
		// (which now includes the handed-over coins).
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			if (purse.counts[denom] === 0)
			{
				continue;
			}
			const handed = new Coins();
			handed.counts[denom] = 1;
			const remainder = priceCopper - Coins.VALUES[denom];
			if (remainder > 0)
			{
				const rest = purse.copy();
				rest.subtractAll(handed);
				const topUp = Coins.exactFrom(rest, remainder, true);
				if (topUp == null)
				{
					continue;
				}
				handed.addAll(topUp);
			}
			const changeDue = handed.totalCopper() - priceCopper;
			if (changeDue < 0)
			{
				continue;
			}
			const tillPlusHanded = till.copy();
			tillPlusHanded.addAll(handed);
			const change = Coins.exactFrom(tillPlusHanded, changeDue, false);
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
		const handed = purse.copy();
		const changeDue = handed.totalCopper() - priceCopper;
		const tillPlusHanded = till.copy();
		tillPlusHanded.addAll(handed);
		const change = Coins.exactFrom(tillPlusHanded, changeDue, false);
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
	 * Pay `amountCopper` OUT of `till` into `purse`
	 * (selling loot, withdrawing). Exact coins, largest first, when
	 * the till can make them; otherwise the till hands a larger coin
	 * and the purse makes the change. Null, changing nothing, when
	 * impossible -- value is always conserved.
	 */
	public static payout(till: Coins, purse: Coins, amountCopper: number): Transaction | null
	{
		if (amountCopper < 0 || till.totalCopper() < amountCopper)
		{
			return null;
		}
		if (amountCopper === 0)
		{
			return new Transaction(new Coins(), new Coins(), 0);
		}
		const exact = Coins.exactFrom(till, amountCopper, false);
		if (exact != null)
		{
			till.subtractAll(exact);
			purse.addAll(exact);
			return new Transaction(exact, new Coins(), amountCopper);
		}
		for (let denom = Coins.CP; denom <= Coins.PP; denom++)
		{
			if (till.counts[denom] === 0)
			{
				continue;
			}
			const handed = new Coins();
			handed.counts[denom] = 1;
			const remainder = amountCopper - Coins.VALUES[denom];
			if (remainder > 0)
			{
				const rest = till.copy();
				rest.subtractAll(handed);
				const topUp = Coins.exactFrom(rest, remainder, false);
				if (topUp == null)
				{
					continue;
				}
				handed.addAll(topUp);
			}
			const changeDue = handed.totalCopper() - amountCopper;
			if (changeDue < 0)
			{
				continue;
			}
			const change = Coins.exactFrom(purse, changeDue, true);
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

/** One completed exchange: coins handed over, change handed back. */
export class Transaction
{
	public readonly handed: Coins;
	public readonly change: Coins;
	public readonly priceCopper: number;

	constructor(handed: Coins, change: Coins, priceCopper: number)
	{
		this.handed = handed;
		this.change = change;
		this.priceCopper = priceCopper;
	}

	/** "You hand over 1 pp; change: 5 gp, 2 ep." style summary. */
	public describe(handedVerb: string): string
	{
		let text = handedVerb + " " + this.handed.describe();
		if (!this.change.isEmpty())
		{
			text += "; change back: " + this.change.describe();
		}
		return text + ".";
	}
}

(Coins as { Transaction: typeof Transaction }).Transaction = Transaction;

const TransactionClass = Transaction;

export namespace Coins
{
	export type Transaction = InstanceType<typeof TransactionClass>;
}
