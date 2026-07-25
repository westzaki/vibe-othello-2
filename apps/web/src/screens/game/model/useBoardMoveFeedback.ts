import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { playMoveFeedbackSounds } from "../../../audio/gameAudio";
import type { BoardSnapshot } from "../../../workers/protocol";
import {
  collapseBoardMoveFeedbackDelays,
  createBoardMoveFeedback,
  type BoardMoveFeedback,
} from "./boardMoveFeedback";

interface ActiveMoveFeedback {
  snapshot: BoardSnapshot;
  feedback: BoardMoveFeedback;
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
    setActive(
      visualFeedback === null
        ? null
        : { snapshot, feedback: visualFeedback },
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

  return feedback;
}
