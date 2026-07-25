import type { WasmPosition, WasmPositionQuery } from "@vibe-othello/wasm-core";

import { oppositeColor } from "../domain/game";
import type { BoardCell, BoardSnapshot, GameResult } from "./protocol";

export function boardSnapshotFromQuery(
  position: WasmPosition,
  query: WasmPositionQuery,
): BoardSnapshot {
  const cells = cellsFromPosition(position);
  const discCounts = cells.reduce(
    (counts, cell) => {
      if (cell !== null) {
        counts[cell] += 1;
      }
      return counts;
    },
    { black: 0, white: 0 },
  );

  return {
    positionKey: positionKeyFromPosition(position),
    cells,
    sideToMove: position.sideToMove,
    legalMoves: indexesFromBitboard(query.legalMoves),
    hasLegalMove: query.hasLegalMove,
    isTerminal: query.isTerminal,
    discCounts,
    result: query.isTerminal ? resultFromCounts(discCounts.black, discCounts.white) : null,
  };
}

export function positionKeyFromPosition(position: WasmPosition): string {
  const player = position.player.toString(16).padStart(16, "0");
  const opponent = position.opponent.toString(16).padStart(16, "0");
  return `${position.sideToMove}:${player}:${opponent}`;
}

export function indexesFromBitboard(bitboard: bigint): number[] {
  const indexes: number[] = [];
  for (let squareIndex = 0; squareIndex < 64; squareIndex += 1) {
    if ((bitboard & (1n << BigInt(squareIndex))) !== 0n) {
      indexes.push(squareIndex);
    }
  }
  return indexes;
}

function cellsFromPosition(position: WasmPosition): BoardCell[] {
  const playerColor = position.sideToMove;
  const opponentColor = oppositeColor(playerColor);
  const cells: BoardCell[] = Array.from({ length: 64 }, () => null);

  for (let squareIndex = 0; squareIndex < 64; squareIndex += 1) {
    const square = 1n << BigInt(squareIndex);
    if ((position.player & square) !== 0n) {
      cells[squareIndex] = playerColor;
    } else if ((position.opponent & square) !== 0n) {
      cells[squareIndex] = opponentColor;
    }
  }

  return cells;
}

function resultFromCounts(black: number, white: number): GameResult {
  return {
    black,
    white,
    winner: black === white ? "draw" : black > white ? "black" : "white",
  };
}
