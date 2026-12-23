/**
 * Cardinal directions on the dungeon grid. North decreases y.
 * Java enum with fields -> class with static instances, so
 * Direction.NORTH.dx / .label / .opposite() work as in Java and
 * identity comparison (direction === Direction.NORTH) holds.
 * Iteration order is Java's ordinal order: NORTH, SOUTH, EAST, WEST
 * (EnumSet iteration order), exposed via Direction.values().
 */
export class Direction {
  static readonly NORTH = new Direction(0, -1, "north", "NORTH");
  static readonly SOUTH = new Direction(0, 1, "south", "SOUTH");
  static readonly EAST = new Direction(1, 0, "east", "EAST");
  static readonly WEST = new Direction(-1, 0, "west", "WEST");

  readonly dx: number;
  readonly dy: number;
  readonly label: string;
  /** Java enum constant name, e.g. "NORTH" (save-file shape). */
  readonly name: string;

  private constructor(dx: number, dy: number, label: string, name: string) {
    this.dx = dx;
    this.dy = dy;
    this.label = label;
    this.name = name;
  }

  opposite(): Direction {
    switch (this) {
      case Direction.NORTH:
        return Direction.SOUTH;
      case Direction.SOUTH:
        return Direction.NORTH;
      case Direction.EAST:
        return Direction.WEST;
      default:
        return Direction.EAST;
    }
  }

  /** Java Direction.values(): ordinal order. */
  static values(): Direction[] {
    return [Direction.NORTH, Direction.SOUTH, Direction.EAST, Direction.WEST];
  }

  /** Java Enum.valueOf(name), for save/load reconstruction. */
  static valueOf(name: string): Direction {
    for (const direction of Direction.values()) {
      if (direction.name === name) {
        return direction;
      }
    }
    throw new Error("No Direction constant: " + name);
  }

  toString(): string {
    return this.name;
  }

  /** Gson serializes the Java enum as its constant name. */
  toJSON(): string {
    return this.name;
  }

  /** Parse "north", "n", etc. Returns null for anything else. */
  static parse(text: string | null | undefined): Direction | null {
    if (text == null) {
      return null;
    }
    switch (text.trim().toLowerCase()) {
      case "north":
      case "n":
        return Direction.NORTH;
      case "south":
      case "s":
        return Direction.SOUTH;
      case "east":
      case "e":
        return Direction.EAST;
      case "west":
      case "w":
        return Direction.WEST;
      default:
        return null;
    }
  }
}
