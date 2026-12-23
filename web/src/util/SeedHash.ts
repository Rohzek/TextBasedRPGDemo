/**
 * Word seeds: any string can seed a run, identically in the Java
 * game (`util/SeedHash.java`) and here.
 *
 * Algorithm: FNV-1a 64-bit over the UTF-8 bytes of the trimmed
 * string. Offset basis 14695981039346656037 (0xcbf29ce484222325),
 * prime 1099511628211 (0x100000001b3), result interpreted as a
 * signed 64-bit long (bigint here, since it can exceed 2^53).
 *
 * Numeric strings that parse as a Java long keep their numeric
 * value (including negatives and a leading `+`); anything else --
 * words, decimals, numbers too big for a long -- hashes. Empty
 * input is a friendly error, not a crash: {@link parseSeed}
 * returns null for it and the caller shows the message.
 *
 * URL artifacts are normalized before hashing/naming
 * ({@link normalizeSeedInput}): `?seed=Velior/`,
 * `?seed=Velior%2F`, and double-encoded `?seed=Velior%252F`
 * are all the seed "Velior" - a trailing slash copied from
 * the address bar must not seed a different run or lose the
 * town name. The raw FNV hash ({@link seedFromString}) is
 * unchanged; normalization happens in parseSeed /
 * townNameFromSeed / the launch-param and share-link helpers.
 *
 * A word seed can also name a brand-new town:
 * {@link townNameFromSeed} turns `?seed=Meadowhelm` into the town
 * name "Meadowhelm" when (and only when) a fresh town is created.
 * An existing town is never renamed by a seed, and numeric seeds
 * keep the generated name. The Java game implements the identical
 * rules; the vectors in the tests pin both sides down.
 */
const OFFSET_BASIS = 0xcbf29ce484222325n;
const PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;
const LONG_MIN = -(1n << 63n);
const LONG_MAX = (1n << 63n) - 1n;

/**
 * Normalize a seed as it arrives from a URL (or any player
 * input): trim, peel percent-encoding layers left over from
 * copy/paste (`Velior%2F`, double-encoded `Velior%252F`,
 * `%56elior`), and drop trailing slashes (`Velior/`). Inner
 * characters are untouched; malformed percent sequences are
 * left as typed. Empty result means no seed.
 */
export function normalizeSeedInput(text: string): string
{
	let normalized = text.trim();
	for (let layer = 0; layer < 3; layer++)
	{
		if (!/%[0-9a-fA-F]{2}/.test(normalized))
		{
			break;
		}
		try
		{
			const decoded = decodeURIComponent(normalized);
			if (decoded === normalized)
			{
				break;
			}
			normalized = decoded.trim();
		}
		catch
		{
			break;
		}
	}
	return normalized.replace(/\/+$/, "").trim();
}

/** FNV-1a 64-bit hash of the trimmed string, as a signed 64-bit bigint. */
export function seedFromString(s: string): bigint
{
	let hash = OFFSET_BASIS;
	for (const byte of new TextEncoder().encode(s.trim()))
	{
		hash ^= BigInt(byte);
		hash = (hash * PRIME) & MASK64;
	}
	return BigInt.asIntN(64, hash);
}

/**
 * Parse a player-typed seed (URL `?seed=`, `--seed`, seed prompt):
 * a Java-long numeric string keeps its value, anything else is
 * hashed with {@link seedFromString}. Returns null for empty /
 * whitespace-only input so the caller can ask again politely.
 */
export function parseSeed(s: string): bigint | null
{
	const trimmed = normalizeSeedInput(s);
	if (trimmed === "")
	{
		return null;
	}
	if (/^[+-]?\d+$/.test(trimmed))
	{
		const value = BigInt(trimmed);
		if (value >= LONG_MIN && value <= LONG_MAX)
		{
			return value;
		}
		// Too big for a Java long: fall through and hash it.
	}
	return seedFromString(trimmed);
}

/**
 * The town name a word seed asks for, or null when the seed should
 * not name the town (numeric seed, or a word that does not look
 * like a place name -- it still seeds the run via {@link parseSeed},
 * it just does not get on the sign).
 *
 * Rules, identical in the Java game: whitespace is trimmed and
 * collapsed; the result must be 2-24 characters of letters, spaces,
 * hyphens, and apostrophes, starting and ending with a letter, with
 * no doubled or space-adjacent punctuation. Capitalization: a
 * segment (split on spaces/hyphens) typed in mixed case is
 * preserved as typed ("McDonald", "MeadowHelm"); an all-lower or
 * all-upper segment is title-cased ("meadowhelm"/"MEADOWHELM" ->
 * "Meadowhelm", "ember fall" -> "Ember Fall",
 * "o'brien" -> "O'Brien").
 */
export function townNameFromSeed(text: string | null | undefined): string | null
{
	if (text == null)
	{
		return null;
	}
	const collapsed = normalizeSeedInput(text)
		.replace(/\s+/g, " ").replace(/\u2019/g, "'");
	if (collapsed.length < 2 || collapsed.length > 24)
	{
		return null;
	}
	// Numeric seeds (including numbers too big for a long) never
	// name the town; the generated name stands.
	if (/^[+-]?[0-9]+$/.test(collapsed))
	{
		return null;
	}
	const chars = [...collapsed];
	let letters = 0;
	for (const ch of chars)
	{
		if (/\p{L}/u.test(ch))
		{
			letters++;
		}
		else if (ch !== " " && ch !== "-" && ch !== "'")
		{
			return null;
		}
	}
	if (letters < 2 || !/\p{L}/u.test(chars[0])
			|| !/\p{L}/u.test(chars[chars.length - 1]))
	{
		return null;
	}
	// No doubled punctuation, none hugging a space.
	for (let i = 1; i < collapsed.length; i++)
	{
		const prev = collapsed[i - 1];
		const here = collapsed[i];
		const prevPunct = prev === "-" || prev === "'";
		const herePunct = here === "-" || here === "'";
		if ((prevPunct && (herePunct || here === " "))
				|| (herePunct && prev === " "))
		{
			return null;
		}
	}
	return collapsed.split(/([ -])/).map((part) =>
		part === " " || part === "-" ? part : titleSegment(part)).join("");
}

/** One space/hyphen-delimited segment, capitalized per the rules. */
function titleSegment(segment: string): string
{
	const chars = [...segment];
	const hasUpper = chars.some((ch) => ch.toUpperCase() === ch
		&& ch.toLowerCase() !== ch);
	const hasLower = chars.some((ch) => ch.toLowerCase() === ch
		&& ch.toUpperCase() !== ch);
	if (hasUpper && hasLower)
	{
		// Typed with intent ("McDonald"): keep it exactly.
		return segment;
	}
	return chars.map((ch, index) =>
		// First letter up; also the letter after a leading
		// apostrophe segment ("o'brien" -> "O'Brien", but
		// "don't" -> "Don't", not "Don'T").
		index === 0 || (index === 2 && chars[1] === "'")
			? ch.toUpperCase() : ch.toLowerCase()).join("");
}

/**
 * Class-shaped alias mirroring Java's `SeedHash.fromString(String)`,
 * for callers that prefer the Java spelling.
 */
export class SeedHash
{
	private constructor()
	{
	}

	static fromString(s: string): bigint
	{
		return seedFromString(s);
	}

	static seedFromString(s: string): bigint
	{
		return seedFromString(s);
	}

	static parse(s: string): bigint | null
	{
		return parseSeed(s);
	}

	static parseSeed(s: string): bigint | null
	{
		return parseSeed(s);
	}

	static townNameFromSeed(s: string | null | undefined): string | null
	{
		return townNameFromSeed(s);
	}

	static normalizeSeedInput(s: string): string
	{
		return normalizeSeedInput(s);
	}
}
