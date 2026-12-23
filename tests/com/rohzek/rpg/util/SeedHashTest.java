package com.rohzek.rpg.util;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNotEquals;
import static org.junit.jupiter.api.Assertions.assertNull;
import static org.junit.jupiter.api.Assertions.assertThrows;
import static org.junit.jupiter.api.Assertions.assertTrue;

import org.junit.jupiter.api.Test;

/**
 * Word seeds: FNV-1a 64 over UTF-8 of the trimmed string. The
 * vectors here are the contract with the TypeScript port
 * ({@code util/SeedHash.ts}) -- the same word must seed the same
 * run in both versions, so these numbers must never change.
 */
class SeedHashTest
{
	@Test
	void knownWordVectors()
	{
		assertEquals(6303341755269134068L, SeedHash.fromString("Meadowhelm"));
		assertEquals(2880669123788409924L, SeedHash.fromString("rohzek"));
		assertEquals(5329040683625948585L, SeedHash.fromString("Erika"));
		// UTF-8 bytes, not UTF-16 code units: the é is two bytes.
		assertEquals(5253592154431032713L, SeedHash.fromString("café"));
	}

	@Test
	void numericStringsKeepTheirValue()
	{
		assertEquals(42L, SeedHash.parseSeed("42"));
		assertEquals(0L, SeedHash.parseSeed("0"));
		assertEquals(-42L, SeedHash.parseSeed("-42"));
		assertEquals(Long.MAX_VALUE, SeedHash.parseSeed("9223372036854775807"));
		assertEquals(Long.MIN_VALUE, SeedHash.parseSeed("-9223372036854775808"));
		assertEquals(42L, SeedHash.parseSeed("  42  "));
		// Hashing "42" as a word is a different seed entirely;
		// parseSeed must not do that to a numeric string.
		assertEquals(571532774284038691L, SeedHash.fromString("42"));
		assertNotEquals(SeedHash.fromString("42"), SeedHash.parseSeed("42"));
	}

	@Test
	void wordsHashThroughParseSeed()
	{
		assertEquals(6303341755269134068L, SeedHash.parseSeed("Meadowhelm"));
		assertEquals(SeedHash.fromString("two words"), SeedHash.parseSeed("two words"));
		assertEquals(SeedHash.fromString("42abc"), SeedHash.parseSeed("42abc"));
	}

	@Test
	void hugeNumbersHashInsteadOfFailing()
	{
		// One past each end of long range: not parseable, so hashed.
		assertEquals(-3643714059570755930L, SeedHash.parseSeed("99999999999999999999999"));
		assertEquals(6683965522375199174L, SeedHash.parseSeed("-9223372036854775809"));
		assertEquals(SeedHash.fromString("99999999999999999999999"),
				SeedHash.parseSeed("99999999999999999999999"));
	}

	@Test
	void trimmingAndCase()
	{
		assertEquals(SeedHash.fromString("Meadowhelm"), SeedHash.fromString("  Meadowhelm  "));
		assertEquals(SeedHash.parseSeed("Meadowhelm"), SeedHash.parseSeed("\tMeadowhelm\n"));
		// Case matters: a different word is a different run.
		assertEquals(-8602530266459578348L, SeedHash.fromString("meadowhelm"));
		assertNotEquals(SeedHash.fromString("Meadowhelm"), SeedHash.fromString("meadowhelm"));
	}

	@Test
	void emptySeedIsAFriendlyError()
	{
		for (String blank : new String[] { "", "   ", "\t\n" })
		{
			IllegalArgumentException fromString = assertThrows(IllegalArgumentException.class,
					() -> SeedHash.fromString(blank));
			assertTrue(fromString.getMessage().contains("empty"), fromString.getMessage());
			IllegalArgumentException parseSeed = assertThrows(IllegalArgumentException.class,
					() -> SeedHash.parseSeed(blank));
			assertTrue(parseSeed.getMessage().contains("empty"), parseSeed.getMessage());
		}
		assertThrows(IllegalArgumentException.class, () -> SeedHash.fromString(null));
		assertThrows(IllegalArgumentException.class, () -> SeedHash.parseSeed(null));
	}

	/**
	 * Word seed -> town name vectors. The TypeScript port asserts
	 * the identical table; change one side, change both.
	 */
	@Test
	void wordSeedNamesTheTown()
	{
		assertEquals("Meadowhelm", SeedHash.townNameFromSeed("Meadowhelm"));
		assertEquals("Meadowhelm", SeedHash.townNameFromSeed("meadowhelm"));
		assertEquals("Meadowhelm", SeedHash.townNameFromSeed("MEADOWHELM"));
		assertEquals("Meadowhelm", SeedHash.townNameFromSeed("  meadowhelm  "));
		assertEquals("Ember Fall", SeedHash.townNameFromSeed("Ember Fall"));
		assertEquals("Ember Fall", SeedHash.townNameFromSeed("ember   fall"));
		assertEquals("Ember-Fall", SeedHash.townNameFromSeed("ember-fall"));
		// Mixed case is typed with intent and preserved.
		assertEquals("McDonald", SeedHash.townNameFromSeed("McDonald"));
		assertEquals("MeadowHelm", SeedHash.townNameFromSeed("MeadowHelm"));
		assertEquals("O'Brien", SeedHash.townNameFromSeed("o'brien"));
		assertEquals("Don't", SeedHash.townNameFromSeed("don't"));
		assertEquals("Café", SeedHash.townNameFromSeed("café"));
		assertEquals("Abcdefghijklmnopqrstuvwx",
				SeedHash.townNameFromSeed("abcdefghijklmnopqrstuvwx"));
	}

	@Test
	void unsuitableSeedsDoNotNameTheTown()
	{
		// Numeric seeds keep the generated name, huge ones included.
		assertNull(SeedHash.townNameFromSeed("42"));
		assertNull(SeedHash.townNameFromSeed("-42"));
		assertNull(SeedHash.townNameFromSeed("99999999999999999999999"));
		assertNull(SeedHash.townNameFromSeed(null));
		assertNull(SeedHash.townNameFromSeed(""));
		assertNull(SeedHash.townNameFromSeed("   "));
		assertNull(SeedHash.townNameFromSeed("a"));
		// Symbols, digits, and stray punctuation seed the run but
		// do not get on the town sign.
		assertNull(SeedHash.townNameFromSeed("Meadowhelm!"));
		assertNull(SeedHash.townNameFromSeed("42abc"));
		assertNull(SeedHash.townNameFromSeed("meadow_helm"));
		assertNull(SeedHash.townNameFromSeed("-Meadowhelm"));
		assertNull(SeedHash.townNameFromSeed("Meadowhelm-"));
		assertNull(SeedHash.townNameFromSeed("ember--fall"));
		assertNull(SeedHash.townNameFromSeed("ember - fall"));
		// One past the 24-character cap.
		assertNull(SeedHash.townNameFromSeed("abcdefghijklmnopqrstuvwxy"));
	}
}
