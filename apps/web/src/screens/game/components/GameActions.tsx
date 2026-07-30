import type { Ref } from "react";

import styles from "./GameActions.module.css";

interface GameActionsProps {
  undoEnabled: boolean;
  hasUndoHistory: boolean;
  undoAvailable: boolean;
  resignButtonRef?: Ref<HTMLButtonElement>;
  onUndo: () => void;
  onResign: () => void;
}

export function GameActions({
  undoEnabled,
  hasUndoHistory,
  undoAvailable,
  resignButtonRef,
  onUndo,
  onResign,
}: GameActionsProps) {
  return (
    <nav
      className={`${styles.actions} ${
        undoEnabled ? "" : styles.actionsSingle
      }`}
      aria-label="対局メニュー"
    >
      {undoEnabled ? (
        <button
          className={`${styles.actionButton} ${styles.undoButton}`}
          type="button"
          aria-label="まった"
          disabled={!undoAvailable}
          onClick={onUndo}
        >
          <span className={styles.icon} aria-hidden="true">
            ↶
          </span>
          <span className={styles.copy}>
            <strong>まった</strong>
            <small>{hasUndoHistory ? "ひとつ前に戻す" : "まだ戻せません"}</small>
          </span>
        </button>
      ) : null}
      <button
        ref={resignButtonRef}
        className={`${styles.actionButton} ${styles.resignButton}`}
        type="button"
        aria-label="まいった"
        onClick={onResign}
      >
        <span className={styles.icon} aria-hidden="true">
          🏳
        </span>
        <span className={styles.copy}>
          <strong>まいった</strong>
          <small>対戦をおわる</small>
        </span>
      </button>
    </nav>
  );
}
