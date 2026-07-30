import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GameConfig } from "../domain/game";
import type { GameRecordV1 } from "../workers/protocol";
import { EVALUATION_BAR_SETTING_STORAGE_KEY } from "./providers/EvaluationBarSettingsProvider";
import { SOUND_SETTING_STORAGE_KEY } from "./providers/SoundSettingsProvider";
import { UNDO_SETTING_STORAGE_KEY } from "./providers/UndoSettingsProvider";
import App from "./App";

const storedValues = new Map<string, string>();
const scrollToMock = vi.fn();
Object.defineProperty(window, "scrollTo", {
  configurable: true,
  value: scrollToMock,
});
Object.defineProperty(window, "localStorage", {
  configurable: true,
  value: {
    clear: () => storedValues.clear(),
    getItem: (key: string) => storedValues.get(key) ?? null,
    key: (index: number) => Array.from(storedValues.keys())[index] ?? null,
    get length() {
      return storedValues.size;
    },
    removeItem: (key: string) => storedValues.delete(key),
    setItem: (key: string, value: string) => storedValues.set(key, value),
  } satisfies Storage,
});

vi.mock("../screens/game/GameScreen", () => ({
  GameScreen: ({
    config,
    soundEnabled,
    evaluationBarVisible,
    undoEnabled,
    onExit,
    onReview,
  }: {
    config: GameConfig;
    soundEnabled: boolean;
    evaluationBarVisible: boolean;
    undoEnabled: boolean;
    onExit: () => void;
    onReview: (record: GameRecordV1) => void;
  }) => (
    <main>
      <h1>対戦画面</h1>
      <output data-testid="game-config">{JSON.stringify(config)}</output>
      <output data-testid="sound-enabled">{String(soundEnabled)}</output>
      <output data-testid="evaluation-bar-visible">
        {String(evaluationBarVisible)}
      </output>
      <output data-testid="undo-enabled">{String(undoEnabled)}</output>
      <button type="button" onClick={onExit}>
        オープニングにもどる
      </button>
      <button
        type="button"
        onClick={() => {
          const snapshot = {
            positionKey: "black:terminal",
            cells: Array.from({ length: 64 }, () => null),
            sideToMove: "black" as const,
            legalMoves: [],
            hasLegalMove: false,
            isTerminal: true,
            discCounts: { black: 34, white: 30 },
            result: { black: 34, white: 30, winner: "black" as const },
          };
          onReview({
            version: 1,
            recordId: "record-app-test",
            config,
            initialSnapshot: snapshot,
            actions: [],
            finalResult: snapshot.result,
            completed: true,
          });
        }}
      >
        対局をふりかえる
      </button>
    </main>
  ),
}));

vi.mock("../screens/review/ReviewScreen", () => ({
  ReviewScreen: ({
    record,
    onPlayAgain,
    onBackToSettings,
  }: {
    record: GameRecordV1;
    onPlayAgain: () => void;
    onBackToSettings: () => void;
  }) => (
    <main>
      <h1>対局のふりかえり</h1>
      <output data-testid="review-config">{JSON.stringify(record.config)}</output>
      <button type="button" onClick={onPlayAgain}>
        同じ設定でもう一度
      </button>
      <button type="button" onClick={onBackToSettings}>
        対戦設定へ戻る
      </button>
    </main>
  ),
}));

describe("App routing", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
    window.localStorage.clear();
    scrollToMock.mockClear();
  });

  it("carries the opening selection into the game route and returns", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /レベル10 チャレンジ/ }));
    await user.click(screen.getByRole("button", { name: "スタート" }));

    expect(await screen.findByRole("heading", { name: "対戦画面" })).toBeInTheDocument();
    expect(screen.getByTestId("game-config")).toHaveTextContent(
      JSON.stringify({
        mode: "cpu",
        humanColor: "white",
        difficulty: 10,
        coachEnabled: true,
      }),
    );
    expect(window.location.hash).toBe("#/game");

    await user.click(screen.getByRole("button", { name: "オープニングにもどる" }));
    expect(await screen.findByRole("heading", { name: "Vibe Othello" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/");
  });

  it("resets the scroll position when the route changes", async () => {
    const user = userEvent.setup();
    render(<App />);
    scrollToMock.mockClear();

    await user.click(screen.getByRole("button", { name: "スタート" }));

    expect(await screen.findByRole("heading", { name: "対戦画面" })).toBeInTheDocument();
    expect(scrollToMock).toHaveBeenCalledWith(0, 0);
    expect(screen.getByRole("main")).toHaveFocus();
  });

  it("redirects a direct game URL without configuration to the opening route", async () => {
    window.history.replaceState(null, "", "/#/game");

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Vibe Othello" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/");
  });

  it("carries a completed record into review and starts the same setup again", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /レベル10 チャレンジ/ }));
    await user.click(screen.getByRole("button", { name: "スタート" }));
    await user.click(screen.getByRole("button", { name: "対局をふりかえる" }));

    expect(
      await screen.findByRole("heading", { name: "対局のふりかえり" }),
    ).toBeInTheDocument();
    expect(window.location.hash).toBe("#/review");
    expect(screen.getByTestId("review-config")).toHaveTextContent(
      JSON.stringify({
        mode: "cpu",
        humanColor: "white",
        difficulty: 10,
        coachEnabled: true,
      }),
    );

    act(() => {
      window.history.back();
    });
    expect(
      await screen.findByRole("heading", { name: "Vibe Othello" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "対戦画面" }),
    ).not.toBeInTheDocument();

    act(() => {
      window.history.forward();
    });
    await waitFor(() => {
      expect(window.location.hash).toBe("#/review");
    });
    expect(
      await screen.findByRole("heading", { name: "対局のふりかえり" }),
    ).toBeInTheDocument();
    expect(screen.getByTestId("review-config")).toHaveTextContent(
      JSON.stringify({
        mode: "cpu",
        humanColor: "white",
        difficulty: 10,
        coachEnabled: true,
      }),
    );

    await user.click(screen.getByRole("button", { name: "同じ設定でもう一度" }));
    expect(await screen.findByRole("heading", { name: "対戦画面" })).toBeInTheDocument();
    expect(screen.getByTestId("game-config")).toHaveTextContent(
      JSON.stringify({
        mode: "cpu",
        humanColor: "white",
        difficulty: 10,
        coachEnabled: true,
      }),
    );
    expect(window.location.hash).toBe("#/game");
  });

  it("redirects a direct review URL without an in-memory record", async () => {
    window.history.replaceState(null, "", "/#/review");

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Vibe Othello" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/");
  });

  it("stores the sound setting and restores it after remounting", async () => {
    const user = userEvent.setup();
    const firstRender = render(<App />);

    await user.click(screen.getByRole("button", { name: "設定" }));
    expect(await screen.findByRole("heading", { name: "設定" })).toBeInTheDocument();
    const soundSwitch = screen.getByRole("switch", { name: "効果音" });
    expect(soundSwitch).toHaveAttribute("aria-checked", "true");

    await user.click(soundSwitch);
    expect(soundSwitch).toHaveAttribute("aria-checked", "false");
    expect(window.localStorage.getItem(SOUND_SETTING_STORAGE_KEY)).toBe("off");

    firstRender.unmount();
    render(<App />);

    expect(await screen.findByRole("switch", { name: "効果音" })).toHaveAttribute(
      "aria-checked",
      "false",
    );
  });

  it("stores the evaluation bar setting and passes it to the game", async () => {
    const user = userEvent.setup();
    const firstRender = render(<App />);

    await user.click(screen.getByRole("button", { name: "設定" }));
    const evaluationSwitch = await screen.findByRole("switch", {
      name: "形勢バー",
    });
    expect(evaluationSwitch).toHaveAttribute("aria-checked", "true");

    await user.click(evaluationSwitch);
    expect(evaluationSwitch).toHaveAttribute("aria-checked", "false");
    expect(
      window.localStorage.getItem(EVALUATION_BAR_SETTING_STORAGE_KEY),
    ).toBe("off");

    firstRender.unmount();
    render(<App />);
    expect(
      await screen.findByRole("switch", { name: "形勢バー" }),
    ).toHaveAttribute("aria-checked", "false");

    await user.click(screen.getByRole("button", { name: "戻る" }));
    await user.click(screen.getByRole("button", { name: "スタート" }));
    expect(await screen.findByTestId("evaluation-bar-visible")).toHaveTextContent(
      "false",
    );
  });

  it("stores the undo setting and passes it to the game", async () => {
    const user = userEvent.setup();
    const firstRender = render(<App />);

    await user.click(screen.getByRole("button", { name: "設定" }));
    const undoSwitch = await screen.findByRole("switch", { name: "待った" });
    expect(undoSwitch).toHaveAttribute("aria-checked", "true");

    await user.click(undoSwitch);
    expect(undoSwitch).toHaveAttribute("aria-checked", "false");
    expect(window.localStorage.getItem(UNDO_SETTING_STORAGE_KEY)).toBe("off");

    firstRender.unmount();
    render(<App />);
    expect(await screen.findByRole("switch", { name: "待った" })).toHaveAttribute(
      "aria-checked",
      "false",
    );

    await user.click(screen.getByRole("button", { name: "戻る" }));
    await user.click(screen.getByRole("button", { name: "スタート" }));
    expect(await screen.findByTestId("undo-enabled")).toHaveTextContent("false");
  });

  it("keeps the game setup draft while visiting sound settings", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /レベル10 チャレンジ/ }));
    await user.click(screen.getByRole("button", { name: "設定" }));
    await user.click(
      await screen.findByRole("button", { name: "戻る" }),
    );

    expect(screen.getByRole("radio", { name: /白・後手/ })).toBeChecked();
    expect(
      screen.getByRole("radio", { name: /レベル10 チャレンジ/ }),
    ).toBeChecked();
  });
});
