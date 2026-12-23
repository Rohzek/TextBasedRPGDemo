package com.rohzek.rpg.game.dungeon;

import java.util.ArrayList;
import java.util.List;
import java.util.Locale;

import com.rohzek.rpg.RPGGame;
import com.rohzek.rpg.game.Combat;
import com.rohzek.rpg.game.character.Character;
import com.rohzek.rpg.game.character.Money;
import com.rohzek.rpg.game.enemies.Enemies;
import com.rohzek.rpg.game.enemies.Enemy;
import com.rohzek.rpg.game.enemies.EnemyFactory;
import com.rohzek.rpg.game.enemies.actions.EAction;
import com.rohzek.rpg.game.items.Item;
import com.rohzek.rpg.game.items.ItemPotion;
import com.rohzek.rpg.game.items.Items;
import com.rohzek.rpg.game.items.Weapon;
import com.rohzek.rpg.util.GameIO;
import com.rohzek.rpg.util.Rng;
import com.rohzek.rpg.util.Typewriter;
import com.rohzek.rpg.util.savegame.RunSave;

/**
 * Zork-style dungeon exploration: detailed room descriptions, a
 * contextual action list, and free-text commands (see
 * {@link CommandParser}). All state lives in the {@link Dungeon} rooms
 * plus the character, autosaved to the .run file on every change, so
 * quitting or EOF mid-run resumes exactly here.
 */
public class Exploration
{
	public enum Result
	{
		/** Beat the boss and left; loot banked by the caller. */
		LEFT,
		/** Permadeath; caller deletes the saves. */
		DIED,
		/** Save-and-quit (or EOF); run save is current. */
		QUIT_SAVED
	}

	private final GameIO io;
	private final Character character;
	private Dungeon dungeon;
	private int currentRoomId;
	private int previousRoomId;
	private boolean bossDefeated;

	public Exploration(GameIO io, Character character, Dungeon dungeon)
	{
		this(io, character, dungeon, dungeon.startId, dungeon.startId, false);
	}

	public Exploration(GameIO io, Character character, Dungeon dungeon, int currentRoomId,
			int previousRoomId, boolean bossDefeated)
	{
		this.io = io;
		this.character = character;
		this.dungeon = dungeon;
		this.currentRoomId = currentRoomId;
		this.previousRoomId = previousRoomId;
		this.bossDefeated = bossDefeated;
	}

	public Dungeon dungeon()
	{
		return this.dungeon;
	}

	public boolean bossDefeated()
	{
		return this.bossDefeated;
	}

	private Room current()
	{
		return this.dungeon.room(this.currentRoomId);
	}

	private void autosave()
	{
		RunSave.of(this.character, this.dungeon, this.currentRoomId, this.previousRoomId,
				this.bossDefeated).write();
	}

	public Result run()
	{
		Room room = current();
		room.visited = true;
		this.character.deepestFloor = Math.max(this.character.deepestFloor, this.dungeon.floor);
		autosave();
		describeRoom(room, true);

		while (true)
		{
			Typewriter.Type("\nWhat would you like to do?");
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return Result.QUIT_SAVED;
			}
			CommandParser.Command command = CommandParser.parse(input);
			Result result = handle(command);
			if (result != null)
			{
				return result;
			}
		}
	}

	/** Returns a Result when the run ends, else null to keep exploring. */
	private Result handle(CommandParser.Command command)
	{
		Room room = current();
		switch (command.type)
		{
		case EMPTY:
			return null;
		case LOOK:
			describeRoom(room, true);
			return null;
		case SEARCH:
			return search(room);
		case WALK:
			return walk(command.argument);
		case TAKE:
			take(room, command.argument);
			autosave();
			return null;
		case USE:
			return use(room, command);
		case TALK:
			talk(room);
			autosave();
			return null;
		case FIGHT:
			return fight(room);
		case INVENTORY:
			printInventory(this.character);
			return null;
		case CHARACTER:
			printCharacter(this.character);
			return null;
		case EQUIP:
			equip(command.argument);
			autosave();
			return null;
		case UNEQUIP:
			Typewriter.Type(this.character.inventory.unequip(command.argument));
			this.character.recalculateAC();
			autosave();
			return null;
		case HELP:
			printHelp();
			return null;
		case SAVE:
			autosave();
			Typewriter.Type("Run saved. You can quit and resume this dungeon later.");
			return null;
		case QUIT:
			autosave();
			Typewriter.Type("You make camp in the dark and rest. (Run saved; resume it from the title.)");
			return Result.QUIT_SAVED;
		case DESCEND:
			return descend(room);
		case LEAVE:
			return leave(room);
		default:
			Typewriter.Type("I don't understand \"" + command.argument
					+ "\". Try one of these: " + actionList(room));
			return null;
		}
	}

	// ------------------------------------------------------------------
	// Room presentation
	// ------------------------------------------------------------------

	private void describeRoom(Room room, boolean full)
	{
		io.setTitle("RPG " + RPGGame.VERSION + " -- Floor " + this.dungeon.floor + " -- "
				+ this.character.name + " HP: " + this.character.health.current + "/"
				+ this.character.health.max);
		Typewriter.Type("\n-- Floor " + this.dungeon.floor + " --");
		Typewriter.Type(room.description);
		if (room.hasLiveEnemy() && !room.mimic)
		{
			Typewriter.Type(room.boss ? room.enemyName + " rises to meet you!"
					: "A " + room.enemyName.toLowerCase(Locale.ROOT) + " lurks here, watching you.");
		}
		if (room.npcName != null)
		{
			Typewriter.Type("Here you see " + room.npcName + ".");
		}
		if (!room.lootItems.isEmpty() || room.lootCopper > 0)
		{
			List<String> visible = new ArrayList<>(room.lootItems);
			if (room.lootCopper > 0)
			{
				visible.add(Money.describeCopper(room.lootCopper) + " in loose coins");
			}
			Typewriter.Type("You can see: " + String.join(", ", visible) + ".");
		}
		List<String> exits = new ArrayList<>();
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				exits.add(direction.label);
			}
		}
		Typewriter.Type("Exits: " + String.join(", ", exits) + ".");
		if (full)
		{
			Typewriter.Type("Actions: " + actionList(room));
		}
	}

	private String actionList(Room room)
	{
		List<String> actions = new ArrayList<>();
		actions.add("look around");
		actions.add("search");
		if (room.hasLiveEnemy() && !room.mimic)
		{
			actions.add("fight");
		}
		if (room.feature != null && !room.featureResolved)
		{
			actions.add(room.feature.equals("chest") ? "open chest" : "use <item> on " + room.feature);
		}
		if (room.npcName != null)
		{
			actions.add("talk");
		}
		if (!room.lootItems.isEmpty() || room.lootCopper > 0)
		{
			actions.add("take <item>");
		}
		List<String> exits = new ArrayList<>();
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				exits.add(direction.label);
			}
		}
		actions.add("walk " + String.join("/", exits));
		if (this.bossDefeated && room.kind == Room.Kind.BOSS)
		{
			actions.add("descend");
			actions.add("leave");
		}
		actions.add("inventory");
		actions.add("help");
		actions.add("save");
		actions.add("quit");
		return String.join(", ", actions);
	}

	private void printHelp()
	{
		Typewriter.Type("\nCommands:");
		Typewriter.Type("  look / look around     describe the room again");
		Typewriter.Type("  search                 hunt for hidden loot or secrets");
		Typewriter.Type("  walk north (or n)      move; go/move and bare directions work too");
		Typewriter.Type("  take <item>            pick up visible loot (take all works)");
		Typewriter.Type("  use <item>             drink a potion, etc.");
		Typewriter.Type("  use <item> on <thing>  interact with a room feature");
		Typewriter.Type("  open chest             ...carefully. Some chests bite.");
		Typewriter.Type("  talk                   speak with whoever is here");
		Typewriter.Type("  fight                  start combat with the room's enemy");
		Typewriter.Type("  inventory / character  your pack, purse, and stats");
		Typewriter.Type("  equip <item>           wield/wear something from your pack");
		Typewriter.Type("  unequip <item>         put it back in your pack");
		Typewriter.Type("  descend / leave        after the boss: go deeper, or bank your loot");
		Typewriter.Type("  save / quit            save the run and stop; resume later");
		Typewriter.Type("\nDeath is permanent. Leaving is only possible after the boss.");
	}

	// ------------------------------------------------------------------
	// Movement and combat
	// ------------------------------------------------------------------

	private Result walk(String argument)
	{
		Direction direction = Direction.parse(argument.replace("the ", "").trim());
		if (direction == null)
		{
			Typewriter.Type("Walk which way? (" + exitLabels(current()) + ")");
			return null;
		}
		Room next = this.dungeon.neighbor(current(), direction);
		if (next == null)
		{
			Typewriter.Type("There's no exit to the " + direction.label + ".");
			return null;
		}
		this.previousRoomId = this.currentRoomId;
		this.currentRoomId = next.id;
		next.visited = true;
		autosave();
		describeRoom(next, true);
		return null;
	}

	private String exitLabels(Room room)
	{
		List<String> exits = new ArrayList<>();
		for (Direction direction : Direction.values())
		{
			if (room.exits.contains(direction))
			{
				exits.add(direction.label);
			}
		}
		return String.join(", ", exits);
	}

	private Result fight(Room room)
	{
		if (!room.hasLiveEnemy() || room.mimic)
		{
			Typewriter.Type("There's nothing here to fight.");
			return null;
		}
		return combat(room);
	}

	private Result combat(Room room)
	{
		Enemy enemy = reconstructEnemy(room);
		Combat.Outcome outcome = new Combat(io, this.character).Encounter(enemy);
		room.enemyHp = Math.max(0, enemy.hp);
		switch (outcome)
		{
		case VICTORY:
			room.enemyHp = 0;
			if (room.boss)
			{
				this.bossDefeated = true;
				autosave();
				return bossChoice(room);
			}
			autosave();
			describeRoom(room, true);
			return null;
		case DEFEAT:
			return Result.DIED;
		case FLED:
			autosave();
			if (this.previousRoomId != this.currentRoomId)
			{
				int fledFrom = this.currentRoomId;
				this.currentRoomId = this.previousRoomId;
				this.previousRoomId = fledFrom;
				current().visited = true;
				autosave();
				Typewriter.Type("You flee back the way you came. The "
						+ room.enemyName.toLowerCase(Locale.ROOT) + " remains behind you.");
				describeRoom(current(), true);
			} else
			{
				Typewriter.Type("There's nowhere to flee to!");
				describeRoom(room, true);
			}
			return null;
		default:
			autosave();
			return Result.QUIT_SAVED;
		}
	}

	/** Rebuild the live Enemy from the room's stored state. */
	static Enemy reconstructEnemy(Room room)
	{
		Enemy base = Enemies.KOBOLD;
		for (Enemy candidate : Enemies.ENEMIES)
		{
			if (candidate.name.equalsIgnoreCase(room.enemyBaseName))
			{
				base = candidate;
			}
		}
		Enemy enemy = base.copy();
		enemy.name = room.enemyName;
		enemy.baseName = room.enemyBaseName;
		enemy.hp = room.enemyHp;
		enemy.ac = room.enemyAc;
		enemy.xp = room.enemyXp;
		enemy.actions = new ArrayList<>();
		for (String entry : room.enemyActions)
		{
			String[] parts = entry.split("\\|", 2);
			for (EAction action : base.actions)
			{
				if (action.name.equals(parts[0]))
				{
					EAction copy = action.copy();
					copy.hit = parts.length > 1 ? parts[1] : action.hit;
					enemy.actions.add(copy);
				}
			}
		}
		if (enemy.actions.isEmpty())
		{
			enemy.actions = base.actions;
		}
		enemy.inventory = new com.rohzek.rpg.game.character.Inventory();
		for (String itemName : room.enemyLootItems)
		{
			Item item = Items.byName(itemName);
			if (item != null)
			{
				enemy.inventory.items.add(item.copy());
			}
		}
		Money.setFromCopper(enemy.inventory, room.enemyLootCopper);
		return enemy;
	}

	private Result bossChoice(Room room)
	{
		while (true)
		{
			Typewriter.Type("\nThe boss is dead. The way deeper yawns open, and the way out is yours.");
			Typewriter.Type("[descend / leave / stay and explore]");
			String input = io.readLine();
			if (input == null)
			{
				autosave();
				return Result.QUIT_SAVED;
			}
			String choice = input.trim().toLowerCase(Locale.ROOT);
			if (choice.startsWith("descend") || choice.equals("down") || choice.equals("deeper"))
			{
				return descend(room);
			}
			if (choice.startsWith("leave") || choice.equals("out") || choice.equals("exit"))
			{
				return Result.LEFT;
			}
			if (choice.startsWith("stay") || choice.startsWith("explore") || choice.equals("look"))
			{
				describeRoom(room, true);
				return null;
			}
			Typewriter.Type("Descend, leave, or stay and explore?");
		}
	}

	private Result descend(Room room)
	{
		if (!this.bossDefeated || room.kind != Room.Kind.BOSS)
		{
			Typewriter.Type("The way deeper is sealed until the boss of this floor is dead.");
			return null;
		}
		int nextFloor = this.dungeon.floor + 1;
		int heal = Math.max(1, this.character.health.max / 4);
		int before = this.character.health.current;
		this.character.health.Restore(heal);
		Typewriter.Type("\nYou rest a moment on the stairs, recovering "
				+ (this.character.health.current - before) + " HP, then descend to floor "
				+ nextFloor + ".");
		long nextSeed = this.dungeon.seed * 31L + nextFloor * 1000003L;
		this.dungeon = Dungeon.generate(nextSeed, nextFloor);
		this.currentRoomId = this.dungeon.startId;
		this.previousRoomId = this.dungeon.startId;
		this.bossDefeated = false;
		this.character.deepestFloor = Math.max(this.character.deepestFloor, nextFloor);
		current().visited = true;
		autosave();
		describeRoom(current(), true);
		return null;
	}

	private Result leave(Room room)
	{
		if (!this.bossDefeated)
		{
			Typewriter.Type("The entrance sealed behind you. The only way out is through the boss.");
			return null;
		}
		if (room.kind != Room.Kind.BOSS)
		{
			Typewriter.Type("The way out is through the boss chamber.");
			return null;
		}
		return Result.LEFT;
	}

	// ------------------------------------------------------------------
	// Searching, taking, using
	// ------------------------------------------------------------------

	private Result search(Room room)
	{
		if (room.feature != null && room.feature.equals("chest") && room.mimic && !room.featureResolved)
		{
			if (Rng.nextInt(100) < 50)
			{
				Typewriter.Type("You peer at the chest... and notice teeth along the lid's edge. "
						+ "That is not a chest.");
			} else
			{
				Typewriter.Type("The chest looks ordinary. Probably.");
			}
			room.searched = true;
			autosave();
			return null;
		}
		boolean hasHidden = !room.hiddenItems.isEmpty() || room.hiddenCopper > 0;
		int chance = 65 + this.character.stats.core.GetWisdomMod() * 5 - (room.searched ? 20 : 0);
		chance = Math.max(20, Math.min(90, chance));
		room.searched = true;
		if (hasHidden && Rng.nextInt(100) < chance)
		{
			revealHidden(room, "Searching carefully, you find:");
		} else if (hasHidden)
		{
			Typewriter.Type("You search the room but find nothing. (Something might still be here...)");
		} else if (Rng.nextInt(100) < 15)
		{
			int coins = 10 + Rng.nextInt(40) * this.dungeon.floor;
			room.lootCopper += coins;
			Typewriter.Type("Tucked in a crack, you find " + Money.describeCopper(coins) + " in old coins.");
		} else
		{
			Typewriter.Type("You search the room and find nothing of value.");
		}
		autosave();
		return null;
	}

	private void revealHidden(Room room, String intro)
	{
		List<String> found = new ArrayList<>(room.hiddenItems);
		room.lootItems.addAll(room.hiddenItems);
		room.hiddenItems.clear();
		if (room.hiddenCopper > 0)
		{
			found.add(Money.describeCopper(room.hiddenCopper) + " in coins");
			room.lootCopper += room.hiddenCopper;
			room.hiddenCopper = 0;
		}
		Typewriter.Type(intro + " " + String.join(", ", found) + ".");
	}

	private void take(Room room, String argument)
	{
		String wanted = argument.replaceFirst("^the ", "").trim();
		if (room.lootItems.isEmpty() && room.lootCopper == 0)
		{
			Typewriter.Type("There's nothing here to take.");
			return;
		}
		if (wanted.isEmpty() || wanted.equals("all") || wanted.equals("everything"))
		{
			for (String itemName : room.lootItems)
			{
				Item item = Items.byName(itemName);
				if (item != null)
				{
					this.character.inventory.items.add(item.copy());
					Typewriter.Type("Taken: " + item.name);
				}
			}
			room.lootItems.clear();
			if (room.lootCopper > 0)
			{
				Money.add(this.character.inventory, room.lootCopper);
				Typewriter.Type("Taken: " + Money.describeCopper(room.lootCopper) + ".");
				room.lootCopper = 0;
			}
			return;
		}
		if ((wanted.contains("coin") || wanted.contains("gold") || wanted.contains("money"))
				&& room.lootCopper > 0)
		{
			Money.add(this.character.inventory, room.lootCopper);
			Typewriter.Type("Taken: " + Money.describeCopper(room.lootCopper) + ".");
			room.lootCopper = 0;
			return;
		}
		List<Item> visible = new ArrayList<>();
		for (String itemName : room.lootItems)
		{
			Item item = Items.byName(itemName);
			if (item != null)
			{
				visible.add(item);
			}
		}
		Item found = Items.findIn(visible, wanted);
		if (found == null)
		{
			Typewriter.Type("You don't see \"" + argument + "\" here. Visible: "
					+ String.join(", ", room.lootItems) + ".");
			return;
		}
		room.lootItems.remove(found.name);
		this.character.inventory.items.add(found.copy());
		Typewriter.Type("Taken: " + found.name);
	}

	/**
	 * Feature interactions are data-driven in spirit: feature + item kind
	 * maps to weighted outcomes (treasure / nothing / noise / harm), so
	 * new interactions are content, and they port cleanly.
	 */
	private Result use(Room room, CommandParser.Command command)
	{
		String itemName = command.argument.replaceFirst("^the ", "").trim();
		String target = command.target == null ? null
				: command.target.replaceFirst("^the ", "").trim();

		// Using a feature directly: "use fountain", "open chest".
		if (target == null && room.feature != null
				&& (itemName.equals(room.feature) || itemName.isEmpty()))
		{
			return useFeature(room, null);
		}
		if (target != null && room.feature != null && target.contains(room.feature))
		{
			Item item = findCarried(itemName);
			if (item == null && !itemName.isEmpty())
			{
				Typewriter.Type("You aren't carrying \"" + command.argument + "\".");
				return null;
			}
			return useFeature(room, item);
		}
		if (target != null)
		{
			Typewriter.Type("There's no " + target + " here to use anything on.");
			return null;
		}

		// Plain "use <item>": potions, mostly.
		Item item = findCarried(itemName);
		if (item == null)
		{
			Typewriter.Type("You aren't carrying \"" + command.argument + "\".");
			return null;
		}
		if (item instanceof ItemPotion potion)
		{
			this.character.inventory.items.remove(potion);
			int hpBefore = this.character.health.current;
			int mpBefore = this.character.mana.current;
			potion.onUse(this.character);
			if (potion.type == ItemPotion.PotionType.HEALTH_POTION)
			{
				Typewriter.Type("You drink the " + potion.name + " and recover "
						+ (this.character.health.current - hpBefore) + " HP. ("
						+ this.character.health.current + "/" + this.character.health.max + ")");
			} else
			{
				Typewriter.Type("You drink the " + potion.name + " and recover "
						+ (this.character.mana.current - mpBefore) + " MP. ("
						+ this.character.mana.current + "/" + this.character.mana.max + ")");
			}
			autosave();
			return null;
		}
		Typewriter.Type("You can't think of a use for the " + item.name + " right now. "
				+ (room.feature != null ? "Try: use " + item.name.toLowerCase(Locale.ROOT)
						+ " on " + room.feature : ""));
		return null;
	}

	private Item findCarried(String name)
	{
		if (name == null || name.isBlank())
		{
			return null;
		}
		Item inPack = Items.findIn(this.character.inventory.items, name);
		if (inPack != null)
		{
			return inPack;
		}
		return Items.findIn(this.character.inventory.equipped(), name);
	}

	private Result useFeature(Room room, Item item)
	{
		String feature = room.feature;
		if (feature == null)
		{
			Typewriter.Type("There's nothing special here to interact with.");
			return null;
		}
		if (room.featureResolved)
		{
			Typewriter.Type("You've already dealt with the " + feature + ".");
			return null;
		}
		boolean weapon = item instanceof Weapon;
		int roll = Rng.nextInt(100);

		switch (feature)
		{
		case "chest":
			room.featureResolved = true;
			if (room.mimic && room.hasLiveEnemy())
			{
				Typewriter.Type("The chest lunges at you, lid snapping like jaws. It's a mimic!");
				room.mimic = false;
				return combat(room);
			}
			Typewriter.Type("You open the chest.");
			if (!room.hiddenItems.isEmpty() || room.hiddenCopper > 0)
			{
				revealHidden(room, "Inside:");
			} else
			{
				Typewriter.Type("Empty, except for dust and disappointment.");
			}
			break;
		case "cracked wall":
			if (!weapon)
			{
				Typewriter.Type("The crack is too narrow for fingers. A weapon might widen it: "
						+ "use <weapon> on cracked wall.");
				return null;
			}
			if (roll < 45)
			{
				room.featureResolved = true;
				Typewriter.Type("Your " + item.name + " strikes the crack and a stone clatters loose, "
						+ "exposing a hollow behind the wall.");
				revealHidden(room, "Hidden in the hollow:");
			} else if (roll < 80)
			{
				Typewriter.Type("You chip at the crack. Stone dust, nothing more. This time.");
			} else
			{
				Typewriter.Type("The blow rings through the dungeon like a bell...");
				autosave();
				return wanderingEnemy(room);
			}
			break;
		case "rubble pile":
		case "bones":
		case "shelves":
			if (roll < 70)
			{
				room.featureResolved = true;
				Typewriter.Type("You dig through the " + feature + ".");
				if (!room.hiddenItems.isEmpty() || room.hiddenCopper > 0)
				{
					revealHidden(room, "Buried there:");
				} else
				{
					Typewriter.Type("Nothing but dust and old sorrow.");
				}
			} else
			{
				Typewriter.Type("You sift the " + feature + " and find nothing. Yet.");
			}
			break;
		case "statue":
			if (weapon && roll < 35)
			{
				room.featureResolved = true;
				Typewriter.Type("Your blow cracks the statue's base, and something glints inside.");
				revealHidden(room, "Inside the base:");
			} else if (roll < 55)
			{
				int damage = Rng.roll("1d4");
				this.character.health.Remove(damage);
				Typewriter.Type("A cold pressure fills the room. The god, or whatever it was, "
						+ "does not approve. You take " + damage + " damage. ("
						+ this.character.health.current + "/" + this.character.health.max + " HP)");
				if (this.character.health.current < 1)
				{
					return Result.DIED;
				}
			} else
			{
				Typewriter.Type("The statue watches. Nothing happens.");
			}
			break;
		case "fountain":
			room.featureResolved = true;
			if (roll < 70)
			{
				int before = this.character.health.current;
				this.character.health.Restore(Rng.roll("1d6+2"));
				Typewriter.Type("You drink from the fountain. The water is cold and sweet; you recover "
						+ (this.character.health.current - before) + " HP.");
			} else
			{
				int damage = Rng.roll("1d4");
				this.character.health.Remove(damage);
				Typewriter.Type("The water is foul. You retch and take " + damage + " damage. ("
						+ this.character.health.current + "/" + this.character.health.max + " HP)");
				if (this.character.health.current < 1)
				{
					return Result.DIED;
				}
			}
			break;
		case "altar":
			if (Money.totalCopper(this.character.inventory) >= 1000)
			{
				Money.pay(this.character.inventory, 1000);
				room.featureResolved = true;
				int before = this.character.health.current;
				this.character.health.Restore(Math.max(1, this.character.health.max / 4));
				Typewriter.Type("You leave 10 gp on the altar. Warmth spreads through you; you recover "
						+ (this.character.health.current - before) + " HP.");
			} else
			{
				Typewriter.Type("The altar expects an offering of 10 gp. Your purse is too light.");
			}
			break;
		default:
			Typewriter.Type("Nothing happens.");
			break;
		}
		autosave();
		return null;
	}

	/** Noise attracted something. It fights in this room, then it's gone. */
	private Result wanderingEnemy(Room room)
	{
		Enemy enemy = EnemyFactory.randomEnemy(this.dungeon.floor, new java.util.Random(Rng.random().nextLong()));
		Typewriter.Type("Something heard that. A " + enemy.name.toLowerCase(Locale.ROOT)
				+ " comes to investigate!");
		Room ambush = new Room(-1, room.x, room.y);
		ambush.enemyName = enemy.name;
		ambush.enemyBaseName = enemy.baseName;
		ambush.enemyHp = enemy.hp;
		ambush.enemyMaxHp = enemy.hp;
		ambush.enemyAc = enemy.ac;
		ambush.enemyXp = enemy.xp;
		for (EAction action : enemy.actions)
		{
			ambush.enemyActions.add(action.name + "|" + action.hit);
		}
		Combat.Outcome outcome = new Combat(io, this.character).Encounter(enemy);
		if (outcome == Combat.Outcome.DEFEAT)
		{
			return Result.DIED;
		}
		if (outcome == Combat.Outcome.INPUT_ENDED)
		{
			autosave();
			return Result.QUIT_SAVED;
		}
		if (outcome == Combat.Outcome.FLED)
		{
			Typewriter.Type("You slip away into the dark.");
		}
		autosave();
		describeRoom(room, true);
		return null;
	}

	// ------------------------------------------------------------------
	// NPCs
	// ------------------------------------------------------------------

	private void talk(Room room)
	{
		if (room.npcName == null)
		{
			Typewriter.Type("There's no one here to talk to.");
			return;
		}
		Room boss = this.dungeon.bossRoom();
		String hint = bossHint(room, boss);
		switch (room.npcKind)
		{
		case "prisoner":
			Typewriter.Type("The prisoner rattles their chains. \"Please... the boss keeps the keys. "
					+ hint + " Take this, I hid it from them.\"");
			if (!room.npcTalked)
			{
				this.character.inventory.items.add(Items.LESSER_POTION_OF_HEALING.copy());
				Typewriter.Type("Received: Lesser Potion of Healing.");
			}
			break;
		case "pilgrim":
			Typewriter.Type("The pilgrim bows. \"The deep places test us all. " + hint + "\"");
			if (!room.npcTalked)
			{
				int before = this.character.health.current;
				this.character.health.Restore(Rng.roll("1d6+2"));
				Typewriter.Type("They share blessed water; you recover "
						+ (this.character.health.current - before) + " HP.");
			}
			break;
		case "ghost":
			Typewriter.Type("The ghost drifts closer. \"I died down here, you know. " + hint
					+ " Don't make my mistake: potions, friend. Always potions.\"");
			if (!room.npcTalked)
			{
				this.character.GainEXP(10 * this.dungeon.floor);
				Typewriter.Type("Their story teaches you something. (+" + (10 * this.dungeon.floor) + " XP)");
			}
			break;
		case "rival":
			Typewriter.Type("The rival adventurer grins. \"Race you to the boss. " + hint
					+ " Here, for luck.\"");
			if (!room.npcTalked)
			{
				int coins = 100 + Rng.nextInt(200);
				Money.add(this.character.inventory, coins);
				Typewriter.Type("Received: " + Money.describeCopper(coins) + ".");
			}
			break;
		default:
			Typewriter.Type("They nod at you. \"" + hint + "\"");
			break;
		}
		room.npcTalked = true;
	}

	private String bossHint(Room from, Room boss)
	{
		int dx = boss.x - from.x;
		int dy = boss.y - from.y;
		if (dx == 0 && dy == 0)
		{
			return "The boss is right here!";
		}
		StringBuilder hint = new StringBuilder("The boss's chamber lies ");
		if (dy < 0)
		{
			hint.append("north");
		} else if (dy > 0)
		{
			hint.append("south");
		}
		if (dx != 0)
		{
			if (dy != 0)
			{
				hint.append(" and ");
			}
			hint.append(dx > 0 ? "east" : "west");
		}
		hint.append(" of here, as the crow flies.");
		return hint.toString();
	}

	// ------------------------------------------------------------------
	// Shared displays (also used by the town menu)
	// ------------------------------------------------------------------

	public static void printInventory(Character character)
	{
		Typewriter.Type("\nPurse: " + Money.describe(character.inventory));
		List<Item> equipped = character.inventory.equipped();
		Typewriter.Type("Equipped: " + (equipped.isEmpty() ? "nothing" : joinNames(equipped))
				+ "  (AC " + character.recalculateAC() + ")");
		Typewriter.Type("Pack: " + (character.inventory.items.isEmpty() ? "empty"
				: joinNames(character.inventory.items)));
	}

	public static void printCharacter(Character character)
	{
		Typewriter.Type(character.toString());
		Typewriter.Type("AC: " + character.recalculateAC() + "  Weapon: "
				+ (character.inventory.mainHandWeapon() == null ? "fists"
						: character.inventory.mainHandWeapon().name)
				+ "  Deepest floor: " + character.deepestFloor);
		printInventory(character);
	}

	private static String joinNames(List<Item> items)
	{
		List<String> names = new ArrayList<>();
		for (Item item : items)
		{
			names.add(item.name);
		}
		return String.join(", ", names);
	}

	private void equip(String argument)
	{
		String wanted = argument.replaceFirst("^the ", "").trim();
		// "equip dagger off hand" / "equip shield offhand"
		boolean offHand = wanted.endsWith(" off hand") || wanted.endsWith(" offhand");
		if (offHand)
		{
			wanted = wanted.replaceAll(" off ?hand$", "").trim();
		}
		Item item = Items.findIn(this.character.inventory.items, wanted);
		if (item == null)
		{
			Typewriter.Type("You don't have \"" + argument + "\" in your pack.");
			return;
		}
		String message = offHand ? this.character.inventory.EquipOffHand(item)
				: this.character.inventory.equip(item);
		Typewriter.Type(message + " (AC " + this.character.recalculateAC() + ")");
	}
}
