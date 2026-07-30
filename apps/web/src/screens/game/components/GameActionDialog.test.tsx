import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { GameActionDialog } from "./GameActionDialog";

describe("GameActionDialog", () => {
  it("keeps keyboard focus in the dialog and cancels with Escape", async () => {
    const user = userEvent.setup();
    const onCancel = vi.fn();
    render(
      <>
        <button type="button">背後の操作</button>
        <GameActionDialog action="resign" onCancel={onCancel} onConfirm={vi.fn()} />
      </>,
    );

    const cancel = screen.getByRole("button", { name: "対局を続ける" });
    const confirm = screen.getByRole("button", { name: "対戦設定に戻る" });
    expect(cancel).toHaveFocus();

    await user.tab();
    expect(confirm).toHaveFocus();
    await user.tab();
    expect(cancel).toHaveFocus();
    await user.tab({ shift: true });
    expect(confirm).toHaveFocus();

    await user.keyboard("{Escape}");
    expect(onCancel).toHaveBeenCalledOnce();
  });

  it("confirms the selected destructive action", async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <GameActionDialog action="restart" onCancel={vi.fn()} onConfirm={onConfirm} />,
    );

    expect(screen.getByRole("alertdialog")).toHaveAccessibleName(
      "はじめからやり直しますか？",
    );
    await user.click(screen.getByRole("button", { name: "この対局をやり直す" }));
    expect(onConfirm).toHaveBeenCalledOnce();
  });
});
