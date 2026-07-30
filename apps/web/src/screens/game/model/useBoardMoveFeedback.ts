import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { playMoveFeedbackSounds } from "../../../audio/gameAudio";
import type { BoardSnapshot } from "../../../workers/protocol";
import {
  collapseBoardMoveFeedbackDelays,
  COLOR_CHANGE_DURATION_MS,
  createBoardMoveFeedback,
  type BoardMoveFeedback,
} from "./boardMoveFeedback";

interface ActiveMoveFeedback {
  snapshot: BoardSnapshot;
  feedback: BoardMoveFeedback;
  durationMs: number;
}

export function useBoardMoveFeedback(
  snapshot: BoardSnapshot | null,
  soundEnabled: boolean,
  reducedMotion: boolean,
): BoardMoveFeedback | null {
  const previousSnapshot = useRef<BoardSnapshot | null>(null);
  const [active, setActive] = useState<ActiveMoveFeedback | null>(null);
  const playedFeedbackRef = useRef<ActiveMoveFeedback | null>(null);
  const reducedMotionRef = useRef(reducedMotion);
  reducedMotionRef.current = reducedMotion;
  const feedback = active?.snapshot === snapshot ? active.feedback : null;

  useLayoutEffect(() => {
    if (snapshot === null) {
      previousSnapshot.current = null;
      setActive(null);
      return;
    }

    const nextFeedback = createBoardMoveFeedback(
      previousSnapshot.current,
      snapshot,
    );
    previousSnapshot.current = snapshot;
    const visualFeedback =
      nextFeedback !== null && reducedMotionRef.current
        ? collapseBoardMoveFeedbackDelays(nextFeedback)
        : nextFeedback;
    const lastColorChange = visualFeedback?.colorChanges.at(-1);
    setActive(
      visualFeedback === null
        ? null
        : {
            snapshot,
            feedback: visualFeedback,
            durationMs: reducedMotionRef.current
              ? 0
              : (lastColorChange?.delayMs ?? 0) + COLOR_CHANGE_DURATION_MS,
          },
    );
  }, [snapshot]);

  useEffect(() => {
    if (active === null || playedFeedbackRef.current === active) {
      return;
    }
    playedFeedbackRef.current = active;
    if (!soundEnabled) {
      return;
    }

    playMoveFeedbackSounds(
      active.feedback.colorChanges.map((disc) => disc.delayMs),
    );
  }, [active, soundEnabled]);

  useEffect(() => {
    if (active === null) {
      return;
    }

    const timeout = window.setTimeout(() => {
      setActive((current) => (current === active ? null : current));
    }, active.durationMs);
    return () => window.clearTimeout(timeout);
  }, [active]);

  return feedback;
}
