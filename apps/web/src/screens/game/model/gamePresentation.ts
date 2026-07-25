import {
  colorLabel,
  type DiscColor,
  type GameConfig,
  type GameResult,
} from "../../../domain/game";

export function playerLabel(config: GameConfig, color: DiscColor): string {
  if (config.mode === "twoPlayers") {
    return color === "black" ? "プレイヤー1" : "プレイヤー2";
  }
  return color === config.humanColor ? "あなた" : "CPU";
}

export function resultTitleForConfig(result: GameResult, config: GameConfig): string {
  if (result.winner === "draw") {
    return "引き分け！";
  }
  return `${playerLabel(config, result.winner)}（${colorLabel(result.winner)}）の勝ち！`;
}

export function passNotice(config: GameConfig, color: DiscColor): string {
  return `${playerLabel(config, color)}（${colorLabel(color)}）はパス`;
}

export function coordinateFromSquareIndex(squareIndex: number): string {
  const file = String.fromCharCode("a".charCodeAt(0) + (squareIndex % 8));
  const rank = Math.floor(squareIndex / 8) + 1;
  return `${file}${rank}`;
}
