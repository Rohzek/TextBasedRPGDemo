import { Gear } from "./Gear.js";
import type { Item } from "./Item.js";
import { Items } from "./Items.js";

/**
 * An item lying on the floor where somebody discarded it (0.6.0
 * subset A). One record shape is shared by town tiles, the woods,
 * and dungeon rooms so charges survive the drop (an empty
 * waterskin stays 0/3 on the ground, too) and every store can
 * apply the same lifetime rule:
 *
 * - `droppedAtTick` / `expiresAtTick` are town-clock ticks
 *   (TownTime: 36 ticks = one full day cycle). A discard is
 *   guaranteed to persist at least one full day: it is only
 *   pruned once the clock moves strictly past `expiresAtTick`,
 *   which is set a full day after the drop. Dungeon rooms have
 *   no clock of their own; Exploration stamps the town tick when
 *   a town is attached (0 in isolated tests) and the record
 *   persists for the whole run in the .run save regardless.
 * - `source` is who dropped it (character name), for Skye's
 *   provenance when she gathers dungeon discards.
 *
 * Plain data only: every save (town.json, .run) stores these
 * objects as-is, and older saves simply have none.
 */
export interface DroppedItem {
  name: string;
  /** Remaining charges for charge-based gear; omitted otherwise. */
  charges?: number;
  droppedAtTick: number;
  expiresAtTick: number;
  /** Who dropped it ("" when unknown). */
  source: string;
}

/** Town-clock ticks in one full day cycle (see TownTime). */
export const DROPPED_PERSIST_TICKS = 36;

export class DroppedItems {
  private constructor() {}

  /** Record for an item being discarded at town tick `tick`. */
  static of(item: Item, tick: number, source: string): DroppedItem {
    const dropped: DroppedItem = {
      name: item.name,
      droppedAtTick: Math.max(0, Math.trunc(tick) || 0),
      expiresAtTick: Math.max(0, Math.trunc(tick) || 0)
        + DROPPED_PERSIST_TICKS,
      source,
    };
    if (item.charges != null) {
      dropped.charges = Math.max(0, Math.trunc(item.charges));
    }
    return dropped;
  }

  /** Rebuild the carried item, charges intact; null if unknown. */
  static toItem(dropped: DroppedItem): Item | null {
    const catalog = Items.byName(dropped.name);
    if (catalog == null || catalog === Items.NOTHING) {
      return null;
    }
    const item = catalog.copy();
    if (dropped.charges != null && item.charges != null) {
      item.charges = Math.max(0, Math.trunc(dropped.charges));
    }
    return item;
  }

  /** Display label, charges included ("Waterskin (0/3)"). */
  static label(dropped: DroppedItem): string {
    const item = DroppedItems.toItem(dropped);
    return item == null ? dropped.name : Gear.displayName(item);
  }

  /**
   * Worthless = no catalog value (the improvised rod, an empty
   * waterskin is still worth its 0.2 gp shell). Skye gathers
   * dungeon discards except these; nobody recovers a stick.
   */
  static isWorthless(name: string): boolean {
    const item = Items.byName(name);
    return item == null || item.value <= 0;
  }

  /** True once the clock is strictly past the guaranteed day. */
  static expired(dropped: DroppedItem, tick: number): boolean {
    return tick > dropped.expiresAtTick;
  }

  /** Drop expired records in place; returns how many were pruned. */
  static prune(list: DroppedItem[], tick: number): number {
    let removed = 0;
    for (let i = list.length - 1; i >= 0; i--) {
      if (DroppedItems.expired(list[i], tick)) {
        list.splice(i, 1);
        removed++;
      }
    }
    return removed;
  }

  /** Plain save record (camelCase, stored as-is everywhere). */
  static toJson(dropped: DroppedItem): Record<string, unknown> {
    const json: Record<string, unknown> = {
      name: dropped.name,
      droppedAtTick: dropped.droppedAtTick,
      expiresAtTick: dropped.expiresAtTick,
      source: dropped.source,
    };
    if (dropped.charges != null) {
      json["charges"] = dropped.charges;
    }
    return json;
  }

  /** Sanitize one untrusted save record; null when unusable. */
  static fromJson(value: unknown): DroppedItem | null {
    if (value == null || typeof value !== "object" || Array.isArray(value)) {
      return null;
    }
    const record = value as Record<string, unknown>;
    if (typeof record["name"] !== "string" || record["name"] === "") {
      return null;
    }
    const droppedAt = typeof record["droppedAtTick"] === "number"
      ? Math.max(0, Math.trunc(record["droppedAtTick"])) : 0;
    const dropped: DroppedItem = {
      name: record["name"],
      droppedAtTick: droppedAt,
      expiresAtTick: typeof record["expiresAtTick"] === "number"
        ? Math.max(droppedAt, Math.trunc(record["expiresAtTick"]))
        : droppedAt + DROPPED_PERSIST_TICKS,
      source: typeof record["source"] === "string" ? record["source"] : "",
    };
    if (typeof record["charges"] === "number") {
      dropped.charges = Math.max(0, Math.trunc(record["charges"]));
    }
    return dropped;
  }

  /** Sanitize a saved list (absent in older saves = empty). */
  static listFromJson(value: unknown): DroppedItem[] {
    if (!Array.isArray(value)) {
      return [];
    }
    const list: DroppedItem[] = [];
    for (const entry of value) {
      const dropped = DroppedItems.fromJson(entry);
      if (dropped != null) {
        list.push(dropped);
      }
    }
    return list;
  }
}
