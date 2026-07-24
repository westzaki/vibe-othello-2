export type DiscColor = "black" | "white";
export type CpuDifficulty = "easy" | "normal" | "hard";

export type GameConfig =
  | {
      mode: "twoPlayers";
    }
  | {
      mode: "cpu";
      humanColor: DiscColor;
      difficulty: CpuDifficulty;
    };

export interface DiscCounts {
  black: number;
  white: number;
}

export interface GameResult extends DiscCounts {
  winner: DiscColor | "draw";
}

export function oppositeColor(color: DiscColor): DiscColor {
  return color === "black" ? "white" : "black";
}

export function isHumanColor(config: GameConfig, color: DiscColor): boolean {
  return config.mode === "twoPlayers" || color === config.humanColor;
}

export function isCpuColor(config: GameConfig, color: DiscColor): boolean {
  return config.mode === "cpu" && color !== config.humanColor;
}

export function colorLabel(color: DiscColor): string {
  return color === "black" ? "黒" : "白";
}

export function difficultyLabel(difficulty: CpuDifficulty): string {
  switch (difficulty) {
    case "easy":
      return "やさしい";
    case "normal":
      return "ふつう";
    case "hard":
      return "つよい";
  }
}
