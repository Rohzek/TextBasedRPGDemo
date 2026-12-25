import { Dice } from "../game/dice/Dice.js";
import type { DiceResult, GameIO } from "./GameIO.js";
import { Rng } from "./Rng.js";
import { Settings } from "./Settings.js";

/**
 * Player dice rolls (seasons/dice update). When the optional
 * dice popup is enabled and the front end supports it, the
 * player clicks to roll: the engine rolls at that click, the
 * popup animates and shows the exact faces/total, and Continue
 * returns that same total to the caller. Otherwise this is
 * exactly Rng.roll -- same generator, same sequence.
 */
let registeredIo: GameIO | null = null;
/** Front end for rolls raised without an io in hand (level-up). */
export function registerPlayerRollIo(io: GameIO | null): void {
  registeredIo = io;
}

export async function playerRoll(
  io: GameIO | null | undefined,
  label: string,
  notation: string,
): Promise<number> {
  io = io ?? registeredIo;
  if (!Settings.dicePopup || io?.rollDice == null) {
    return Rng.roll(notation);
  }
  const shape = Dice.Shape(notation);
  const result: DiceResult = await io.rollDice({
    label,
    notation,
    count: shape.count,
    size: shape.size,
    color: Settings.diceColor,
    roll: () => Rng.rollDetailed(notation),
  });
  return result.total;
}
