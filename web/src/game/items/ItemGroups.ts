import { Gear } from "./Gear.js";
import type { Item } from "./Item.js";

/**
 * Display grouping for duplicate items: one row/button per
 * identical stack, labelled "Name x#" (charges shown first when
 * they are part of the identity, e.g. "Healer's Kit (4 charges)
 * x2"). Grouping is presentation only -- the pack, storage, loot
 * pools, and saves keep one entry per physical item, and typed
 * commands still act on a single item.
 *
 * Two items stack only when every state that matters matches:
 * name, charges, value, weight, and the subclass fields (weapon
 * damage/type/handedness/off-hand/enchantment, armor AC/material/
 * slot, shield AC/material, potion type/level). Equipped gear is
 * never merged into a pack stack by callers: equipped rows stay
 * their own rows, so a worn Dagger and two packed Daggers read as
 * "Unequip Dagger" plus "Equip Dagger x2", never "Dagger x3".
 */
export interface ItemGroup {
  /** First item of the stack; the representative for commands. */
  item: Item;
  count: number;
  /** "Name", "Name x3", "Name (4 charges) x2". */
  label: string;
}

export interface NameGroup {
  name: string;
  count: number;
  label: string;
}

function stateKey(item: Item): string {
  const fields = item as unknown as Record<string, unknown>;
  const level = fields["level"] as { name?: unknown } | undefined;
  return [
    item.name,
    item.charges ?? "",
    item.value,
    item.weight,
    fields["damage"] ?? "",
    fields["handedness"] ?? "",
    fields["offhand"] ?? "",
    fields["type"] ?? "",
    fields["enchantment"] ?? "",
    fields["armorClass"] ?? "",
    fields["material"] ?? "",
    fields["slot"] ?? "",
    level?.name ?? "",
  ].join("|");
}

/** "Name x#" suffix helper: bare name for a single item. */
export function countedLabel(base: string, count: number): string {
  return count > 1 ? base + " x" + count : base;
}

/** Group items into identical stacks, first-seen order kept. */
export function groupItems(items: Item[]): ItemGroup[] {
  const groups: ItemGroup[] = [];
  const byKey = new Map<string, ItemGroup>();
  for (const item of items) {
    const key = stateKey(item);
    let group = byKey.get(key);
    if (group === undefined) {
      group = { item, count: 0, label: Gear.displayName(item) };
      byKey.set(key, group);
      groups.push(group);
    }
    group.count++;
    group.label = countedLabel(Gear.displayName(group.item), group.count);
  }
  return groups;
}

/** Group name-only stores (inn storage, loot pools, Skye stock). */
export function groupNames(names: string[]): NameGroup[] {
  const groups: NameGroup[] = [];
  const byName = new Map<string, NameGroup>();
  for (const name of names) {
    let group = byName.get(name);
    if (group === undefined) {
      group = { name, count: 0, label: name };
      byName.set(name, group);
      groups.push(group);
    }
    group.count++;
    group.label = countedLabel(name, group.count);
  }
  return groups;
}

/** Condensed one-line list: "Dagger x2, Rations x3, Torch". */
export function itemListText(items: Item[]): string {
  return groupItems(items).map((group) => group.label).join(", ");
}

/** Condensed one-line list for name-only stores. */
export function nameListText(names: string[]): string {
  return groupNames(names).map((group) => group.label).join(", ");
}
