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
 *
 * <p>A word seed can also name a brand-new town:
 * {@link #townNameFromSeed(String)} turns {@code --seed Meadowhelm}
 * into the town name "Meadowhelm" when (and only when) a fresh town
 * is created. An existing town is never renamed by a seed, and
 * numeric seeds keep the generated name. The TypeScript port
 * implements the identical rules; the vectors in {@code SeedHashTest}
 * pin both sides down.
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

	/**
	 * The town name a word seed asks for, or {@code null} when the
	 * seed should not name the town (numeric seed, or a word that
	 * does not look like a place name -- it still seeds the run via
	 * {@link #parseSeed(String)}, it just does not get on the sign).
	 *
	 * <p>Rules, identical in the TypeScript port: whitespace is
	 * trimmed and collapsed; the result must be 2-24 characters of
	 * letters, spaces, hyphens, and apostrophes, starting and ending
	 * with a letter, with no doubled or space-adjacent punctuation.
	 * Capitalization: a segment (split on spaces/hyphens) typed in
	 * mixed case is preserved as typed ("McDonald", "MeadowHelm");
	 * an all-lower or all-upper segment is title-cased
	 * ("meadowhelm"/"MEADOWHELM" -&gt; "Meadowhelm",
	 * "ember fall" -&gt; "Ember Fall", "o'brien" -&gt; "O'Brien").
	 */
	public static String townNameFromSeed(String text)
	{
		if (text == null)
		{
			return null;
		}
		String collapsed = text.strip().replaceAll("\\s+", " ")
				.replace('\u2019', '\'');
		if (collapsed.length() < 2 || collapsed.length() > 24)
		{
			return null;
		}
		// Numeric seeds (including numbers too big for a long) never
		// name the town; the generated name stands.
		if (collapsed.matches("[+-]?[0-9]+"))
		{
			return null;
		}
		int letters = 0;
		for (int i = 0; i < collapsed.length();)
		{
			int cp = collapsed.codePointAt(i);
			if (Character.isLetter(cp))
			{
				letters++;
			}
			else if (cp != ' ' && cp != '-' && cp != '\'')
			{
				return null;
			}
			i += Character.charCount(cp);
		}
		if (letters < 2
				|| !Character.isLetter(collapsed.codePointAt(0))
				|| !Character.isLetter(
						collapsed.codePointBefore(collapsed.length())))
		{
			return null;
		}
		// No doubled punctuation, none hugging a space.
		for (int i = 1; i < collapsed.length(); i++)
		{
			char prev = collapsed.charAt(i - 1);
			char here = collapsed.charAt(i);
			boolean prevPunct = prev == '-' || prev == '\'';
			boolean herePunct = here == '-' || here == '\'';
			if ((prevPunct && (herePunct || here == ' '))
					|| (herePunct && prev == ' '))
			{
				return null;
			}
		}
		StringBuilder out = new StringBuilder();
		int segmentStart = 0;
		for (int i = 0; i <= collapsed.length(); i++)
		{
			if (i == collapsed.length() || collapsed.charAt(i) == ' '
					|| collapsed.charAt(i) == '-')
			{
				out.append(titleSegment(
						collapsed.substring(segmentStart, i)));
				if (i < collapsed.length())
				{
					out.append(collapsed.charAt(i));
				}
				segmentStart = i + 1;
			}
		}
		return out.toString();
	}

	/** One space/hyphen-delimited segment, capitalized per the rules. */
	private static String titleSegment(String segment)
	{
		boolean hasUpper = false;
		boolean hasLower = false;
		for (int i = 0; i < segment.length();)
		{
			int cp = segment.codePointAt(i);
			hasUpper |= Character.isUpperCase(cp);
			hasLower |= Character.isLowerCase(cp);
			i += Character.charCount(cp);
		}
		if (hasUpper && hasLower)
		{
			// Typed with intent ("McDonald"): keep it exactly.
			return segment;
		}
		StringBuilder out = new StringBuilder();
		int index = 0;
		for (int i = 0; i < segment.length(); index++)
		{
			int cp = segment.codePointAt(i);
			// First letter up; also the letter after a leading
			// apostrophe segment ("o'brien" -> "O'Brien", but
			// "don't" -> "Don't", not "Don'T").
			boolean capitalize = index == 0
					|| (index == 2 && segment.charAt(1) == '\'');
			out.appendCodePoint(capitalize
					? Character.toUpperCase(cp)
					: Character.toLowerCase(cp));
			i += Character.charCount(cp);
		}
		return out.toString();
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
