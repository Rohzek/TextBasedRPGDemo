package com.rohzek.rpg.game;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

/**
 * "examine X" target matching, shared by town tiles and dungeon rooms.
 * Forgiving like the shop's name matching: exact alias wins, then
 * partial/word-overlap; several equally good matches are ambiguous and
 * the caller lists them so the player can be more specific.
 */
public final class Examine
{
	/** One examinable thing: display name, aliases, and its text. */
	public record Target(String name, List<String> aliases, String text)
	{
	}

	public enum Kind
	{
		FOUND, AMBIGUOUS, NONE
	}

	public record Result(Kind kind, Target target, List<Target> candidates)
	{
	}

	private Examine()
	{
	}

	public static Result match(List<Target> targets, String query)
	{
		String q = normalize(query);
		if (q.isEmpty())
		{
			return new Result(Kind.NONE, null, List.of());
		}
		// Exact alias/name match wins outright.
		for (Target target : targets)
		{
			for (String alias : allNames(target))
			{
				if (normalize(alias).equals(q))
				{
					return new Result(Kind.FOUND, target, List.of(target));
				}
			}
		}
		// Partial: alias contains the query, query contains the alias,
		// or every query word appears in the alias. Score by closeness.
		int best = 0;
		List<Target> bestTargets = new ArrayList<>();
		for (Target target : targets)
		{
			int score = 0;
			for (String alias : allNames(target))
			{
				String a = normalize(alias);
				if (a.contains(q) || q.contains(a))
				{
					score = Math.max(score, 2);
				} else if (wordsAllIn(q, a))
				{
					score = Math.max(score, 1);
				}
			}
			if (score > best)
			{
				best = score;
				bestTargets = new ArrayList<>(List.of(target));
			} else if (score == best && score > 0)
			{
				bestTargets.add(target);
			}
		}
		if (best == 0)
		{
			return new Result(Kind.NONE, null, List.of());
		}
		if (bestTargets.size() == 1)
		{
			return new Result(Kind.FOUND, bestTargets.get(0), bestTargets);
		}
		return new Result(Kind.AMBIGUOUS, null, bestTargets);
	}

	private static List<String> allNames(Target target)
	{
		List<String> names = new ArrayList<>();
		names.add(target.name());
		names.addAll(target.aliases());
		return names;
	}

	private static boolean wordsAllIn(String query, String alias)
	{
		for (String word : query.split(" "))
		{
			if (!alias.contains(word))
			{
				return false;
			}
		}
		return true;
	}

	/** Lowercase, drop articles/punctuation, collapse spaces. */
	public static String normalize(String text)
	{
		if (text == null)
		{
			return "";
		}
		String cleaned = text.toLowerCase(Locale.ROOT)
				.replaceAll("[^a-z0-9 ]", " ")
				.replaceAll("\\s+", " ")
				.trim();
		for (String article : new String[] { "the ", "a ", "an ", "at " })
		{
			if (cleaned.startsWith(article))
			{
				cleaned = cleaned.substring(article.length());
			}
		}
		return cleaned.trim();
	}
}
