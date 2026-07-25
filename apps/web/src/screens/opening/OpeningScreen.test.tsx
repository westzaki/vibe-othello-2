import { useState } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_GAME_SETUP_DRAFT,
  type GameConfig,
  type GameSetupDraft,
} from "../../domain/game";
import { OpeningScreen } from "./OpeningScreen";

function renderOpening({
  onStart = vi.fn(),
  onOpenSettings = vi.fn(),
}: {
  onStart?: (config: GameConfig) => void;
  onOpenSettings?: () => void;
} = {}) {
  function Harness() {
    const [setupDraft, setSetupDraft] = useState<GameSetupDraft>(
      DEFAULT_GAME_SETUP_DRAFT,
    );
    return (
      <OpeningScreen
        setupDraft={setupDraft}
        onSetupDraftChange={setSetupDraft}
        onStart={onStart}
        onOpenSettings={onOpenSettings}
      />
    );
  }

  render(<Harness />);
}

describe("OpeningScreen", () => {
  it("starts a CPU game with the selected side and difficulty", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    renderOpening({ onStart });

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /レベル10 チャレンジ/ }));
    await user.click(screen.getByRole("button", { name: "スタート" }));

    expect(onStart).toHaveBeenCalledWith({
      mode: "cpu",
      humanColor: "white",
      difficulty: 10,
      coachEnabled: true,
    });
  });

  it("lets the player turn coach mode off for a CPU game", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    renderOpening({ onStart });

    await user.click(screen.getByRole("checkbox", { name: /コーチモード/ }));
    await user.click(screen.getByRole("button", { name: "スタート" }));

    expect(onStart).toHaveBeenCalledWith({
      mode: "cpu",
      humanColor: "black",
      difficulty: 1,
      coachEnabled: false,
    });
  });

  it("starts beginners at level 1 and exposes all ten levels", () => {
    renderOpening();

    expect(screen.getAllByRole("radio", { name: /レベル/ })).toHaveLength(10);
    expect(screen.getByRole("radio", { name: /レベル1 はじめて/ })).toBeChecked();
    expect(screen.getByText("Lv1")).toBeInTheDocument();
    expect(screen.getByText("はじめて")).toBeInTheDocument();
  });

  it("hides CPU-only choices for a two-player game", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    renderOpening({ onStart });

    await user.click(screen.getByRole("radio", { name: "ふたり" }));

    expect(screen.queryByRole("radio", { name: /黒・先手/ })).not.toBeInTheDocument();
    expect(screen.queryByRole("checkbox", { name: /コーチモード/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "スタート" }));
    expect(onStart).toHaveBeenCalledWith({ mode: "twoPlayers" });
  });

  it("opens the settings screen from the opening", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    renderOpening({ onOpenSettings });

    await user.click(screen.getByRole("button", { name: "設定" }));

    expect(onOpenSettings).toHaveBeenCalledOnce();
  });
});
