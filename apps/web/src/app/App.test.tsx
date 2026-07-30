import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GameConfig } from "../domain/game";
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
  }: {
    config: GameConfig;
    soundEnabled: boolean;
    evaluationBarVisible: boolean;
    undoEnabled: boolean;
    onExit: () => void;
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
