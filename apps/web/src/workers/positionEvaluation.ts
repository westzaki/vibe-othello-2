import type { WasmPosition } from "@vibe-othello/wasm-core";

import type { PositionEvaluation } from "./protocol";
import { positionKeyFromPosition } from "./snapshot";

export function heuristicEvaluationFromRelativeScore(
  position: WasmPosition,
  relativeScore: number,
): PositionEvaluation {
  return {
    positionKey: positionKeyFromPosition(position),
    perspective: "black",
    sideToMove: position.sideToMove,
    occupiedCount: occupiedCount(position),
    value: position.sideToMove === "black" ? relativeScore : -relativeScore,
    kind: "heuristic",
  };
}

export function exactDiscDifferenceEvaluation(
  position: WasmPosition,
  blackCount: number,
  whiteCount: number,
): PositionEvaluation {
  return {
    positionKey: positionKeyFromPosition(position),
    perspective: "black",
    sideToMove: position.sideToMove,
    occupiedCount: blackCount + whiteCount,
    value: blackCount - whiteCount,
    kind: "exactDiscDiff",
  };
}

function occupiedCount(position: WasmPosition): number {
  let discs = position.player | position.opponent;
  let count = 0;
  while (discs !== 0n) {
    discs &= discs - 1n;
    count += 1;
  }
  return count;
}
