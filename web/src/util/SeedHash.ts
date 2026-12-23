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
 */
const OFFSET_BASIS = 0xcbf29ce484222325n;
const PRIME = 0x100000001b3n;
const MASK64 = (1n << 64n) - 1n;
const LONG_MIN = -(1n << 63n);
const LONG_MAX = (1n << 63n) - 1n;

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
	const trimmed = s.trim();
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
}
