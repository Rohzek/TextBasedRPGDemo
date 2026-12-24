import type { MapCell, MapState } from "../util/GameIO.js";
import { Direction } from "./dungeon/Direction.js";
import type { Dungeon } from "./dungeon/Dungeon.js";
import { TownMap } from "./town/TownMap.js";

/**
 * Discovered-places map data (the MapState contract in
 * util/GameIO.ts): cells are ONLY places the character has
 * actually visited -- town tiles from visited_tiles, dungeon
 * rooms from the .run visited flag -- so the map never spoils
 * unexplored layout. Town landmarks are labeled; dungeon
 * start/boss are labeled only because their cells exist only
 * once discovered (the current room always counts).
 *
 * Mirrors Java MapView, including the ASCII rendering (the web
 * panel renders the cells; ascii() keeps parity testable).
 */
export class MapView {
  private constructor() {
  }

  private static townIcon(tileId: string): string {
    switch (tileId) {
    case "gate": return "G";
    case "bank": return "B";
    case "shop": return "S";
    case "inn": return "I";
    case "inn-room": return "R";
    case "spell-shop": return "*";
    case "church": return "+";
    case "graveyard": return "t";
    case "square": return "o";
    case "market": return "M";
    case "well": return "W";
    case "alley": return "a";
    case "mayor-hall": return "H";
    case "flower-garden": return "f";
    case "woods-edge": return "T";
    case "house-plot": case "home-garden": case "home-orchard": case "home-interior": return "h";
    case "shop-back-alley": case "spell-shop-back-alley": return "a";
    case "blacksmith": return "F";
    case "retrain-shop": return "w";
    default: return ".";
    }
  }

  /**
   * Town map: visited tiles only, landmarks labeled. Rooftops
   * share their building's cell: a visited roof adds an "up"
   * exit and a ^ to the building icon, and standing on a roof
   * makes that cell current, labeled "<building> -- Rooftop".
   */
  static town(townName: string, visitedTileIds: string[],
    currentTileId: string): MapState {
    const cells: MapCell[] = [];
    const currentTile = TownMap.byId(currentTileId);
    const currentBuilding = TownMap.buildingFor(currentTile);
    for (const tile of TownMap.TILES) {
      if (TownMap.isRoof(tile)) {
        continue; // folded into the building cell below
      }
      const roof = TownMap.roofFor(tile);
      const onRoof = currentBuilding === tile;
      const roofKnown = roof != null
        && (visitedTileIds.includes(roof.id) || onRoof);
      const current = tile.id === currentTileId || onRoof;
      // Migrated-in shops (Ben's forge, Wickhin's retraining
      // shop) announce themselves in town and their notice says
      // "check the map", so standing on any neighboring tile --
      // where you can plainly see the shopfront -- reveals them.
      // Without this, an existing town gained the shop in a cell
      // the player had never visited and the map showed nothing
      // (Velior, 0.6.0: Wickhin north of the woods edge).
      const shopSeen = (tile.id === "blacksmith"
          || tile.id === "retrain-shop")
        && [...TownMap.exits(tile).values()]
          .some((neighbor) => visitedTileIds.includes(neighbor.id));
      if (!current && !visitedTileIds.includes(tile.id) && !roofKnown
          && !shopSeen) {
        continue;
      }
      const exits: string[] = [];
      for (const direction of TownMap.exits(tile).keys()) {
        exits.push(direction.label);
      }
      // The inn room door is an exit from the inn tile even
      // though walking north never reaches it.
      if (tile === TownMap.INN && visitedTileIds.includes(TownMap.INN_ROOM.id)) {
        exits.unshift(Direction.NORTH.label);
      }
      if (roofKnown) {
        exits.push(onRoof ? "down" : "up");
      }
      cells.push({
        x: tile.x, y: tile.y,
        label: onRoof && roof != null ? roof.name : tile.name,
        icon: MapView.townIcon(tile.id) + (roofKnown ? "^" : ""),
        current, kind: onRoof ? "rooftop" : tile.id, exits,
      });
    }
    return { kind: "town", title: townName, cells };
  }

  /** Dungeon map: visited rooms only; start/boss labeled if found. */
  static dungeon(dungeon: Dungeon, currentRoomId: number): MapState {
    const cells: MapCell[] = [];
    for (const room of dungeon.rooms) {
      const current = room.id === currentRoomId;
      if (!current && !room.visited) {
        continue;
      }
      let label: string | undefined = undefined;
      let icon = ".";
      // Enemy state rides along whatever the icon: live = red,
      // dead = blue (0.6.0), boss room included, current room
      // included (the @ keeps the color via CSS border/glow).
      const enemyState = room.hasLiveEnemy() ? "live" as const
        : room.enemyName != null && room.enemyHp <= 0
          ? "dead" as const : undefined;
      if (room.id === dungeon.startId) {
        label = "Start";
        icon = "S";
      } else if (room.id === dungeon.bossId) {
        label = "Boss";
        icon = "B";
      } else if (room.npcPresent()) {
        icon = "N";
      } else if (enemyState === "live") {
        icon = "E";
      } else if (enemyState === "dead") {
        icon = "e";
      } else if (room.marked) {
        icon = "x";
        label = "Chalk mark";
      }
      const exits: string[] = [];
      for (const direction of Direction.values()) {
        if (room.exits.has(direction)) {
          exits.push(direction.label);
        }
      }
      const cell: MapCell = {
        x: room.x, y: room.y, icon, current,
        kind: room.kind.toLowerCase(), exits,
      };
      if (enemyState !== undefined) {
        cell.enemyState = enemyState;
      }
      if (label !== undefined) {
        cell.label = label;
      }
      cells.push(cell);
    }
    return { kind: "dungeon", title: "Dungeon floor " + dungeon.floor, cells };
  }

  /**
   * ASCII rendering (Java parity): one character per discovered
   * cell (@ = you), '-' / '|' connectors into discovered
   * neighbors, blanks everywhere undiscovered. North is up.
   */
  static ascii(state: MapState): string {
    let out = "Map -- " + state.title + " (discovered places only)";
    if (state.cells.length === 0) {
      return out + "\n  (nowhere discovered yet)";
    }
    let minX = Infinity;
    let maxX = -Infinity;
    let minY = Infinity;
    let maxY = -Infinity;
    const byPos = new Map<string, MapCell>();
    for (const cell of state.cells) {
      minX = Math.min(minX, cell.x);
      maxX = Math.max(maxX, cell.x);
      minY = Math.min(minY, cell.y);
      maxY = Math.max(maxY, cell.y);
      byPos.set(cell.x + "," + cell.y, cell);
    }
    const width = (maxX - minX) * 2 + 1;
    const height = (maxY - minY) * 2 + 1;
    const canvas: string[][] = [];
    for (let y = 0; y < height; y++) {
      canvas.push(new Array<string>(width).fill(" "));
    }
    for (const cell of state.cells) {
      const cx = (cell.x - minX) * 2;
      const cy = (cell.y - minY) * 2;
      canvas[cy][cx] = cell.current ? "@"
        : cell.icon == null || cell.icon === "" ? "." : cell.icon.charAt(0);
      if ((cell.exits ?? []).includes("east")
        && byPos.has((cell.x + 1) + "," + cell.y)) {
        canvas[cy][cx + 1] = "-";
      }
      if ((cell.exits ?? []).includes("south")
        && byPos.has(cell.x + "," + (cell.y + 1))) {
        canvas[cy + 1][cx] = "|";
      }
    }
    for (const row of canvas) {
      out += "\n  " + row.join("").replace(/\s+$/, "");
    }
    const legend: string[] = ["@ you"];
    if (state.cells.some((cell) => cell.enemyState === "live")) {
      legend.push("E live enemy (red)");
    }
    if (state.cells.some((cell) => cell.enemyState === "dead")) {
      legend.push("e dead enemy (blue)");
    }
    if (state.cells.some((cell) => (cell.icon ?? "").includes("^"))) {
      legend.push("^ rooftop (climb up)");
    }
    for (const cell of state.cells) {
      if (cell.label != null && cell.icon != null && cell.icon !== ".") {
        const entry = cell.icon + " " + cell.label;
        if (!legend.includes(entry)) {
          legend.push(entry);
        }
      }
    }
    out += "\n  " + legend.join("  ");
    return out;
  }
}
