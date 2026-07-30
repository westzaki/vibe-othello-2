import { useEffect, useRef, useState } from "react";

import { useReducedMotion } from "../../app/providers/ReducedMotionProvider";
import { isHumanColor, type GameConfig } from "../../domain/game";
import type { GameRecordV1 } from "../../workers/protocol";
import { CoachPanel } from "./components/CoachPanel";
import {
  GameActionDialog,
  type GameAction,
} from "./components/GameActionDialog";
import { GameActions } from "./components/GameActions";
import { GameEventOverlay } from "./components/GameEventOverlay";
import { GameStatusBanner } from "./components/GameStatusBanner";
import { EvaluationBar } from "./components/EvaluationBar";
import { OthelloBoard } from "./components/OthelloBoard";
import { PlayerScoreboard } from "./components/PlayerScoreboard";
import styles from "./GameScreen.module.css";
import { useGameSession } from "./model/useGameSession";

const EMPTY_COACH_CANDIDATES = [] as const;

interface GameScreenProps {
  config: GameConfig;
  soundEnabled: boolean;
  evaluationBarVisible: boolean;
  undoEnabled: boolean;
  onExit: () => void;
  onReview?: (record: GameRecordV1) => void;
}

export function GameScreen({
  config,
  soundEnabled,
  evaluationBarVisible,
  undoEnabled,
  onExit,
  onReview,
}: GameScreenProps) {
  const reducedMotion = useReducedMotion();
  const [pendingAction, setPendingAction] = useState<GameAction | null>(null);
  const restartButtonRef = useRef<HTMLButtonElement>(null);
  const resignButtonRef = useRef<HTMLButtonElement>(null);
  const confirmationTriggerRef = useRef<HTMLButtonElement | null>(null);
  const mountedRef = useRef(false);
  const gameContentRef = useRef<HTMLDivElement>(null);
  const focusAfterPassRef = useRef(false);
  const {
    state,
    coachState,
    evaluationState,
    play,
    restart,
    undo,
    canUndo,
    confirmPass,
    askCoach,
    completedRecord = null,
  } = useGameSession(config, {
    reducedMotion,
    evaluationEnabled: evaluationBarVisible,
  });
  const snapshot = state.snapshot;
  const evaluation =
    evaluationState.phase === "ready" ? evaluationState.evaluation : null;
  const evaluationStage =
    evaluationState.phase === "ready" ? evaluationState.stage : null;
  const resultVisible = state.phase === "ready" && snapshot?.result !== null;
  const passVisible = state.phase === "working" && state.operation === "pass";
  const confirmationVisible = pendingAction !== null;
  const hasStarted =
    snapshot !== null && snapshot.discCounts.black + snapshot.discCounts.white > 4;
  const humanTurn =
    snapshot !== null &&
    !snapshot.isTerminal &&
    snapshot.hasLegalMove &&
    isHumanColor(config, snapshot.sideToMove);
  const canAskCoach =
    config.mode === "cpu" && config.coachEnabled && state.phase === "ready" && humanTurn;
  const interactive =
    state.phase === "ready" && humanTurn && coachState.phase !== "analyzing";
  const coachCandidates =
    coachState.phase === "ready"
      ? coachState.analysis.candidates
      : EMPTY_COACH_CANDIDATES;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (!focusAfterPassRef.current) {
      return;
    }
    if (resultVisible || state.phase === "failed") {
      focusAfterPassRef.current = false;
      return;
    }
    if (!interactive) {
      return;
    }

    const nextMove = gameContentRef.current?.querySelector<HTMLButtonElement>(
      '[data-playable="true"]',
    );
    if (nextMove !== null && nextMove !== undefined) {
      focusAfterPassRef.current = false;
      nextMove.focus();
    }
  }, [interactive, resultVisible, state.phase]);

  function requestRestart() {
    if (hasStarted) {
      confirmationTriggerRef.current = restartButtonRef.current;
      setPendingAction("restart");
    } else {
      confirmationTriggerRef.current = null;
      restartAndRestoreFocus();
    }
  }

  function requestResignation() {
    confirmationTriggerRef.current = resignButtonRef.current;
    setPendingAction("resign");
  }

  function cancelGameAction() {
    const trigger = confirmationTriggerRef.current;
    confirmationTriggerRef.current = null;
    setPendingAction(null);
    if (!resultVisible && !passVisible) {
      queueMicrotask(() => trigger?.focus());
    }
  }

  function confirmGameAction() {
    const action = pendingAction;
    confirmationTriggerRef.current = null;
    setPendingAction(null);
    if (action === "restart") {
      restartAndRestoreFocus();
    } else if (action === "resign") {
      onExit();
    }
  }

  function restartAndRestoreFocus() {
    void restart().then(() => {
      if (mountedRef.current) {
        restartButtonRef.current?.focus();
      }
    });
  }

  function handleConfirmPass() {
    focusAfterPassRef.current = true;
    confirmPass();
  }

  return (
    <main className={styles.page}>
      <div
        ref={gameContentRef}
        className={styles.gameContent}
        inert={resultVisible || confirmationVisible ? true : undefined}
        aria-hidden={resultVisible || confirmationVisible ? true : undefined}
      >
        <div
          className={styles.gameSidebar}
          inert={passVisible ? true : undefined}
          aria-hidden={passVisible ? true : undefined}
        >
          <header className={styles.header}>
            <div className={styles.brand}>
              <span className={`${styles.brandDisc} ${styles.brandDiscBlack}`} />
              <strong>Vibe Othello</strong>
              <span className={`${styles.brandDisc} ${styles.brandDiscWhite}`} />
            </div>
            <div className={styles.headerActions}>
              <span className={styles.modeBadge}>
                {config.mode === "cpu" ? `CPU・Lv${config.difficulty}` : "ふたり"}
              </span>
              <button
                ref={restartButtonRef}
                className={styles.iconButton}
                type="button"
                aria-label="はじめから"
                title="はじめから"
                disabled={
                  state.phase === "initializing" ||
                  state.phase === "working" ||
                  coachState.phase === "analyzing"
                }
                onClick={requestRestart}
              >
                <span aria-hidden="true">↻</span>
              </button>
            </div>
          </header>

          <PlayerScoreboard
            config={config}
            snapshot={snapshot}
            turnReady={state.phase === "ready"}
          />
          {evaluationBarVisible ? (
            <EvaluationBar
              config={config}
              evaluation={evaluation}
              stage={evaluationStage}
              loading={evaluationState.phase === "loading"}
              failed={evaluationState.phase === "failed"}
            />
          ) : null}
          <GameActions
            undoEnabled={undoEnabled}
            hasUndoHistory={canUndo}
            undoAvailable={
              canUndo &&
              state.phase === "ready" &&
              coachState.phase !== "analyzing"
            }
            resignButtonRef={resignButtonRef}
            onUndo={() => void undo()}
            onResign={requestResignation}
          />
        </div>

        <div className={styles.gameBoardColumn}>
          <div className={styles.boardStage}>
            <div
              inert={passVisible ? true : undefined}
              aria-hidden={passVisible ? true : undefined}
            >
              <OthelloBoard
                snapshot={snapshot}
                interactive={interactive}
                soundEnabled={soundEnabled}
                reducedMotion={reducedMotion}
                coachCandidates={coachCandidates}
                onPlay={play}
              />
              <GameStatusBanner state={state} />
            </div>
            {!confirmationVisible ? (
              <GameEventOverlay
                state={state}
                config={config}
                onConfirmPass={handleConfirmPass}
              />
            ) : null}
          </div>

          {config.mode === "cpu" && config.coachEnabled ? (
            <div
              className={styles.coachArea}
              inert={passVisible ? true : undefined}
              aria-hidden={passVisible ? true : undefined}
            >
              <CoachPanel
                coachState={coachState}
                canAskCoach={canAskCoach}
                onAskCoach={() => void askCoach()}
              />
            </div>
          ) : null}
        </div>
      </div>

      {resultVisible && !confirmationVisible ? (
        <GameEventOverlay
          state={state}
          config={config}
          resultActions={{
            reviewAvailable: onReview !== undefined,
            ...(completedRecord === null || onReview === undefined
              ? {}
              : { onReview: () => onReview(completedRecord) }),
            onRestart: restartAndRestoreFocus,
            ...(undoEnabled && canUndo
              ? { onUndo: () => void undo() }
              : {}),
            onExit,
          }}
        />
      ) : null}
      {pendingAction !== null ? (
        <GameActionDialog
          action={pendingAction}
          onCancel={cancelGameAction}
          onConfirm={confirmGameAction}
        />
      ) : null}
    </main>
  );
}
