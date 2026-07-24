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

export function resultTitle(result: GameResult): string {
  return result.winner === "draw" ? "引き分け！" : `${colorLabel(result.winner)}の勝ち！`;
}

export function boardHint(state: GameSessionState, config: GameConfig): string {
  if (state.phase === "failed") {
    return "設定に戻って、もう一度試してみてください";
  }
  if (state.snapshot?.isTerminal) {
    return "おつかれさまでした！";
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
