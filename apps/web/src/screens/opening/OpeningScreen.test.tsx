import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { OpeningScreen } from "./OpeningScreen";

describe("OpeningScreen", () => {
  it("starts a CPU game with the selected side and difficulty", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    render(<OpeningScreen onStart={onStart} onOpenSettings={vi.fn()} />);

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /レベル10 チャレンジ/ }));
    await user.click(screen.getByRole("button", { name: /ゲームスタート/ }));

    expect(onStart).toHaveBeenCalledWith({
      mode: "cpu",
      humanColor: "white",
      difficulty: 10,
    });
  });

  it("starts beginners at level 1 and exposes all ten levels", () => {
    render(<OpeningScreen onStart={vi.fn()} onOpenSettings={vi.fn()} />);

    expect(screen.getAllByRole("radio", { name: /レベル/ })).toHaveLength(10);
    expect(screen.getByRole("radio", { name: /レベル1 はじめて/ })).toBeChecked();
    expect(screen.getByText("ルールを覚えながら遊ぼう")).toBeInTheDocument();
  });

  it("hides CPU-only choices for a two-player game", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    render(<OpeningScreen onStart={onStart} onOpenSettings={vi.fn()} />);

    await user.click(screen.getByRole("radio", { name: /ふたりで/ }));

    expect(screen.queryByRole("radio", { name: /黒・先手/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /ゲームスタート/ }));
    expect(onStart).toHaveBeenCalledWith({ mode: "twoPlayers" });
  });

  it("opens the settings screen from the opening", async () => {
    const user = userEvent.setup();
    const onOpenSettings = vi.fn();
    render(
      <OpeningScreen onStart={vi.fn()} onOpenSettings={onOpenSettings} />,
    );

    await user.click(screen.getByRole("button", { name: "設定" }));

    expect(onOpenSettings).toHaveBeenCalledOnce();
  });
});
