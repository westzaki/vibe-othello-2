import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { GameConfig } from "../domain/game";
import App from "./App";

vi.mock("../screens/game/GameScreen", () => ({
  GameScreen: ({ config, onExit }: { config: GameConfig; onExit: () => void }) => (
    <main>
      <h1>対戦画面</h1>
      <output data-testid="game-config">{JSON.stringify(config)}</output>
      <button type="button" onClick={onExit}>
        設定にもどる
      </button>
    </main>
  ),
}));

describe("App routing", () => {
  beforeEach(() => {
    window.history.replaceState(null, "", "/");
  });

  it("carries the opening selection into the game route and returns", async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /レベル10 チャレンジ/ }));
    await user.click(screen.getByRole("button", { name: /ゲームスタート/ }));

    expect(await screen.findByRole("heading", { name: "対戦画面" })).toBeInTheDocument();
    expect(screen.getByTestId("game-config")).toHaveTextContent(
      JSON.stringify({ mode: "cpu", humanColor: "white", difficulty: 10 }),
    );
    expect(window.location.hash).toBe("#/game");

    await user.click(screen.getByRole("button", { name: "設定にもどる" }));
    expect(await screen.findByRole("heading", { name: "Vibe Othello" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/");
  });

  it("redirects a direct game URL without configuration to the opening route", async () => {
    window.history.replaceState(null, "", "/#/game");

    render(<App />);

    expect(await screen.findByRole("heading", { name: "Vibe Othello" })).toBeInTheDocument();
    expect(window.location.hash).toBe("#/");
  });
});
