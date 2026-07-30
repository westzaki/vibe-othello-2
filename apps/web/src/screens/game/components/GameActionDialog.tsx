import type { KeyboardEvent } from "react";

import styles from "./GameActionDialog.module.css";

export type GameAction = "restart" | "resign";

interface GameActionDialogProps {
  action: GameAction;
  onCancel: () => void;
  onConfirm: () => void;
}

const CONTENT = {
  restart: {
    icon: "↻",
    title: "はじめからやり直しますか？",
    description: "いまの対局の進み方は消えます。",
    confirmLabel: "この対局をやり直す",
  },
  resign: {
    icon: "🏳",
    title: "対戦をおわりますか？",
    description: "いまの対局を終了して、対戦設定に戻ります。",
    confirmLabel: "対戦設定に戻る",
  },
} as const;

export function GameActionDialog({
  action,
  onCancel,
  onConfirm,
}: GameActionDialogProps) {
  const content = CONTENT[action];

  return (
    <div className={styles.backdrop}>
      <section
        className={styles.dialog}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="game-action-dialog-title"
        aria-describedby="game-action-dialog-description"
        onKeyDown={(event) => keepFocusInDialog(event, onCancel)}
      >
        <span className={styles.icon} aria-hidden="true">
          {content.icon}
        </span>
        <h2 id="game-action-dialog-title">{content.title}</h2>
        <p id="game-action-dialog-description">{content.description}</p>
        <div className={styles.actions}>
          <button className={styles.cancelButton} type="button" autoFocus onClick={onCancel}>
            対局を続ける
          </button>
          <button className={styles.confirmButton} type="button" onClick={onConfirm}>
            {content.confirmLabel}
          </button>
        </div>
      </section>
    </div>
  );
}

function keepFocusInDialog(
  event: KeyboardEvent<HTMLElement>,
  onCancel: () => void,
) {
  if (event.key === "Escape") {
    event.preventDefault();
    onCancel();
    return;
  }
  if (event.key !== "Tab") {
    return;
  }

  const buttons = Array.from(
    event.currentTarget.querySelectorAll<HTMLButtonElement>("button:not(:disabled)"),
  );
  const firstButton = buttons[0];
  const lastButton = buttons[buttons.length - 1];
  if (firstButton === undefined || lastButton === undefined) {
    event.preventDefault();
  } else if (event.shiftKey && document.activeElement === firstButton) {
    event.preventDefault();
    lastButton.focus();
  } else if (!event.shiftKey && document.activeElement === lastButton) {
    event.preventDefault();
    firstButton.focus();
  }
}
