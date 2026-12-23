package com.rohzek.rpg.game.dungeon;

import static org.junit.jupiter.api.Assertions.assertEquals;
import static org.junit.jupiter.api.Assertions.assertNull;

import org.junit.jupiter.api.Test;

import com.rohzek.rpg.game.dungeon.CommandParser.Type;

class CommandParserTest
{
	@Test
	void synonymsParse()
	{
		assertEquals(Type.LOOK, CommandParser.parse("look around").type);
		assertEquals(Type.LOOK, CommandParser.parse("l").type);
		assertEquals(Type.SEARCH, CommandParser.parse("search").type);
		assertEquals(Type.WALK, CommandParser.parse("walk north").type);
		assertEquals(Type.WALK, CommandParser.parse("go east").type);
		assertEquals(Type.WALK, CommandParser.parse("move south").type);
		assertEquals(Type.WALK, CommandParser.parse("west").type);
		assertEquals(Type.WALK, CommandParser.parse("n").type);
		assertEquals(Type.TAKE, CommandParser.parse("take dagger").type);
		assertEquals(Type.TAKE, CommandParser.parse("get all").type);
		assertEquals(Type.TALK, CommandParser.parse("talk to prisoner").type);
		assertEquals(Type.FIGHT, CommandParser.parse("attack").type);
		assertEquals(Type.INVENTORY, CommandParser.parse("inv").type);
		assertEquals(Type.CHARACTER, CommandParser.parse("stats").type);
		assertEquals(Type.EQUIP, CommandParser.parse("wear leather helmet").type);
		assertEquals(Type.HELP, CommandParser.parse("?").type);
		assertEquals(Type.SAVE, CommandParser.parse("save").type);
		assertEquals(Type.QUIT, CommandParser.parse("quit").type);
		assertEquals(Type.DESCEND, CommandParser.parse("descend").type);
		assertEquals(Type.LEAVE, CommandParser.parse("leave").type);
		assertEquals(Type.BACK, CommandParser.parse("back").type);
		assertEquals(Type.BACK, CommandParser.parse("go back").type);
		assertEquals(Type.BACK, CommandParser.parse("return").type);
		assertEquals(Type.SETTINGS, CommandParser.parse("settings").type);
		assertEquals(Type.SETTINGS, CommandParser.parse("text speed").type);
		assertEquals(Type.SETTINGS, CommandParser.parse("speed fast").type);
		assertEquals(Type.SETTINGS, CommandParser.parse("speed instant").type);
	}

	@Test
	void useSplitsItemAndTarget()
	{
		CommandParser.Command command = CommandParser.parse("use longsword on cracked wall");
		assertEquals(Type.USE, command.type);
		assertEquals("longsword", command.argument);
		assertEquals("cracked wall", command.target);

		command = CommandParser.parse("hit cracked wall with longsword");
		assertEquals("longsword", command.argument);
		assertEquals("cracked wall", command.target);

		command = CommandParser.parse("open chest");
		assertEquals(Type.USE, command.type);
		assertEquals("chest", command.target);

		command = CommandParser.parse("drink lesser potion of healing");
		assertEquals(Type.USE, command.type);
		assertNull(command.target);
	}

	@Test
	void unknownsAndEmptiesAreSafe()
	{
		assertEquals(Type.UNKNOWN, CommandParser.parse("xyzzy").type);
		assertEquals(Type.UNKNOWN, CommandParser.parse("dance a jig").type);
		assertEquals(Type.EMPTY, CommandParser.parse("").type);
		assertEquals(Type.EMPTY, CommandParser.parse("   ").type);
		assertEquals(Type.EMPTY, CommandParser.parse(null).type);
	}
}
