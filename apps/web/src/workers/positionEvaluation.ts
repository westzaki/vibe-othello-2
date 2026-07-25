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
    value: blackCount - whiteCount,
    kind: "exactDiscDiff",
  };
}
