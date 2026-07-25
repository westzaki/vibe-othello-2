import type {
  WasmAnalysisConfig,
  WasmCore,
  WasmEvaluationArtifact,
  WasmPosition,
} from "@vibe-othello/wasm-core";

import type { PositionAnalysis, PositionAnalysisCandidate } from "../protocol";
import { indexesFromBitboard, positionKeyFromPosition } from "../snapshot";

const CORNER_MASK = (1n << 0n) | (1n << 7n) | (1n << 56n) | (1n << 63n);

export function analyzePosition(
  engine: WasmCore,
  artifact: WasmEvaluationArtifact,
  position: WasmPosition,
  config: WasmAnalysisConfig,
  maxCandidates: number,
): PositionAnalysis {
  const query = engine.queryPosition(position);
  if (query.isTerminal || !query.hasLegalMove) {
    throw new Error("Position analysis requires a position with a legal move.");
  }

  const legalMoves = indexesFromBitboard(query.legalMoves);
  const result = artifact.analyzeRootMoves(position, config, maxCandidates);
  if (!result.hasBestMove || result.isPass || result.candidates.length === 0) {
    throw new Error("Position analysis did not return a legal move.");
  }

  const factsBySquare = new Map(
    legalMoves.map((squareIndex) => {
      const applied = engine.applyMove(position, squareIndex);
      return [
        squareIndex,
        {
          flippedCount: bitCount(applied.flipped),
          opponentLegalMoveCount: bitCount(applied.legalMoves),
          takesCorner: ((1n << BigInt(squareIndex)) & CORNER_MASK) !== 0n,
          allowsOpponentCorner: (applied.legalMoves & CORNER_MASK) !== 0n,
          forcesPass: !applied.hasLegalMove && !applied.isTerminal,
        },
      ] as const;
    }),
  );
  const allFacts = Array.from(factsBySquare.values());
  const minimumOpponentMobility = Math.min(
    ...allFacts.map((facts) => facts.opponentLegalMoveCount),
  );
  const anyMoveAllowsOpponentCorner = allFacts.some((facts) => facts.allowsOpponentCorner);
  const seenSquares = new Set<number>();

  const candidates = result.candidates.map((candidate) => {
    const facts = factsBySquare.get(candidate.square);
    if (
      !Number.isInteger(candidate.square) ||
      candidate.square < 0 ||
      candidate.square >= 64 ||
      facts === undefined ||
      seenSquares.has(candidate.square)
    ) {
      throw new Error(`Position analysis returned invalid move square ${candidate.square}.`);
    }
    seenSquares.add(candidate.square);

    return {
      squareIndex: candidate.square,
      score: candidate.score,
      scoreKind: candidate.scoreKind,
      bound: candidate.bound,
      completedDepth: candidate.completedDepth,
      exact: candidate.exact,
      flippedCount: facts.flippedCount,
      opponentLegalMoveCount: facts.opponentLegalMoveCount,
      takesCorner: facts.takesCorner,
      allowsOpponentCorner: facts.allowsOpponentCorner,
      avoidsCornerRisk: !facts.allowsOpponentCorner && anyMoveAllowsOpponentCorner,
      forcesPass: facts.forcesPass,
      minimizesOpponentMobility:
        facts.opponentLegalMoveCount === minimumOpponentMobility,
    } satisfies PositionAnalysisCandidate;
  });

  return {
    positionKey: positionKeyFromPosition(position),
    perspective: "sideToMove",
    sideToMove: position.sideToMove,
    candidates,
    search: {
      score: result.score,
      scoreKind: result.scoreKind,
      bound: result.bound,
      completedDepth: result.completedDepth,
      nodes: result.nodes,
      elapsedMs: result.elapsedMs,
      stopped: result.stopped,
      exact: result.exact,
      candidateCount: legalMoves.length,
    },
  };
}

function bitCount(bits: bigint): number {
  let remaining = bits;
  let count = 0;
  while (remaining !== 0n) {
    remaining &= remaining - 1n;
    count += 1;
  }
  return count;
}
