import {
  colorLabel,
  isHumanColor,
  type DiscColor,
  type GameConfig,
  type GameResult,
} from "../../../domain/game";
import type { GameSessionState } from "./gameSessionReducer";

export function playerLabel(config: GameConfig, color: DiscColor): string {
  if (config.mode === "twoPlayers") {
    return color === "black" ? "プレイヤー1" : "プレイヤー2";
  }
  return color === config.humanColor ? "あなた" : "CPU";
}

export function modeLabel(config: GameConfig): string {
  return config.mode === "cpu" ? "CPUと対戦" : "ふたりで対戦";
}

export function resultTitleForConfig(result: GameResult, config: GameConfig): string {
  if (result.winner === "draw") {
    return "引き分け！";
  }
  return `${playerLabel(config, result.winner)}（${colorLabel(result.winner)}）の勝ち！`;
}

export function passNotice(config: GameConfig, color: DiscColor): {
  message: string;
  detail: string;
} {
  const nextColor = color === "black" ? "white" : "black";
  return {
    message: `${playerLabel(config, color)}（${colorLabel(color)}）はパスです`,
    detail: `置ける場所がないため、${playerLabel(config, nextColor)}（${colorLabel(nextColor)}）の手番に進みます`,
  };
}

export function coordinateFromSquareIndex(squareIndex: number): string {
  const file = String.fromCharCode("a".charCodeAt(0) + (squareIndex % 8));
  const rank = Math.floor(squareIndex / 8) + 1;
  return `${file}${rank}`;
}

export function boardHint(state: GameSessionState, config: GameConfig): string {
  if (state.phase === "failed") {
    return "設定に戻って、もう一度試してみてください";
  }
  if (state.snapshot?.isTerminal) {
    return "おつかれさまでした！";
  }
  if (state.phase === "working" && state.operation === "pass") {
    return "パスして次の手番へ進みます";
  }
  if (state.phase === "working" && state.operation === "cpu") {
    return "CPUが考えているよ…";
  }
  if (
    state.snapshot !== null &&
    !isHumanColor(config, state.snapshot.sideToMove)
  ) {
    return "CPUの手番です";
  }
  return "ゲームを準備しています";
}
