import { describe, expect, it } from "vitest";

import { boardSnapshotFromQuery, indexesFromBitboard } from "./snapshot";

describe("boardSnapshotFromQuery", () => {
  it("converts relative bitboards into absolute colors and counts", () => {
    const snapshot = boardSnapshotFromQuery(
      {
        player: (1n << 3n) | (1n << 7n),
        opponent: 1n << 4n,
        sideToMove: "black",
      },
      {
        legalMoves: (1n << 10n) | (1n << 24n),
        hasLegalMove: true,
        isTerminal: false,
      },
    );

    expect(snapshot.cells[3]).toBe("black");
    expect(snapshot.positionKey).toBe("black:0000000000000088:0000000000000010");
    expect(snapshot.cells[4]).toBe("white");
    expect(snapshot.discCounts).toEqual({ black: 2, white: 1 });
    expect(snapshot.legalMoves).toEqual([10, 24]);
    expect(snapshot.result).toBeNull();
  });

  it("adds the winner only when the engine reports a terminal position", () => {
    const snapshot = boardSnapshotFromQuery(
      {
        player: (1n << 0n) | (1n << 1n) | (1n << 2n),
        opponent: 1n << 8n,
        sideToMove: "white",
      },
      { legalMoves: 0n, hasLegalMove: false, isTerminal: true },
    );

    expect(snapshot.result).toEqual({ black: 1, white: 3, winner: "white" });
  });

  it.each([
    {
      blackBits: (1n << 0n) | (1n << 1n),
      whiteBits: 1n << 8n,
      expected: { black: 2, white: 1, winner: "black" as const },
    },
    {
      blackBits: 1n << 0n,
      whiteBits: 1n << 8n,
      expected: { black: 1, white: 1, winner: "draw" as const },
    },
  ])("reports terminal result $expected.winner from absolute counts", ({
    blackBits,
    whiteBits,
    expected,
  }) => {
    const snapshot = boardSnapshotFromQuery(
      { player: blackBits, opponent: whiteBits, sideToMove: "black" },
      { legalMoves: 0n, hasLegalMove: false, isTerminal: true },
    );

    expect(snapshot.result).toEqual(expected);
  });
});

describe("indexesFromBitboard", () => {
  it("returns square indexes from low to high", () => {
    expect(indexesFromBitboard((1n << 63n) | 1n | (1n << 22n))).toEqual([0, 22, 63]);
  });
});
