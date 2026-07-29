import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import { GameActions } from "./GameActions";

it("shows both actions and explains when undo is not yet available", async () => {
  const user = userEvent.setup();
  const onUndo = vi.fn();
  const onResign = vi.fn();

  render(
    <GameActions
      undoEnabled
      hasUndoHistory={false}
      undoAvailable={false}
      onUndo={onUndo}
      onResign={onResign}
    />,
  );

  expect(screen.getByRole("button", { name: "まった" })).toBeDisabled();
  expect(screen.getByText("まだ戻せません")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "まいった" }));
  expect(onResign).toHaveBeenCalledOnce();
  expect(onUndo).not.toHaveBeenCalled();
});

it("enables undo when history is available", async () => {
  const user = userEvent.setup();
  const onUndo = vi.fn();

  render(
    <GameActions
      undoEnabled
      hasUndoHistory
      undoAvailable
      onUndo={onUndo}
      onResign={vi.fn()}
    />,
  );

  expect(screen.getByText("ひとつ前に戻す")).toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "まった" }));
  expect(onUndo).toHaveBeenCalledOnce();
});

it("hides undo with its setting while keeping resignation visible", () => {
  render(
    <GameActions
      undoEnabled={false}
      hasUndoHistory={false}
      undoAvailable={false}
      onUndo={vi.fn()}
      onResign={vi.fn()}
    />,
  );

  expect(screen.queryByRole("button", { name: "まった" })).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "まいった" })).toBeInTheDocument();
});
