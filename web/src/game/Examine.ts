/**
 * "examine X" target matching, shared by town tiles and dungeon rooms.
 * Forgiving like the shop's name matching: exact alias wins, then
 * partial/word-overlap; several equally good matches are ambiguous and
 * the caller lists them so the player can be more specific.
 *
 * Target/Result mirror the Java records: constructed positionally,
 * read through accessor methods (target.name(), result.kind(), ...).
 */
export class Examine
{
	private constructor()
	{
	}

	public static match(targets: Examine.Target[], query: string): Examine.Result
	{
		const q = Examine.normalize(query);
		if (q === "")
		{
			return new Examine.Result(Examine.Kind.NONE, null, []);
		}
		// Exact alias/name match wins outright.
		for (const target of targets)
		{
			for (const alias of Examine.allNames(target))
			{
				if (Examine.normalize(alias) === q)
				{
					return new Examine.Result(Examine.Kind.FOUND, target, [target]);
				}
			}
		}
		// Partial: alias contains the query, query contains the alias,
		// or every query word appears in the alias. Score by closeness.
		let best = 0;
		let bestTargets: Examine.Target[] = [];
		for (const target of targets)
		{
			let score = 0;
			for (const alias of Examine.allNames(target))
			{
				const a = Examine.normalize(alias);
				if (a.includes(q) || q.includes(a))
				{
					score = Math.max(score, 2);
				} else if (Examine.wordsAllIn(q, a))
				{
					score = Math.max(score, 1);
				}
			}
			if (score > best)
			{
				best = score;
				bestTargets = [target];
			} else if (score === best && score > 0)
			{
				bestTargets.push(target);
			}
		}
		if (best === 0)
		{
			return new Examine.Result(Examine.Kind.NONE, null, []);
		}
		if (bestTargets.length === 1)
		{
			return new Examine.Result(Examine.Kind.FOUND, bestTargets[0], bestTargets);
		}
		return new Examine.Result(Examine.Kind.AMBIGUOUS, null, bestTargets);
	}

	private static allNames(target: Examine.Target): string[]
	{
		const names: string[] = [];
		names.push(target.name());
		names.push(...target.aliases());
		return names;
	}

	private static wordsAllIn(query: string, alias: string): boolean
	{
		for (const word of query.split(" "))
		{
			if (!alias.includes(word))
			{
				return false;
			}
		}
		return true;
	}

	/** Lowercase, drop articles/punctuation, collapse spaces. */
	public static normalize(text: string | null): string
	{
		if (text === null)
		{
			return "";
		}
		let cleaned = text.toLowerCase()
			.replace(/[^a-z0-9 ]/g, " ")
			.replace(/\s+/g, " ")
			.trim();
		for (const article of ["the ", "a ", "an ", "at "])
		{
			if (cleaned.startsWith(article))
			{
				cleaned = cleaned.substring(article.length);
			}
		}
		return cleaned.trim();
	}
}

export namespace Examine
{
	/** One examinable thing: display name, aliases, and its text. */
	export class Target
	{
		private readonly _name: string;
		private readonly _aliases: string[];
		private readonly _text: string;

		public constructor(name: string, aliases: string[], text: string)
		{
			this._name = name;
			this._aliases = aliases;
			this._text = text;
		}

		public name(): string
		{
			return this._name;
		}

		public aliases(): string[]
		{
			return this._aliases;
		}

		public text(): string
		{
			return this._text;
		}
	}

	export enum Kind
	{
		FOUND = "FOUND",
		AMBIGUOUS = "AMBIGUOUS",
		NONE = "NONE",
	}

	export class Result
	{
		private readonly _kind: Kind;
		private readonly _target: Target | null;
		private readonly _candidates: Target[];

		public constructor(kind: Kind, target: Target | null, candidates: Target[])
		{
			this._kind = kind;
			this._target = target;
			this._candidates = candidates;
		}

		public kind(): Kind
		{
			return this._kind;
		}

		public target(): Target | null
		{
			return this._target;
		}

		public candidates(): Target[]
		{
			return this._candidates;
		}
	}
}
