import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { OpeningScreen } from "./OpeningScreen";

describe("OpeningScreen", () => {
  it("starts a CPU game with the selected side and difficulty", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    render(<OpeningScreen onStart={onStart} />);

    await user.click(screen.getByRole("radio", { name: /白・後手/ }));
    await user.click(screen.getByRole("radio", { name: /つよい/ }));
    await user.click(screen.getByRole("button", { name: /ゲームスタート/ }));

    expect(onStart).toHaveBeenCalledWith({
      mode: "cpu",
      humanColor: "white",
      difficulty: "hard",
    });
  });

  it("hides CPU-only choices for a two-player game", async () => {
    const user = userEvent.setup();
    const onStart = vi.fn();
    render(<OpeningScreen onStart={onStart} />);

    await user.click(screen.getByRole("radio", { name: /ふたりで/ }));

    expect(screen.queryByRole("radio", { name: /黒・先手/ })).not.toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /ゲームスタート/ }));
    expect(onStart).toHaveBeenCalledWith({ mode: "twoPlayers" });
  });
});
