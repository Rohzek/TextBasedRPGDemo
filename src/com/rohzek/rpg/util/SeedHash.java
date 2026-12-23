package com.rohzek.rpg.util;

import java.nio.charset.StandardCharsets;

/**
 * Word seeds: turns a seed string into the {@code long} {@link Rng}
 * is seeded with, so a run can be shared as {@code --seed Meadowhelm}
 * instead of a number nobody remembers.
 *
 * <p>The hash is FNV-1a 64-bit over the UTF-8 bytes of the trimmed
 * string: start from the offset basis {@code 0xcbf29ce484222325},
 * then for each byte XOR it in and multiply by the prime
 * {@code 0x100000001b3} (overflow wraps, as Java {@code long}
 * arithmetic does). The result is read as a signed 64-bit value.
 * The TypeScript port ({@code util/SeedHash.ts}) implements the
 * identical algorithm, so the same word seeds the same run in both
 * versions -- the vectors in {@code SeedHashTest} pin that down.
 *
 * <p>{@link #parseSeed(String)} is the front door for user input:
 * a string that parses as a Java {@code long} keeps its numeric
 * value (negative included, so old numeric seeds are unchanged);
 * anything else -- words, or numbers too big for a {@code long} --
 * is hashed.
 */
public final class SeedHash
{
	private static final long OFFSET_BASIS = 0xcbf29ce484222325L;
	private static final long PRIME = 0x100000001b3L;

	private SeedHash()
	{
	}

	/**
	 * Hash a word (or any non-numeric string) into a seed.
	 *
	 * @throws IllegalArgumentException if the string is null, empty,
	 *         or all whitespace
	 */
	public static long fromString(String text)
	{
		String trimmed = requireText(text);
		long hash = OFFSET_BASIS;
		for (byte b : trimmed.getBytes(StandardCharsets.UTF_8))
		{
			hash ^= b & 0xffL;
			hash *= PRIME;
		}
		return hash;
	}

	/**
	 * Parse a user-supplied seed: numeric strings that fit in a
	 * {@code long} keep their value; everything else hashes via
	 * {@link #fromString(String)}.
	 *
	 * @throws IllegalArgumentException if the string is null, empty,
	 *         or all whitespace
	 */
	public static long parseSeed(String text)
	{
		String trimmed = requireText(text);
		try
		{
			return Long.parseLong(trimmed);
		} catch (NumberFormatException notNumeric)
		{
			// A word, or a number too big for a long: hash it.
			return fromString(trimmed);
		}
	}

	private static String requireText(String text)
	{
		if (text == null || text.strip().isEmpty())
		{
			throw new IllegalArgumentException(
					"Seed can't be empty -- give a number or a word, e.g. --seed 42 or --seed Meadowhelm.");
		}
		return text.strip();
	}
}
